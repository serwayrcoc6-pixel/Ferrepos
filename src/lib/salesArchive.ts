import { formatDate, formatTime } from './dates'
import { saleFolio } from './folio'
import { roundMoney } from './money'
import { PAYMENT_LABELS, type AppSettings, type Sale, type SaleReturn } from '../types'

export const ARCHIVE_KIND = 'ferrepos-sales-archive'
export const PURGED_SALES_KEY = 'sales-archive-purged'

export interface ArchivedSale extends Sale {
  folio: string
  status: string
  date: string
  time: string
}

export interface SalesArchiveFile {
  kind: typeof ARCHIVE_KIND
  version: 1
  year: number
  exportedAt: number
  storeName: string
  ticketCount: number
  totalAmount: number
  sales: ArchivedSale[]
}

export interface YearSalesSummary {
  year: number
  ticketCount: number
  totalAmount: number
}

export function saleYear(createdAt: number): number {
  return new Date(createdAt).getFullYear()
}

export function saleStatus(sale: Sale, returns: SaleReturn[] = []): string {
  if (returns.some((item) => item.saleId === sale.id)) return 'Con devolución'
  if (sale.paymentMethod === 'cod' && sale.cod?.status === 'pending') return 'Contra entrega pendiente'
  if (sale.paymentMethod === 'credit' && sale.amountPaid < sale.total) return 'Crédito pendiente'
  if (sale.deliveryMode === 'delivery' && sale.deliveryStatus === 'pending') return 'Entrega pendiente'
  return 'Pagado'
}

export function summarizeSalesByYear(sales: Sale[]): YearSalesSummary[] {
  const years = new Map<number, YearSalesSummary>()
  for (const sale of sales) {
    const year = saleYear(sale.createdAt)
    const current = years.get(year) ?? { year, ticketCount: 0, totalAmount: 0 }
    current.ticketCount += 1
    current.totalAmount = roundMoney(current.totalAmount + sale.total)
    years.set(year, current)
  }
  return [...years.values()].sort((a, b) => b.year - a.year)
}

export function buildSalesArchive(year: number, sales: Sale[], returns: SaleReturn[], settings: AppSettings): SalesArchiveFile {
  const archived = sales
    .filter((sale) => saleYear(sale.createdAt) === year)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((sale) => ({
      ...sale,
      folio: saleFolio(sale.id, settings),
      status: saleStatus(sale, returns),
      date: formatDate(sale.createdAt, settings.locale),
      time: formatTime(sale.createdAt, settings.locale),
    }))
  return {
    kind: ARCHIVE_KIND,
    version: 1,
    year,
    exportedAt: Date.now(),
    storeName: settings.storeName,
    ticketCount: archived.length,
    totalAmount: roundMoney(archived.reduce((sum, sale) => sum + sale.total, 0)),
    sales: archived,
  }
}

export function archiveFingerprint(sales: Sale[]): string {
  return sales
    .map((sale) => `${sale.id ?? 0}:${sale.createdAt}:${sale.total}`)
    .sort()
    .join('|')
}

export function parseSalesArchive(raw: unknown): SalesArchiveFile {
  const data = raw && typeof raw === 'object' ? (raw as Partial<SalesArchiveFile>) : null
  if (!data || data.kind !== ARCHIVE_KIND || !Array.isArray(data.sales) || !Number.isInteger(data.year)) {
    throw new Error('Ese archivo no es un archivo histórico de ventas de FerrePOS.')
  }
  const year = data.year as number
  return {
    kind: ARCHIVE_KIND,
    version: 1,
    year,
    exportedAt: Number(data.exportedAt) || 0,
    storeName: data.storeName || '',
    ticketCount: data.sales.length,
    totalAmount: roundMoney(data.sales.reduce((sum, sale) => sum + (Number(sale.total) || 0), 0)),
    sales: data.sales,
  }
}

export function findArchivedSale(archive: SalesArchiveFile, query: string): ArchivedSale | undefined {
  const clean = query.trim().toLowerCase()
  if (!clean) return undefined
  return archive.sales.find((sale) => {
    const folio = (sale.folio || '').toLowerCase()
    return folio === clean || folio.includes(clean) || String(sale.id ?? '') === clean
  })
}

export function paymentLabel(sale: Pick<Sale, 'paymentMethod'>): string {
  return PAYMENT_LABELS[sale.paymentMethod] ?? sale.paymentMethod
}

export async function gzipText(text: string): Promise<Blob> {
  if (typeof CompressionStream === 'undefined') return new Blob([text], { type: 'application/json' })
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Blob([await new Response(stream).arrayBuffer()], { type: 'application/gzip' })
}

export async function readArchiveFile(file: File): Promise<SalesArchiveFile> {
  const bytes = new Uint8Array(await file.arrayBuffer())
  const gzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
  let text = ''
  if (gzip) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Este dispositivo no puede abrir el archivo comprimido.')
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    text = await new Response(stream).text()
  } else {
    text = new TextDecoder().decode(bytes)
  }
  return parseSalesArchive(JSON.parse(text) as unknown)
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}
