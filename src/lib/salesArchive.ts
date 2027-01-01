import { formatDate, formatTime } from './dates'
import { saleFolio } from './folio'
import { roundMoney } from './money'
import { quoteCode } from './quoteShare'
import { PAYMENT_LABELS, type AppSettings, type CashShift, type Purchase, type Quote, type Sale, type SaleReturn } from '../types'

export const ARCHIVE_KIND = 'ferrepos-sales-archive'
export const PURGED_SALES_KEY = 'sales-archive-purged'

export type ArchiveDocKind = 'sales' | 'purchases' | 'shifts' | 'quotes'

export interface ArchivedSale extends Sale {
  folio: string
  status: string
  date: string
  time: string
}

export interface ArchivedPurchase extends Purchase {
  folio: string
  date: string
  time: string
}

export interface ArchivedShift extends CashShift {
  folio: string
  date: string
  time: string
}

export interface ArchivedQuote extends Quote {
  folio: string
  date: string
  time: string
}

export interface SalesArchiveFile {
  kind: typeof ARCHIVE_KIND
  version: 1 | 2
  year: number
  exportedAt: number
  storeName: string
  ticketCount: number
  totalAmount: number
  sales: ArchivedSale[]
  purchases: ArchivedPurchase[]
  shifts: ArchivedShift[]
  quotes: ArchivedQuote[]
}

export interface YearSalesSummary {
  year: number
  ticketCount: number
  totalAmount: number
  purchaseCount: number
  shiftCount: number
  quoteCount: number
}

export interface ArchiveBrowseItem {
  id?: number
  createdAt: number
  folio: string
  time: string
  party: string
  total: number
  detail: string
}

export function saleYear(createdAt: number): number {
  return new Date(createdAt).getFullYear()
}

export function shiftStamp(shift: Pick<CashShift, 'closedAt' | 'openedAt'>): number {
  return shift.closedAt || shift.openedAt
}

export function purchaseFolio(id?: number): string {
  return `COM-${String(id ?? 0).padStart(6, '0')}`
}

export function shiftFolio(id?: number): string {
  return `CT-${String(id ?? 0).padStart(6, '0')}`
}

export function saleStatus(sale: Sale, returns: SaleReturn[] = []): string {
  if (returns.some((item) => item.saleId === sale.id)) return 'Con devolución'
  if (sale.paymentMethod === 'cod' && sale.cod?.status === 'pending') return 'Contra entrega pendiente'
  if (sale.paymentMethod === 'credit' && sale.amountPaid < sale.total) return 'Crédito pendiente'
  if (sale.deliveryMode === 'delivery' && sale.deliveryStatus === 'pending') return 'Entrega pendiente'
  return 'Pagado'
}

export function summarizeArchiveYears(input: { sales: Sale[]; purchases: Purchase[]; shifts: CashShift[]; quotes: Quote[] }): YearSalesSummary[] {
  const years = new Map<number, YearSalesSummary>()
  const ensure = (year: number) => {
    const current = years.get(year) ?? { year, ticketCount: 0, totalAmount: 0, purchaseCount: 0, shiftCount: 0, quoteCount: 0 }
    years.set(year, current)
    return current
  }
  for (const sale of input.sales) {
    const current = ensure(saleYear(sale.createdAt))
    current.ticketCount += 1
    current.totalAmount = roundMoney(current.totalAmount + sale.total)
  }
  for (const purchase of input.purchases) ensure(saleYear(purchase.createdAt)).purchaseCount += 1
  for (const shift of input.shifts.filter((item) => item.status === 'closed')) ensure(saleYear(shiftStamp(shift))).shiftCount += 1
  for (const quote of input.quotes) ensure(saleYear(quote.createdAt)).quoteCount += 1
  return [...years.values()].sort((a, b) => b.year - a.year)
}

export function summarizeSalesByYear(sales: Sale[]): YearSalesSummary[] {
  return summarizeArchiveYears({ sales, purchases: [], shifts: [], quotes: [] })
}

export function buildSalesArchive(year: number, sales: Sale[], returns: SaleReturn[], settings: AppSettings, extras?: { purchases?: Purchase[]; shifts?: CashShift[]; quotes?: Quote[] }): SalesArchiveFile {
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
  const purchases = (extras?.purchases ?? [])
    .filter((purchase) => saleYear(purchase.createdAt) === year)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((purchase) => ({
      ...purchase,
      folio: purchaseFolio(purchase.id),
      date: formatDate(purchase.createdAt, settings.locale),
      time: formatTime(purchase.createdAt, settings.locale),
    }))
  const shifts = (extras?.shifts ?? [])
    .filter((shift) => shift.status === 'closed' && saleYear(shiftStamp(shift)) === year)
    .sort((a, b) => shiftStamp(a) - shiftStamp(b))
    .map((shift) => ({
      ...shift,
      folio: shiftFolio(shift.id),
      date: formatDate(shiftStamp(shift), settings.locale),
      time: formatTime(shiftStamp(shift), settings.locale),
    }))
  const quotes = (extras?.quotes ?? [])
    .filter((quote) => saleYear(quote.createdAt) === year)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map((quote) => ({
      ...quote,
      folio: quoteCode(quote),
      date: formatDate(quote.createdAt, settings.locale),
      time: formatTime(quote.createdAt, settings.locale),
    }))
  return {
    kind: ARCHIVE_KIND,
    version: 2,
    year,
    exportedAt: Date.now(),
    storeName: settings.storeName,
    ticketCount: archived.length,
    totalAmount: roundMoney(archived.reduce((sum, sale) => sum + sale.total, 0)),
    sales: archived,
    purchases,
    shifts,
    quotes,
  }
}

export function archiveFingerprint(input: { sales: Sale[]; purchases: Purchase[]; shifts: CashShift[]; quotes: Quote[] } | Sale[]): string {
  if (Array.isArray(input)) {
    return input.map((sale) => `s:${sale.id ?? 0}:${sale.createdAt}:${sale.total}`).sort().join('|')
  }
  return [
    ...input.sales.map((sale) => `s:${sale.id ?? 0}:${sale.createdAt}:${sale.total}`),
    ...input.purchases.map((purchase) => `p:${purchase.id ?? 0}:${purchase.createdAt}:${purchase.total}`),
    ...input.shifts.filter((shift) => shift.status === 'closed').map((shift) => `c:${shift.id ?? 0}:${shiftStamp(shift)}:${shift.countedCash ?? 0}`),
    ...input.quotes.map((quote) => `q:${quote.id ?? 0}:${quote.createdAt}:${quote.total}`),
  ].sort().join('|')
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

export function parseSalesArchive(raw: unknown): SalesArchiveFile {
  const data = raw && typeof raw === 'object' ? (raw as Partial<SalesArchiveFile>) : null
  if (!data || data.kind !== ARCHIVE_KIND || !Array.isArray(data.sales) || !Number.isInteger(data.year)) {
    throw new Error('Ese archivo no es un archivo histórico de FerrePOS.')
  }
  const year = data.year as number
  const sales = data.sales
  const purchases = asArray<ArchivedPurchase>(data.purchases)
  const shifts = asArray<ArchivedShift>(data.shifts)
  const quotes = asArray<ArchivedQuote>(data.quotes)
  return {
    kind: ARCHIVE_KIND,
    version: data.version === 2 ? 2 : 1,
    year,
    exportedAt: Number(data.exportedAt) || 0,
    storeName: data.storeName || '',
    ticketCount: sales.length,
    totalAmount: roundMoney(sales.reduce((sum, sale) => sum + (Number(sale.total) || 0), 0)),
    sales,
    purchases,
    shifts,
    quotes,
  }
}

export function findArchivedSale(archive: SalesArchiveFile, query: string): ArchivedSale | undefined {
  const clean = query.trim().toLowerCase()
  if (!clean) return undefined
  return archive.sales.find((sale) => saleMatchesArchiveQuery(sale, clean))
}

export function saleMatchesArchiveQuery(sale: ArchivedSale, query: string): boolean {
  return archiveItemMatches({ folio: sale.folio, party: sale.customerName || '', id: sale.id }, query)
}

export function archiveItemMatches(item: { folio?: string; party?: string; id?: number }, query: string): boolean {
  const clean = query.trim().toLowerCase()
  if (!clean) return true
  const folio = (item.folio || '').toLowerCase()
  const party = (item.party || '').toLowerCase()
  return folio === clean || folio.includes(clean) || String(item.id ?? '') === clean || party.includes(clean)
}

export const ARCHIVE_MONTHS = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']

export const ARCHIVE_TABS: { id: ArchiveDocKind; label: string }[] = [
  { id: 'sales', label: 'Tickets de Venta' },
  { id: 'purchases', label: 'Compras a Proveedores' },
  { id: 'shifts', label: 'Cierres de Caja / Turnos' },
  { id: 'quotes', label: 'Cotizaciones' },
]

export interface ArchiveMonthGroup<T extends { createdAt: number } = ArchivedSale> {
  month: number
  label: string
  ticketCount: number
  days: { day: number; ticketCount: number; sales: T[] }[]
}

export function archiveBrowseItems(archive: SalesArchiveFile, kind: ArchiveDocKind): ArchiveBrowseItem[] {
  if (kind === 'purchases') {
    return archive.purchases.map((purchase) => ({
      id: purchase.id,
      createdAt: purchase.createdAt,
      folio: purchase.folio || purchaseFolio(purchase.id),
      time: purchase.time,
      party: purchase.supplierName || 'Proveedor',
      total: purchase.total,
      detail: purchase.items.map((item) => `${item.qty} ${item.name}`).join(', '),
    }))
  }
  if (kind === 'shifts') {
    return archive.shifts.map((shift) => ({
      id: shift.id,
      createdAt: shiftStamp(shift),
      folio: shift.folio || shiftFolio(shift.id),
      time: shift.time,
      party: shift.closedBy || shift.cashier || 'Caja',
      total: shift.countedCash ?? shift.expectedCash ?? 0,
      detail: `Apertura ${shift.openingAmount} · Esperado ${shift.expectedCash ?? 0} · Contado ${shift.countedCash ?? 0}`,
    }))
  }
  if (kind === 'quotes') {
    return archive.quotes.map((quote) => ({
      id: quote.id,
      createdAt: quote.createdAt,
      folio: quote.folio || quoteCode(quote),
      time: quote.time,
      party: quote.customerName || 'Mostrador',
      total: quote.total,
      detail: quote.items.map((item) => `${item.qty} ${item.name}`).join(', '),
    }))
  }
  return archive.sales.map((sale) => ({
    id: sale.id,
    createdAt: sale.createdAt,
    folio: sale.folio,
    time: sale.time,
    party: sale.customerName || 'Mostrador',
    total: sale.total,
    detail: sale.items.map((item) => `${item.qty} ${item.name}`).join(', '),
  }))
}

export function archiveMonthGroups<T extends { createdAt: number; folio?: string; customerName?: string; id?: number }>(archive: { sales: T[] }, query = ''): ArchiveMonthGroup<T>[] {
  return groupArchiveRecords(archive.sales, query, (item) => ({ folio: item.folio, party: item.customerName, id: item.id }))
}

export function groupArchiveRecords<T extends { createdAt: number }>(records: T[], query: string, identity: (item: T) => { folio?: string; party?: string; id?: number }): ArchiveMonthGroup<T>[] {
  const months = new Map<number, Map<number, T[]>>()
  for (const item of records) {
    if (!archiveItemMatches(identity(item), query)) continue
    const date = new Date(item.createdAt)
    const month = date.getMonth()
    const day = date.getDate()
    const days = months.get(month) ?? new Map<number, T[]>()
    const list = days.get(day) ?? []
    list.push(item)
    days.set(day, list)
    months.set(month, days)
  }
  return [...months.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([month, days]) => {
      const grouped = [...days.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([day, sales]) => ({ day, ticketCount: sales.length, sales: sales.sort((a, b) => a.createdAt - b.createdAt) }))
      return {
        month,
        label: ARCHIVE_MONTHS[month] ?? String(month + 1),
        ticketCount: grouped.reduce((sum, item) => sum + item.ticketCount, 0),
        days: grouped,
      }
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
