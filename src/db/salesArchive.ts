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
  summarizeSalesByYear,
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

export async function listSaleYears(): Promise<YearSalesSummary[]> {
  return summarizeSalesByYear(await db.sales.toArray())
}

export async function salesOfYear(year: number) {
  return (await db.sales.toArray()).filter((sale) => saleYear(sale.createdAt) === year)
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
  return proof.fingerprint === archiveFingerprint(await salesOfYear(year))
}

export async function downloadYearArchive(year: number): Promise<SalesArchiveFile> {
  assertAdmin()
  const settings = await getSettings()
  const [sales, returns] = await Promise.all([salesOfYear(year), db.returns.toArray()])
  if (sales.length === 0) throw new Error('Ese año no tiene tickets para archivar.')
  const archive = buildSalesArchive(year, sales, returns, settings)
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
      name: 'Tickets',
      title: `Archivo fiscal ${year}`,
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
      name: 'Productos',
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
  ], settings, `archivo-fiscal-${year}.xlsx`)

  const json = JSON.stringify(archive)
  const compressed = await gzipText(json)
  const gzipped = compressed.type === 'application/gzip'
  downloadBlob(compressed, gzipped ? `archivo-consulta-${year}.json.gz` : `archivo-consulta-${year}.json`)
  sessionStorage.setItem(PROOF_KEY, JSON.stringify({ year, fingerprint: archiveFingerprint(sales), downloadedAt: Date.now() } satisfies ArchiveProof))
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

async function readPurgedYears(): Promise<Record<string, number>> {
  try {
    const raw = (await db.meta.get(PURGED_SALES_KEY))?.value
    return raw ? (JSON.parse(raw) as Record<string, number>) : {}
  } catch {
    return {}
  }
}

export async function saleWasPurged(createdAt: number): Promise<boolean> {
  const purged = await readPurgedYears()
  const year = saleYear(createdAt)
  const at = purged[String(year)]
  return Boolean(at && createdAt <= at)
}

async function deleteCloudSales(localIds: number[]): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || localIds.length === 0) return
  const session = await supabase.auth.getSession()
  if (!session.data.session) throw new Error('Inicia la sesión de la nube para vaciar el historial en Supabase.')
  const negocioId = await getNegocioId()
  for (let index = 0; index < localIds.length; index += 80) {
    const chunk = localIds.slice(index, index + 80)
    let query = supabase.from('sales').delete().in('local_id', chunk)
    if (negocioId) query = query.eq('negocio_id', negocioId)
    const { error } = await query
    if (error) throw new Error(error.message || 'No se pudo vaciar el historial en la nube.')
  }
}

export async function purgeYearSales(input: { year: number; challenge: MailChallenge; code: string; pin: string }): Promise<number> {
  const admin = assertAdmin()
  if (!(await archiveDownloadReady(input.year))) throw new Error('Primero descarga el archivo fiscal y de consulta de ese año.')
  await verifyMailChallenge(input.challenge, input.code.trim())
  if (!admin.pinHash || !(await verifyPin(input.pin.trim(), admin.pinSalt, admin.pinHash))) {
    throw new Error('El PIN del administrador no es correcto.')
  }
  const sales = await salesOfYear(input.year)
  const ids = sales.map((sale) => sale.id).filter((id): id is number => Boolean(id))
  if (ids.length === 0) throw new Error('Ese año ya no tiene tickets en este dispositivo.')
  await deleteCloudSales(ids)
  const purgedAt = Date.now()
  await db.transaction('rw', db.sales, db.syncQueue, db.meta, async () => {
    await db.sales.bulkDelete(ids)
    const queued = await db.syncQueue.where('entity').equals('sales').toArray()
    await db.syncQueue.bulkDelete(queued.filter((item) => ids.includes(item.localId)).map((item) => item.id!).filter(Boolean))
    const lastDeleted = Math.max(Number((await db.meta.get('last-deleted-sale'))?.value ?? 0), ...ids)
    await db.meta.put({ key: 'last-deleted-sale', value: String(lastDeleted) })
    const purged = await readPurgedYears()
    purged[String(input.year)] = purgedAt
    await db.meta.put({ key: PURGED_SALES_KEY, value: JSON.stringify(purged) })
  })
  sessionStorage.removeItem(PROOF_KEY)
  return ids.length
}
