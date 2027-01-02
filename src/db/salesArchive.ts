import { assertAdmin } from '../lib/access'
import { verifyPin } from '../lib/auth'
import { getNegocioId } from '../lib/negocio'
import { getSupabase } from '../lib/supabase'
import {
  archiveFingerprint,
  buildSalesArchive,
  downloadBlob,
  gzipText,
  PURGED_SALES_KEY,
  saleYear,
  shiftStamp,
  summarizeArchiveYears,
  type ArchiveDocKind,
  type SalesArchiveFile,
  type YearSalesSummary,
} from '../lib/salesArchive'
import { downloadExcel } from '../lib/excel'
import { paymentLabel } from '../lib/salesArchive'
import { db, getSettings } from './database'
import { requestArchiveChallenge, verifyMailChallenge, type MailChallenge } from './mail'
import { adminEmail } from '../lib/payroll'

const PROOF_KEY = 'ferrepos-archive-proof'

interface ArchiveProof {
  year: number
  fingerprint: string
  downloadedAt: number
}

type PurgedStore = Partial<Record<ArchiveDocKind, Record<string, number>>>

export async function listSaleYears(): Promise<YearSalesSummary[]> {
  const [sales, purchases, shifts, quotes] = await Promise.all([
    db.sales.toArray(),
    db.purchases.toArray(),
    db.shifts.toArray(),
    db.quotes.toArray(),
  ])
  return summarizeArchiveYears({ sales, purchases, shifts, quotes })
}

export async function recordsOfYear(year: number) {
  const [sales, purchases, shifts, quotes] = await Promise.all([
    db.sales.toArray(),
    db.purchases.toArray(),
    db.shifts.toArray(),
    db.quotes.toArray(),
  ])
  return {
    sales: sales.filter((sale) => saleYear(sale.createdAt) === year),
    purchases: purchases.filter((purchase) => saleYear(purchase.createdAt) === year),
    shifts: shifts.filter((shift) => shift.status === 'closed' && saleYear(shiftStamp(shift)) === year),
    quotes: quotes.filter((quote) => saleYear(quote.createdAt) === year),
  }
}

export async function salesOfYear(year: number) {
  return (await recordsOfYear(year)).sales
}

function readProof(): ArchiveProof | null {
  try {
    const raw = sessionStorage.getItem(PROOF_KEY)
    return raw ? (JSON.parse(raw) as ArchiveProof) : null
  } catch {
    return null
  }
}

export async function archiveDownloadReady(year: number): Promise<boolean> {
  const proof = readProof()
  if (!proof || proof.year !== year) return false
  return proof.fingerprint === archiveFingerprint(await recordsOfYear(year))
}

export async function downloadYearArchive(year: number): Promise<SalesArchiveFile> {
  assertAdmin()
  const settings = await getSettings()
  const records = await recordsOfYear(year)
  const returns = await db.returns.toArray()
  if (records.sales.length + records.purchases.length + records.shifts.length + records.quotes.length === 0) {
    throw new Error('Ese año no tiene registros para archivar.')
  }
  const archive = buildSalesArchive(year, records.sales, returns, settings, records)
  const ticketRows = archive.sales.map((sale) => [
    sale.folio,
    sale.createdAt,
    sale.date,
    sale.time,
    sale.customerName || 'Mostrador',
    sale.customerTaxId || '',
    sale.cashierName || '',
    sale.items.map((item) => `${item.qty} ${item.unitLabel || 'Unidad'} ${item.name}`).join('\n'),
    sale.subtotal,
    sale.discountAmount + (sale.pointsDiscount ?? 0) + (sale.storeCreditUsed ?? 0),
    sale.taxAmount ?? 0,
    sale.total,
    paymentLabel(sale),
    sale.status,
  ])
  const lineRows = archive.sales.flatMap((sale) => sale.items.map((item) => [
    sale.folio,
    sale.createdAt,
    item.barcode,
    item.name,
    item.qty,
    item.unitLabel || 'Unidad',
    item.unitPrice,
    item.qty * item.unitPrice,
  ]))
  await downloadExcel([
    {
      name: 'Tickets de Venta',
      title: `Archivo fiscal ${year} · Tickets de Venta`,
      subtitle: settings.storeName,
      columns: [
        { label: 'Folio', kind: 'code' },
        { label: 'Fecha y hora', kind: 'date' },
        { label: 'Fecha', kind: 'text' },
        { label: 'Hora', kind: 'text' },
        { label: 'Cliente', kind: 'text' },
        { label: 'NIT', kind: 'code' },
        { label: 'Cajero', kind: 'text' },
        { label: 'Productos', kind: 'text', wrap: true },
        { label: 'Subtotal', kind: 'money' },
        { label: 'Descuentos', kind: 'money' },
        { label: 'Impuestos', kind: 'money' },
        { label: 'Total', kind: 'money' },
        { label: 'Método de pago', kind: 'text' },
        { label: 'Estado', kind: 'text' },
      ],
      rows: ticketRows,
      totals: ['', '', '', '', '', '', '', 'Total', '', '', '', archive.totalAmount, '', ''],
    },
    {
      name: 'Productos de Venta',
      title: `Detalle de productos ${year}`,
      columns: [
        { label: 'Folio', kind: 'code' },
        { label: 'Fecha', kind: 'date' },
        { label: 'Código', kind: 'code' },
        { label: 'Producto', kind: 'text' },
        { label: 'Cantidad', kind: 'number' },
        { label: 'Unidad', kind: 'text' },
        { label: 'Precio', kind: 'money' },
        { label: 'Importe', kind: 'money' },
      ],
      rows: lineRows,
    },
    {
      name: 'Compras',
      title: `Archivo fiscal ${year} · Compras a Proveedores`,
      subtitle: settings.storeName,
      columns: [
        { label: 'Folio', kind: 'code' },
        { label: 'Fecha y hora', kind: 'date' },
        { label: 'Proveedor', kind: 'text' },
        { label: 'Productos', kind: 'text', wrap: true },
        { label: 'Total', kind: 'money' },
        { label: 'Estado', kind: 'text' },
      ],
      rows: archive.purchases.map((purchase) => [
        purchase.folio,
        purchase.createdAt,
        purchase.supplierName,
        purchase.items.map((item) => `${item.qty} ${item.name}`).join('\n'),
        purchase.total,
        purchase.paymentStatus === 'credit' ? 'Crédito' : 'Pagada',
      ]),
    },
    {
      name: 'Cierres de Caja',
      title: `Archivo fiscal ${year} · Cierres de Caja / Turnos`,
      subtitle: settings.storeName,
      columns: [
        { label: 'Folio', kind: 'code' },
        { label: 'Cierre', kind: 'date' },
        { label: 'Cajero', kind: 'text' },
        { label: 'Apertura', kind: 'money' },
        { label: 'Esperado', kind: 'money' },
        { label: 'Contado', kind: 'money' },
        { label: 'Diferencia', kind: 'money' },
      ],
      rows: archive.shifts.map((shift) => [
        shift.folio,
        shiftStamp(shift),
        shift.closedBy || shift.cashier,
        shift.openingAmount,
        shift.expectedCash ?? 0,
        shift.countedCash ?? 0,
        shift.difference ?? 0,
      ]),
    },
    {
      name: 'Cotizaciones',
      title: `Archivo fiscal ${year} · Cotizaciones`,
      subtitle: settings.storeName,
      columns: [
        { label: 'Folio', kind: 'code' },
        { label: 'Fecha y hora', kind: 'date' },
        { label: 'Cliente', kind: 'text' },
        { label: 'Productos', kind: 'text', wrap: true },
        { label: 'Total', kind: 'money' },
        { label: 'Estado', kind: 'text' },
      ],
      rows: archive.quotes.map((quote) => [
        quote.folio,
        quote.createdAt,
        quote.customerName || 'Mostrador',
        quote.items.map((item) => `${item.qty} ${item.name}`).join('\n'),
        quote.total,
        quote.status === 'converted' ? 'Convertida' : 'Abierta',
      ]),
    },
  ], settings, `archivo-fiscal-${year}.xlsx`)

  const json = JSON.stringify(archive)
  const compressed = await gzipText(json)
  const gzipped = compressed.type === 'application/gzip'
  downloadBlob(compressed, gzipped ? `archivo-consulta-${year}.json.gz` : `archivo-consulta-${year}.json`)
  sessionStorage.setItem(PROOF_KEY, JSON.stringify({ year, fingerprint: archiveFingerprint(records), downloadedAt: Date.now() } satisfies ArchiveProof))
  return archive
}

export async function sendYearPurgeCode(year: number): Promise<MailChallenge> {
  assertAdmin()
  if (!(await archiveDownloadReady(year))) throw new Error('Primero descarga el archivo fiscal y de consulta de ese año.')
  const settings = await getSettings()
  const to = adminEmail(settings, await db.users.toArray())
  if (!to) throw new Error('Registra el correo del administrador en Configuración o en su ficha de usuario.')
  return requestArchiveChallenge(to, year)
}

async function readPurgedStore(): Promise<PurgedStore> {
  try {
    const raw = (await db.meta.get(PURGED_SALES_KEY))?.value
    if (!raw) return {}
    const parsed = JSON.parse(raw) as PurgedStore | Record<string, number>
    if (parsed && typeof parsed === 'object' && ('sales' in parsed || 'quotes' in parsed || 'shifts' in parsed || 'purchases' in parsed)) {
      return parsed as PurgedStore
    }
    return { sales: parsed as Record<string, number> }
  } catch {
    return {}
  }
}

export async function recordWasPurged(kind: ArchiveDocKind, createdAt: number): Promise<boolean> {
  const purged = await readPurgedStore()
  const year = saleYear(createdAt)
  const at = purged[kind]?.[String(year)]
  return Boolean(at && createdAt <= at)
}

export async function saleWasPurged(createdAt: number): Promise<boolean> {
  return recordWasPurged('sales', createdAt)
}

async function deleteCloudRows(table: string, localIds: number[]): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || localIds.length === 0) return
  const { deleteCloudRow, hasRealSupabaseAuthUser } = await import('./cloudWrite')
  if (!(await hasRealSupabaseAuthUser())) {
    for (const localId of localIds) await deleteCloudRow(table, localId)
    return
  }
  const session = await supabase.auth.getSession()
  if (!session.data.session) throw new Error('Inicia la sesión de la nube para vaciar el historial en Supabase.')
  const negocioId = await getNegocioId()
  for (let index = 0; index < localIds.length; index += 80) {
    const chunk = localIds.slice(index, index + 80)
    let query = supabase.from(table).delete().in('local_id', chunk)
    if (negocioId) query = query.eq('negocio_id', negocioId)
    const { error } = await query
    if (error) throw new Error(error.message || 'No se pudo vaciar el historial en la nube.')
  }
}

async function dropQueued(entity: string, ids: number[]) {
  const queued = await db.syncQueue.where('entity').equals(entity).toArray()
  await db.syncQueue.bulkDelete(queued.filter((item) => ids.includes(item.localId)).map((item) => item.id!).filter(Boolean))
}

export async function purgeYearSales(input: { year: number; challenge: MailChallenge; code: string; pin: string; includePurchases?: boolean }): Promise<number> {
  const admin = assertAdmin()
  if (!(await archiveDownloadReady(input.year))) throw new Error('Primero descarga el archivo fiscal y de consulta de ese año.')
  await verifyMailChallenge(input.challenge, input.code.trim())
  if (!admin.pinHash || !(await verifyPin(input.pin.trim(), admin.pinSalt, admin.pinHash))) {
    throw new Error('El PIN del administrador no es correcto.')
  }
  const records = await recordsOfYear(input.year)
  const saleIds = records.sales.map((sale) => sale.id).filter((id): id is number => Boolean(id))
  const quoteIds = records.quotes.map((quote) => quote.id).filter((id): id is number => Boolean(id))
  const shiftIds = records.shifts.map((shift) => shift.id).filter((id): id is number => Boolean(id))
  const purchaseIds = input.includePurchases ? records.purchases.map((purchase) => purchase.id).filter((id): id is number => Boolean(id)) : []
  const returnIds = (await db.returns.toArray()).filter((item) => item.saleId && saleIds.includes(item.saleId)).map((item) => item.id).filter((id): id is number => Boolean(id))
  const movementIds = (await db.cashMovements.toArray()).filter((item) => shiftIds.includes(item.shiftId)).map((item) => item.id).filter((id): id is number => Boolean(id))
  const total = saleIds.length + quoteIds.length + shiftIds.length + purchaseIds.length
  if (total === 0) throw new Error('Ese año ya no tiene registros para vaciar en este dispositivo.')
  await deleteCloudRows('sales', saleIds)
  await deleteCloudRows('returns', returnIds)
  await deleteCloudRows('quotes', quoteIds)
  await deleteCloudRows('shifts', shiftIds)
  await deleteCloudRows('cash_movements', movementIds)
  if (input.includePurchases) await deleteCloudRows('purchases', purchaseIds)
  const purgedAt = Date.now()
  await db.transaction('rw', [db.sales, db.returns, db.quotes, db.shifts, db.cashMovements, db.purchases, db.syncQueue, db.meta], async () => {
    if (saleIds.length) await db.sales.bulkDelete(saleIds)
    if (returnIds.length) await db.returns.bulkDelete(returnIds)
    if (quoteIds.length) await db.quotes.bulkDelete(quoteIds)
    if (shiftIds.length) await db.shifts.bulkDelete(shiftIds)
    if (movementIds.length) await db.cashMovements.bulkDelete(movementIds)
    if (purchaseIds.length) await db.purchases.bulkDelete(purchaseIds)
    await dropQueued('sales', saleIds)
    await dropQueued('returns', returnIds)
    await dropQueued('quotes', quoteIds)
    await dropQueued('shifts', shiftIds)
    await dropQueued('cashMovements', movementIds)
    await dropQueued('purchases', purchaseIds)
    if (saleIds.length) {
      const lastDeleted = Math.max(Number((await db.meta.get('last-deleted-sale'))?.value ?? 0), ...saleIds)
      await db.meta.put({ key: 'last-deleted-sale', value: String(lastDeleted) })
    }
    const purged = await readPurgedStore()
    purged.sales = { ...(purged.sales ?? {}), [String(input.year)]: purgedAt }
    purged.quotes = { ...(purged.quotes ?? {}), [String(input.year)]: purgedAt }
    purged.shifts = { ...(purged.shifts ?? {}), [String(input.year)]: purgedAt }
    if (input.includePurchases) purged.purchases = { ...(purged.purchases ?? {}), [String(input.year)]: purgedAt }
    await db.meta.put({ key: PURGED_SALES_KEY, value: JSON.stringify(purged) })
  })
  sessionStorage.removeItem(PROOF_KEY)
  return total
}
