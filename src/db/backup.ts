import { db, getSettings } from './database'
import { assertAdmin, assertSignedIn } from '../lib/access'
import { can, isAdmin, RESET_PERMISSION } from '../lib/auth'
import { folioColumn, saleFolio } from '../lib/folio'
import { dualCurrencyOn, toSecondary } from '../lib/currency'
import { toDateInput } from '../lib/dates'
import { downloadExcel, type ExcelSheet } from '../lib/excel'
import { payrollCode } from '../lib/payroll'
import { refundLabel } from '../lib/returns'
import { CAPITAL_LABELS, EXPENSE_METHOD_LABELS, PAYMENT_LABELS, type AppUser, type BackupRecord, type MetaEntry } from '../types'
import { BACKUP_TABLES, encodeBackup, PRIVATE_META, SMTP_SECRET_KEY, withoutCredentials } from './backupCodec'

const TABLES = BACKUP_TABLES

function dataToBlob(value: string): Blob {
  const [header, data] = value.split(',')
  const type = header.match(/data:(.*?);base64/)?.[1] || 'application/octet-stream'
  const binary = atob(data || '')
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type })
}

function decodeValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => decodeValue(item))
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.__blob === 'string') return dataToBlob(record.__blob)
    return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, decodeValue(item)]))
  }
  return value
}

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

function buildBackupPayload(includeCredentials: boolean): Promise<string> {
  return encodeBackup((name) => db.table(name).toArray(), includeCredentials, yieldToUi)
}

let worker: Worker | null = null
let workerFailed = false
let jobId = 0

function backgroundPayload(): Promise<string> {
  if (workerFailed || typeof Worker === 'undefined') return buildBackupPayload(false)
  return new Promise<string>((resolve, reject) => {
    try {
      worker ??= new Worker(new URL('./backup.worker.ts', import.meta.url), { type: 'module' })
    } catch (err) {
      reject(err)
      return
    }
    const current = worker
    const id = ++jobId
    const timeout = window.setTimeout(() => fail(new Error('timeout')), 60_000)
    const cleanup = () => {
      window.clearTimeout(timeout)
      current.removeEventListener('message', onMessage)
      current.removeEventListener('error', fail)
    }
    const onMessage = (event: MessageEvent<{ id: number; payload?: string; error?: string }>) => {
      if (event.data.id !== id) return
      cleanup()
      if (event.data.payload) resolve(event.data.payload)
      else reject(new Error(event.data.error))
    }
    const fail = (err: unknown) => {
      cleanup()
      workerFailed = true
      current.terminate()
      worker = null
      reject(err)
    }
    current.addEventListener('message', onMessage)
    current.addEventListener('error', fail)
    current.postMessage({ id })
  }).catch(() => buildBackupPayload(false))
}

let backupsStopped = false

export function stopBackupWorker(): void {
  backupsStopped = true
  worker?.terminate()
  worker = null
}

export async function scrubLocalBackups(): Promise<void> {
  const stale = await db.backups.filter((item) => item.payload.includes('"pinHash"') || item.payload.includes('"auth-session"')).toArray()
  for (const item of stale) {
    try {
      const parsed = JSON.parse(item.payload) as { tables?: Record<string, unknown[]> }
      if (parsed.tables?.users) parsed.tables.users = (parsed.tables.users as AppUser[]).map(withoutCredentials)
      if (parsed.tables?.meta) parsed.tables.meta = (parsed.tables.meta as MetaEntry[]).filter((row) => row.key !== 'auth-session')
      await db.backups.update(item.id!, { payload: JSON.stringify(parsed) })
    } catch {
      await db.backups.delete(item.id!)
    }
  }
}

export async function saveLocalBackup(automatic: boolean, label?: string): Promise<BackupRecord> {
  if (!automatic) assertAdmin()
  const payload = automatic ? await backgroundPayload() : await buildBackupPayload(false)
  if (backupsStopped) throw new Error('El sistema se está reiniciando.')
  const record: BackupRecord = {
    createdAt: Date.now(),
    label: label?.trim() || (automatic ? 'Respaldo automático' : 'Respaldo manual'),
    automatic,
    payload,
  }
  const id = await db.backups.add(record)
  const extras = await db.backups.orderBy('createdAt').reverse().filter((item) => !item.continuous).offset(12).toArray()
  if (extras.length) await db.backups.bulkDelete(extras.map((item) => item.id!).filter(Boolean))
  await db.meta.put({ key: 'last-backup-at', value: String(record.createdAt) })
  return { ...record, id }
}

export const WATCHED_TABLES = TABLES.filter((name) => name !== 'meta')

export async function saveContinuousBackup(reason?: string): Promise<BackupRecord> {
  const payload = await backgroundPayload()
  if (backupsStopped) throw new Error('El sistema se está reiniciando.')
  const record: BackupRecord = { createdAt: Date.now(), label: reason ? `Respaldo silencioso · ${reason}` : 'Respaldo silencioso', automatic: true, continuous: true, payload }
  const previous = await db.backups.filter((item) => item.continuous === true).toArray()
  const lastPoint = Number((await db.meta.get('last-restore-point'))?.value || 0)
  if (previous[0] && Date.now() - lastPoint > 30 * 60_000) {
    await db.backups.add({ createdAt: previous[0].createdAt, label: 'Punto de restauración automático', automatic: true, payload: previous[0].payload })
    await db.meta.put({ key: 'last-restore-point', value: String(Date.now()) })
    const extras = await db.backups.orderBy('createdAt').reverse().filter((item) => !item.continuous).offset(12).toArray()
    if (extras.length) await db.backups.bulkDelete(extras.map((item) => item.id!))
  }
  const id = await db.backups.put(previous[0]?.id ? { ...record, id: previous[0].id } : record)
  const extra = previous.slice(1).map((item) => item.id!)
  if (extra.length) await db.backups.bulkDelete(extra)
  return { ...record, id }
}

let backupRun: Promise<void> | null = null

export async function runScheduledBackup(): Promise<void> {
  if (backupsStopped) return
  if (backupRun) return backupRun
  backupRun = (async () => {
    await scrubLocalBackups()
    const settings = await getSettings()
    const every = Math.max(1, settings.backupEvery || 24)
    const unitMs = settings.backupUnit === 'days' ? 86_400_000 : 3_600_000
    const last = Number((await db.meta.get('last-backup-at'))?.value || 0)
    if (Date.now() - last < every * unitMs) return
    await saveLocalBackup(true)
  })().finally(() => {
    backupRun = null
  })
  return backupRun
}

export function downloadBackupJson(payload: string, filename = 'ferrepos-respaldo.json'): void {
  const blob = new Blob([payload], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  link.click()
  URL.revokeObjectURL(url)
}

export async function exportBackupJson(): Promise<void> {
  assertAdmin()
  downloadBackupJson(await buildBackupPayload(true))
}

export async function exportBackupExcel(): Promise<void> {
  const actor = assertSignedIn()
  if (!isAdmin(actor) && !can(actor, RESET_PERMISSION)) assertAdmin()
  const settings = await getSettings()
  const { modules } = settings
  const [products, sales, customers, partners, capital, users, purchases, returns, movements, payroll] = await Promise.all([
    db.products.toArray(),
    db.sales.toArray(),
    db.customers.toArray(),
    db.partners.toArray(),
    db.capitalMoves.toArray(),
    db.users.toArray(),
    db.purchases.toArray(),
    db.returns.toArray(),
    db.cashMovements.toArray(),
    db.payrollPayments.toArray(),
  ])
  const sizes = modules.sizes !== false
  const loyalty = modules.loyalty !== false
  const tax = settings.taxEnabled !== false || sales.some((item) => (item.taxAmount ?? 0) > 0)
  const dual = dualCurrencyOn(settings)
  const sheets: ExcelSheet[] = [
    {
      name: 'Productos',
      columns: [{ label: 'Código', kind: 'code' }, { label: 'Nombre' }, { label: 'Categoría' }, ...(sizes ? [{ label: 'Talla', kind: 'code' as const }] : []), { label: 'Stock', kind: 'number' }, { label: 'Costo', kind: 'money' }, { label: 'Precio', kind: 'money' }],
      rows: products.map((item) => [item.barcode, item.name, item.category, ...(sizes ? [item.size ?? ''] : []), item.stock, item.purchasePrice, item.salePrice]),
    },
    {
      name: 'Ventas',
      columns: [{ label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Cliente' }, { label: 'Pago' }, ...(tax ? [{ label: 'Impuesto', kind: 'money' as const }] : []), { label: 'Total', kind: 'money' }, ...(dual ? [{ label: `Total ${settings.secondaryCurrency}`, kind: 'number' as const }] : [])],
      rows: sales.map((item) => [saleFolio(item.id, settings), item.createdAt, item.customerName || 'Mostrador', PAYMENT_LABELS[item.paymentMethod] ?? item.paymentMethod, ...(tax ? [item.taxAmount ?? 0] : []), item.total, ...(dual ? [toSecondary(item.total, settings.exchangeRate)] : [])]),
    },
    {
      name: 'Clientes',
      columns: [{ label: 'Nombre' }, { label: 'Teléfono', kind: 'code' }, ...(loyalty ? [{ label: 'Puntos', kind: 'number' as const }] : [])],
      rows: customers.map((item) => [item.name, item.phone || '', ...(loyalty ? [item.points] : [])]),
    },
    {
      name: 'Compras',
      columns: [{ label: 'Compra', kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Proveedor' }, { label: 'Total', kind: 'money' }, { label: 'Pendiente', kind: 'money' }],
      rows: purchases.map((item) => [`CP-${String(item.id ?? 0).padStart(6, '0')}`, item.createdAt, item.supplierName, item.total, item.balance]),
    },
    {
      name: 'Movimientos de caja',
      columns: [{ label: 'Fecha', kind: 'date' }, { label: 'Tipo' }, { label: 'Concepto' }, { label: 'Método' }, { label: 'Monto', kind: 'money' }],
      rows: movements.map((item) => [item.createdAt, item.kind === 'in' ? 'Entrada' : 'Salida', item.concept, EXPENSE_METHOD_LABELS[item.paymentMethod ?? 'register'], item.amount]),
    },
  ]
  if (modules.returns !== false || returns.length) sheets.push({
    name: 'Devoluciones',
    columns: [{ label: folioColumn(settings), kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Reembolso' }, { label: 'Total', kind: 'money' }],
    rows: returns.map((item) => [saleFolio(item.saleId, settings), item.createdAt, refundLabel(item), item.total]),
  })
  if (modules.payroll !== false || payroll.length) sheets.push({
    name: 'Nómina',
    columns: [{ label: 'Comprobante', kind: 'code' }, { label: 'Fecha', kind: 'date' }, { label: 'Tipo' }, { label: 'Nombre' }, { label: 'Método' }, { label: 'Total', kind: 'money' }],
    rows: payroll.map((item) => [payrollCode(item.id), item.createdAt, item.kind === 'partner' ? 'Socio' : 'Empleado', item.name, item.reinvested ? 'Reinversión' : EXPENSE_METHOD_LABELS[item.method], item.total]),
  })
  if (modules.partners !== false || capital.length) sheets.push(
    {
      name: 'Socios',
      columns: [{ label: 'Nombre' }, { label: 'Porcentaje', kind: 'percent' }, { label: 'Activo' }],
      rows: partners.map((item) => [item.name, item.percent / 100, item.active ? 'Sí' : 'No']),
    },
    {
      name: 'Capital de socios',
      columns: [{ label: 'Fecha', kind: 'date' }, { label: 'Socio' }, { label: 'Movimiento' }, { label: 'Monto', kind: 'money' }, { label: 'Nota' }],
      rows: capital.map((item) => [item.createdAt, item.partnerName, CAPITAL_LABELS[item.kind ?? 'merchandise'], item.amount, item.note || '']),
    },
  )
  sheets.push({
    name: 'Usuarios',
    columns: [{ label: 'Nombre' }, { label: 'Usuario' }, { label: 'Rol' }, { label: 'Estado' }],
    rows: users.map((item) => [item.name, item.username, item.role === 'admin' ? 'Administrador' : item.roleName || 'Empleado', item.active ? 'Activo' : 'Inactivo']),
  })
  await downloadExcel(sheets, settings, `ferrepos-respaldo-${toDateInput(Date.now())}.xlsx`)
}

export function backupSummary(payload: string): { products: number; sales: number; customers: number; bytes: number } {
  try {
    const tables = (JSON.parse(payload) as { tables?: Record<string, unknown[]> }).tables ?? {}
    return { products: tables.products?.length ?? 0, sales: tables.sales?.length ?? 0, customers: tables.customers?.length ?? 0, bytes: payload.length }
  } catch {
    return { products: 0, sales: 0, customers: 0, bytes: payload.length }
  }
}

export async function restoreLocalBackup(id: number): Promise<void> {
  assertAdmin()
  const point = await db.backups.get(id)
  if (!point) throw new Error('Ese punto de restauración ya no existe.')
  const payload = point.payload
  const safety = await saveLocalBackup(false, 'Antes de restaurar')
  try {
    await importBackupJson(payload, true)
  } catch (err) {
    if (safety.id) await db.backups.delete(safety.id)
    throw err
  }
}

export async function deleteLocalBackup(id: number): Promise<void> {
  assertAdmin()
  await db.backups.delete(id)
}

export async function importBackupJson(text: string, keepSession = false): Promise<void> {
  assertAdmin()
  const parsed = JSON.parse(text) as { app?: string; tables?: Record<string, unknown[]> }
  if (parsed.app !== 'FerrePOS' || !parsed.tables) throw new Error('El archivo no es un respaldo de FerrePOS.')
  await db.transaction('rw', db.tables, async () => {
    const currentUsers = await db.users.toArray()
    const session = keepSession ? await db.meta.get('auth-session') : undefined
    const secret = await db.meta.get(SMTP_SECRET_KEY)
    for (const name of TABLES) {
      let rows = parsed.tables?.[name]
      if (name === 'users' && Array.isArray(rows)) {
        rows = (rows as AppUser[]).flatMap((user) => {
          if (user.pinHash && user.pinSalt) return user
          const current = currentUsers.find((item) => item.id === user.id && item.username === user.username)
          if (!current && keepSession) return []
          if (!current) throw new Error('Este respaldo no incluye los PIN de los usuarios. Usa un archivo exportado con Exportar JSON.')
          return { ...user, pinSalt: current.pinSalt, pinHash: current.pinHash }
        })
      }
      if (name === 'meta' && Array.isArray(rows)) rows = (rows as MetaEntry[]).filter((row) => !PRIVATE_META.includes(row.key))
      if (!Array.isArray(rows) && !['warranties', 'deliveryPickups', 'payrollEmployees', 'payrollPayments', 'leaveRequests', 'campaigns'].includes(name)) continue
      await db.table(name).clear()
      if (!Array.isArray(rows)) continue
      if (rows.length) await db.table(name).bulkPut(rows.map((row) => decodeValue(row)))
    }
    if (session) await db.meta.put(session)
    if (secret) await db.meta.put(secret)
  })
}
