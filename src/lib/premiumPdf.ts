import { COD_ALERT, codLabel, purchaseCodAmount } from './sales'
import { payrollCode, rangeLabel, shortDate, totalBonus } from './payroll'
import { folioLabel, folioSettings, formatFolio, saleFolio } from './folio'
import { jsPDF } from 'jspdf'
import { DEFAULT_PDF, EXPENSE_METHOD_LABELS, PAY_FREQUENCY_LABELS, PAYMENT_LABELS, type PayrollPayment, type AppSettings, type PdfDesign, type PdfFont, type PdfKind, type Purchase, type Quote, type Sale, type Supplier } from '../types'
import { currencyLocale, dualCurrencyOn, toSecondary, saleSecondary } from './currency'
import { formatDate, formatDateTime } from './dates'
import { formatMoney } from './money'
import { creditTermsLabel } from './credit'
import { ticketDay } from './creditTicket'
import { quoteCode, quoteDeliveryLabel, visibleQuoteNote } from './quoteShare'
import { pointsValidity } from './tax'
import { freightSummary, systemWeightUnit } from './logistics'
import { downPaymentLabel } from './credit'
import { purchaseMethodLabel, purchasePaymentLines } from './purchasePayments'
import { storedImageToBlob, type StoredImage } from './storedImage'

type Rgb = [number, number, number]

export interface PremiumDocument {
  type: PdfKind
  kind: string
  code: string
  date: number
  partyLabel: string
  party: string[]
  seller?: string
  details: [string, string][]
  rows: { qty: number; name: string; note?: string; price: number }[]
  totals: [string, number][]
  total: number
  secondary?: [string, string]
  notes: string[]
  footerNotes: string[]
  codAmount?: number
  payroll?: boolean
}

export const PDF_TEMPLATES: { id: PdfDesign['template']; label: string; hint: string }[] = [
  { id: 'modern', label: 'Moderno', hint: 'Encabezado de color sólido' },
  { id: 'classic', label: 'Clásico', hint: 'Franja lateral y líneas finas' },
  { id: 'minimal', label: 'Minimalista', hint: 'Fondo blanco con acentos' },
  { id: 'executive', label: 'Ejecutivo', hint: 'Cabecera oscura y bloque destacado' },
  { id: 'cards', label: 'Tarjetas', hint: 'Bloques redondeados y suaves' },
]

export const PDF_KINDS: { id: PdfKind; label: string }[] = [
  { id: 'sale', label: 'Venta' },
  { id: 'quote', label: 'Cotización' },
  { id: 'purchase', label: 'Compra' },
]

export const PDF_FONTS: { id: PdfFont; label: string; css: string }[] = [
  { id: 'helvetica', label: 'Helvetica · Moderna', css: 'Helvetica, Arial, sans-serif' },
  { id: 'times', label: 'Times · Elegante', css: '"Times New Roman", Times, serif' },
  { id: 'courier', label: 'Courier · Técnica', css: '"Courier New", Courier, monospace' },
]

export function pdfDesign(settings: AppSettings, kind: PdfKind = 'sale'): PdfDesign {
  const base = { ...DEFAULT_PDF, ...settings.pdf, secondaryColor: settings.pdf?.secondaryColor ?? settings.pdf?.color ?? DEFAULT_PDF.color }
  const design = { ...base, ...settings.pdfByKind?.[kind] }
  return { ...design, margin: Math.min(30, Math.max(8, Number(design.margin) || 16)) }
}

export function mix(a: string, b: string, amount: number): Rgb {
  const from = hexToRgb(a)
  const to = hexToRgb(b)
  return from.map((channel, index) => Math.round(channel + (to[index] - channel) * amount)) as Rgb
}

export function hexToRgb(hex: string): Rgb {
  const value = /^#?([0-9a-f]{6})$/i.exec(hex)?.[1] ?? '0e7490'
  return [parseInt(value.slice(0, 2), 16), parseInt(value.slice(2, 4), 16), parseInt(value.slice(4, 6), 16)]
}

export function templateSecondary(design: Pick<PdfDesign, 'template' | 'color' | 'secondaryColor'>): string {
  const second = design.secondaryColor ?? design.color
  if (design.template !== 'executive' || second.toLowerCase() !== design.color.toLowerCase()) return second
  return `#${mix(design.color, '#0b1220', 0.72).map((channel) => channel.toString(16).padStart(2, '0')).join('')}`
}

export function contrastOn(hex: string): string {
  const [r, g, b] = hexToRgb(hex)
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? '#111827' : '#ffffff'
}

export function rgbCss([r, g, b]: Rgb): string {
  return `rgb(${r}, ${g}, ${b})`
}

export function storePhoneLabel(settings: Pick<AppSettings, 'storePhone'>): string {
  return `Tel. ${settings.storePhone?.trim() || 'sin registrar'}`
}

function clean(value: string): string {
  return value
    .replace(/[\u00a0\u202f\u2009]/g, ' ')
    .replace(/[−–—]/g, '-')
    .replace(/₡/g, 'CRC ')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[^\x20-\x7e\u00a1-\u00ff€]/g, '')
}

async function logoImage(image?: StoredImage): Promise<{ data: string; ratio: number } | null> {
  const blob = await storedImageToBlob(image)
  if (!blob) return null
  try {
    const bitmap = await createImageBitmap(blob)
    const scale = Math.min(1, 300 / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return { data: canvas.toDataURL('image/png'), ratio: canvas.width / canvas.height }
  } catch {
    return null
  }
}

export async function buildPremiumPdf(data: PremiumDocument, settings: AppSettings): Promise<jsPDF> {
  const base = pdfDesign(settings, data.type)
  const design: PdfDesign = data.payroll ? { ...base, template: 'executive', footer: 'Comprobante de nómina' } : base
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const W = 210
  const H = 297
  const M = design.margin
  const T = Math.max(0, M - 12)
  const accent = hexToRgb(design.color)
  const onAccent = hexToRgb(contrastOn(design.color))
  const secondHex = templateSecondary(design)
  const second = hexToRgb(secondHex)
  const onSecond = hexToRgb(contrastOn(secondHex))
  const paper = hexToRgb(design.background)
  const soft = mix(design.color, design.background, 0.9)
  const ink = hexToRgb(design.textColor)
  const muted = mix(design.textColor, design.background, 0.4)
  const line = mix(design.textColor, design.background, 0.88)
  const zebra = mix(design.textColor, design.background, 0.96)
  const split = W - M - 72
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const font = (size: number, style: 'normal' | 'bold' = 'normal', color: Rgb = ink) => {
    doc.setFont(design.font, style)
    doc.setFontSize(size)
    doc.setTextColor(...color)
  }
  const text = (value: string, x: number, y: number, align: 'left' | 'right' | 'center' = 'left') => doc.text(clean(value), x, y, { align })
  const fit = (value: string, max: number) => {
    let out = clean(value)
    if (doc.getTextWidth(out) <= max) return out
    while (out.length > 1 && doc.getTextWidth(`${out}...`) > max) out = out.slice(0, -1)
    return `${out.trimEnd()}...`
  }
  const logo = design.showLogo ? await logoImage(settings.logo) : null
  const modern = design.template === 'modern'
  const classic = design.template === 'classic'
  const minimal = design.template === 'minimal'
  const executive = design.template === 'executive'
  const cards = design.template === 'cards'
  const softSecond = mix(design.secondaryColor, design.background, 0.88)

  const pageFrame = () => {
    doc.setFillColor(...paper)
    doc.rect(0, 0, W, H, 'F')
    if (classic) {
      doc.setFillColor(...accent)
      doc.rect(0, 0, 5, H, 'F')
    }
    if (minimal) {
      doc.setFillColor(...accent)
      doc.rect(0, 0, W, 2.5, 'F')
    }
    if (executive) {
      doc.setFillColor(...second)
      doc.rect(0, H - 5, W, 5, 'F')
      doc.setFillColor(...accent)
      doc.rect(0, H - 5, W * 0.35, 5, 'F')
    }
  }
  pageFrame()

  const headInk = modern ? onAccent : executive ? onSecond : ink
  const headMuted: Rgb = modern ? onAccent : executive ? onSecond : muted
  if (executive) {
    doc.setFillColor(...second)
    doc.rect(0, 0, W, 46 + T, 'F')
    doc.setFillColor(...accent)
    doc.rect(split - 4, 0, W - split + 4, 46 + T, 'F')
  }
  if (cards) {
    doc.setFillColor(...soft)
    doc.roundedRect(M - 4, 6 + T, W - M * 2 + 8, 40, 5, 5, 'F')
    doc.setFillColor(...accent)
    doc.roundedRect(split, 10 + T, W - M - split, 24, 4, 4, 'F')
  }
  if (modern) {
    doc.setFillColor(...accent)
    doc.rect(0, 0, W, 46 + T, 'F')
    doc.setFillColor(...second)
    doc.rect(0, 46 + T, W, 1.5, 'F')
  }
  let left = M
  if (logo) {
    const box = 22
    const w = logo.ratio >= 1 ? box : box * logo.ratio
    const h = logo.ratio >= 1 ? box / logo.ratio : box
    if (modern || executive || cards) {
      doc.setFillColor(255, 255, 255)
      doc.roundedRect(M - 1.5, 10.5 + T, box + 3, box + 3, 2, 2, 'F')
    }
    doc.addImage(logo.data, 'PNG', M + (box - w) / 2, 12 + T + (box - h) / 2, w, h)
    left = M + box + 6
  }
  const nameWidth = W - M - 76 - left
  font(16, 'bold', classic || cards ? accent : headInk)
  text(fit(settings.storeName, nameWidth), left, 16 + T)
  let hy = 22 + T
  font(8.5, 'normal', headMuted)
  if (settings.storeTagline) { text(fit(settings.storeTagline, nameWidth), left, hy); hy += 4.5 }
  if (settings.storeAddress) { text(fit(settings.storeAddress, nameWidth), left, hy); hy += 4.5 }
  font(9, 'bold', headInk)
  text(fit(storePhoneLabel(settings), nameWidth), left, hy)
  hy += 4.5
  if (settings.taxId) {
    font(8.5, 'normal', headMuted)
    text(fit(`RUC / NIT / RFC: ${settings.taxId}`, nameWidth), left, hy)
  }
  const badge = executive || cards
  const right = cards ? W - M - 4 : W - M
  font(15, 'bold', modern || badge ? onAccent : accent)
  text(data.kind.toUpperCase(), right, 17 + T, 'right')
  font(10, 'bold', badge ? onAccent : headInk)
  text(settings.folio && folioLabel(settings) ? `${folioLabel(settings)} ${data.code}` : data.code, right, 24 + T, 'right')
  font(8.5, 'normal', badge ? onAccent : headMuted)
  text(formatDateTime(data.date, settings.locale), right, 29.5 + T, 'right')
  if (classic) {
    doc.setDrawColor(...accent)
    doc.setLineWidth(0.6)
    doc.line(M, 44 + T, W - M, 44 + T)
  }
  if (minimal) {
    doc.setDrawColor(...line)
    doc.setLineWidth(0.3)
    doc.line(M, 44 + T, W - M, 44 + T)
  }

  let y = 54 + T
  const details: [string, string][] = [...data.details]
  if (design.showSeller && data.seller) details.unshift(['Vendedor', data.seller])
  const infoHeight = Math.max(data.party.length, details.length, 1) * 5 + 10
  if (executive) {
    doc.setDrawColor(...line)
    doc.setLineWidth(0.4)
    doc.rect(M, y - 4, W - M * 2, infoHeight, 'S')
    doc.setFillColor(...accent)
    doc.rect(M, y - 4, 1.2, infoHeight, 'F')
  } else if (cards) {
    doc.setFillColor(...zebra)
    doc.roundedRect(M, y - 4, split - M - 3, infoHeight, 4, 4, 'F')
    doc.setFillColor(...softSecond)
    doc.roundedRect(split, y - 4, W - M - split, infoHeight, 4, 4, 'F')
  } else if (!minimal) {
    doc.setFillColor(...(modern ? soft : zebra))
    doc.roundedRect(M, y - 4, W - M * 2, infoHeight, 2, 2, 'F')
  }
  const pad = minimal ? 0 : 4
  font(7.5, 'bold', second)
  text(data.partyLabel.toUpperCase(), M + pad, y + 1)
  data.party.forEach((value, index) => {
    font(index === 0 ? 10 : 8.5, index === 0 ? 'bold' : 'normal', index === 0 ? ink : muted)
    text(fit(value, split - M - pad - 4), M + pad, y + 7 + index * 5)
  })
  details.forEach(([label, value], index) => {
    font(8.5, 'normal', muted)
    text(label, split + 3, y + 2 + index * 5)
    font(8.5, 'bold')
    text(fit(value, 45), W - M - pad, y + 2 + index * 5, 'right')
  })
  y += infoHeight + 4

  if (data.codAmount !== undefined) {
    const alertInk: Rgb = [124, 45, 18]
    font(11, 'bold', alertInk)
    const lines = doc.splitTextToSize(COD_ALERT, W - M * 2 - 10) as string[]
    const height = 8 + lines.length * 5 + 7
    doc.setFillColor(255, 237, 213)
    doc.setDrawColor(234, 88, 12)
    doc.setLineWidth(0.9)
    doc.roundedRect(M, y - 2, W - M * 2, height, 2, 2, 'FD')
    doc.text(lines, W / 2, y + 4.5, { align: 'center', lineHeightFactor: 1.25 })
    font(13, 'bold', alertInk)
    text(`MONTO A COBRAR: ${money(data.codAmount)}`, W / 2, y + 5.5 + lines.length * 5, 'center')
    y += height + 4
  }

  const cols = { qty: M + 3, name: M + 20, price: W - M - 36, amount: W - M - 3 }
  const header = () => {
    if (minimal) {
      font(8, 'bold', second)
      doc.setDrawColor(...second)
      doc.setLineWidth(0.5)
      doc.line(M, y + 8, W - M, y + 8)
    } else if (cards) {
      doc.setFillColor(...softSecond)
      doc.roundedRect(M, y, W - M * 2, 8, 3, 3, 'F')
      font(8, 'bold', second)
    } else {
      doc.setFillColor(...second)
      doc.rect(M, y, W - M * 2, 8, 'F')
      font(8, 'bold', onSecond)
    }
    text('CANT.', cols.qty, y + 5.3)
    text(data.payroll ? 'CONCEPTO' : 'DESCRIPCIÓN', cols.name, y + 5.3)
    text(data.payroll ? 'TARIFA' : 'PRECIO', cols.price, y + 5.3, 'right')
    text('IMPORTE', cols.amount, y + 5.3, 'right')
    y += 8
  }
  const newPage = () => {
    doc.addPage()
    pageFrame()
    y = Math.max(18, M)
  }
  header()
  data.rows.forEach((row, index) => {
    font(9)
    const lines = (doc.splitTextToSize(clean(row.name), cols.price - cols.name - 28) as string[]).slice(0, 2)
    const height = lines.length * 4 + (row.note ? 4 : 0) + 4
    if (y + height > H - 24 - T) { newPage(); header() }
    if ((modern || executive) && index % 2 === 1) {
      doc.setFillColor(...zebra)
      doc.rect(M, y, W - M * 2, height, 'F')
    }
    font(9)
    text(String(row.qty), cols.qty, y + 5)
    doc.text(lines, cols.name, y + 5, { lineHeightFactor: 1.25 })
    if (row.note) {
      font(7.5, 'normal', muted)
      text(row.note, cols.name, y + 5 + lines.length * 4)
      font(9)
    }
    text(money(row.price), cols.price, y + 5, 'right')
    font(9, 'bold')
    text(money(row.price * row.qty), cols.amount, y + 5, 'right')
    doc.setDrawColor(...line)
    doc.setLineWidth(0.2)
    doc.line(M, y + height, W - M, y + height)
    y += height
  })

  y += 6
  const totalsHeight = data.totals.length * 6 + 22
  if (y + totalsHeight > H - 22 - T) newPage()
  const totalsTop = y
  for (const [label, value] of data.totals) {
    font(9, 'normal', muted)
    text(label, split + 3, y + 4)
    font(9)
    text(money(value), W - M - 3, y + 4, 'right')
    y += 6
  }
  y += 1
  if (minimal) {
    doc.setDrawColor(...accent)
    doc.setLineWidth(0.6)
    doc.line(split, y, W - M, y)
    font(12, 'bold', accent)
  } else if (executive) {
    doc.setFillColor(...second)
    doc.rect(split, y, W - M - split, 11, 'F')
    doc.setFillColor(...accent)
    doc.rect(split, y, 1.5, 11, 'F')
    font(12, 'bold', onSecond)
  } else {
    doc.setFillColor(...accent)
    doc.roundedRect(split, y, W - M - split, 11, cards ? 5 : 1.5, cards ? 5 : 1.5, 'F')
    font(12, 'bold', onAccent)
  }
  text('TOTAL', split + 3, y + 7.2)
  text(money(data.total), W - M - 3, y + 7.2, 'right')
  y += 16
  if (data.secondary) {
    font(8.5, 'normal', muted)
    text(data.secondary[0], split + 3, y)
    text(data.secondary[1], W - M - 3, y, 'right')
    y += 6
  }
  let ny = totalsTop + 4
  for (const note of data.notes) {
    font(8.5, 'normal', muted)
    const lines = doc.splitTextToSize(clean(note), split - M - 6) as string[]
    doc.text(lines, M, ny)
    ny += lines.length * 4 + 2
  }
  y = Math.max(y, ny) + 4
  for (const note of data.footerNotes) {
    font(8.5, 'normal', ink)
    const lines = doc.splitTextToSize(clean(note), W - M * 2) as string[]
    if (y + lines.length * 4 > H - 20 - T) newPage()
    doc.text(lines, M, y)
    y += lines.length * 4 + 2
  }

  const pages = doc.getNumberOfPages()
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page)
    doc.setDrawColor(...line)
    doc.setLineWidth(0.3)
    doc.line(M, H - 16 - T, W - M, H - 16 - T)
    font(8, 'normal', muted)
    text(fit(design.footer || '', W - M * 2 - 30), M, H - 11 - T)
    text(`${page} / ${pages}`, W - M, H - 11 - T, 'right')
  }
  return doc
}

function secondaryFor(total: number, settings: AppSettings): [string, string] | undefined {
  if (!dualCurrencyOn(settings)) return undefined
  return [`Total ${settings.secondaryCurrency}`, formatMoney(toSecondary(total, settings.exchangeRate), currencyLocale(settings.secondaryCurrency), settings.secondaryCurrency)]
}

export function saleDocument(sale: Sale, settings: AppSettings): PremiumDocument {
  const totals: [string, number][] = [['Subtotal', sale.subtotal]]
  if (sale.discountAmount > 0) totals.push([sale.couponCode ? `Cupón ${sale.couponCode}` : 'Descuento', -sale.discountAmount])
  if ((sale.pointsDiscount ?? 0) > 0) totals.push([`Puntos (${sale.pointsRedeemed})`, -(sale.pointsDiscount ?? 0)])
  if ((sale.taxAmount ?? 0) > 0) totals.push([`Impuesto ${sale.taxRate ?? 0}%${sale.taxMode === 'included' ? ' incl.' : ''}`, sale.taxAmount ?? 0])
  if (sale.deliveryMode === 'delivery') totals.push(['Flete', sale.deliveryFee ?? 0])
  if ((sale.storeCreditUsed ?? 0) > 0) totals.push(['Saldo a favor', -(sale.storeCreditUsed ?? 0)])
  const footerNotes: string[] = []
  if (sale.deliveryMode === 'delivery' && sale.freight) footerNotes.push(`Envío: ${freightSummary(sale.freight, systemWeightUnit(settings))}`)
  if (sale.cod?.status === 'collected') footerNotes.push(`Pago contra entrega: ${codLabel(sale.cod)}`)
  if (sale.creditPlan) {
    const plan = sale.creditPlan
    const cash = (n: number) => formatMoney(n, settings.locale, settings.currency)
    if (plan.downPayment) footerNotes.push(downPaymentLabel(sale, cash))
    footerNotes.push(`Crédito: ${creditTermsLabel(plan)} · Total a pagar ${cash(plan.total)}`)
    const first = plan.schedule[0]
    const last = plan.schedule[plan.schedule.length - 1]
    if (first) footerNotes.push(`Próximo pago: ${first.number}.ª cuota ${ticketDay(first.dueAt)} · ${cash(first.amount)}`)
    footerNotes.push(`Quedan ${plan.installments} de ${plan.installments} cuotas (Finaliza: ${last ? ticketDay(last.dueAt) : ''})`)
  }
  if (settings.modules.loyalty && sale.customerId && sale.pointsBalance != null) {
    const validity = sale.pointsBalance > 0 ? pointsValidity(sale.pointsValidDays, sale.pointsExpireAt, settings.locale) : ''
    footerNotes.push(`Puntos: saldo ${sale.pointsBalance}${sale.pointsEarned ? ` · ganados ${sale.pointsEarned}` : ''}${validity ? ` · ${validity}` : ''}`)
  }
  if (settings.modules.returns) {
    for (const item of sale.items.filter((line) => line.warrantyDays)) {
      footerNotes.push(`Garantía de ${item.name}: hasta ${formatDate(sale.createdAt + (item.warrantyDays ?? 0) * 86_400_000, settings.locale)}`)
    }
  }
  return {
    type: 'sale',
    kind: 'Venta',
    code: saleFolio(sale.id, settings),
    date: sale.createdAt,
    partyLabel: 'Cliente',
    party: [sale.customerName || 'Consumidor final', sale.customerTaxId ? `RUC / NIT / RFC: ${sale.customerTaxId}` : '', sale.customerPhone ? `Tel. ${sale.customerPhone}` : ''].filter(Boolean),
    seller: sale.cashierName,
    details: [
      ['Pago', PAYMENT_LABELS[sale.paymentMethod]],
      ['Entrega', sale.partialDelivery ? 'Por partes' : sale.deliveryMode === 'delivery' ? 'A domicilio' : 'En tienda'],
    ],
    rows: sale.items.map((item) => ({ qty: item.qty, name: item.name, note: item.unitLabel, price: item.unitPrice })),
    totals,
    total: sale.total,
    secondary: saleSecondary(sale, settings),
    notes: sale.deliveryMode === 'delivery' && sale.deliveryAt ? [`Entrega programada: ${formatDateTime(sale.deliveryAt, settings.locale)}`] : [],
    footerNotes,
    codAmount: sale.cod?.status === 'pending' ? sale.total : undefined,
  }
}

export function quoteTaxRows(quote: Quote): [string, number][] {
  const round = (value: number) => Math.round(value * 100) / 100
  const tax = quote.taxAmount ?? 0
  const included = quote.taxMode === 'included'
  const net = round(quote.subtotal - (quote.discountAmount ?? 0))
  const base = included ? round(net - tax) : net
  const rate = quote.taxRate ?? (base > 0 ? Math.round((tax / base) * 1000) / 10 : 0)
  const rows: [string, number][] = [[included && tax > 0 ? 'Base gravable' : 'Subtotal', included ? base : quote.subtotal]]
  if (!included && quote.discountAmount > 0) rows.push(['Descuento', -quote.discountAmount])
  rows.push([`Impuesto ${rate}%${included ? ' incl.' : ''}`, tax])
  return rows
}

function quoteFooter(settings: AppSettings): string[] {
  const note = visibleQuoteNote(settings)
  return note ? note.split('\n').map((line) => line.trim()).filter(Boolean) : []
}

export function quoteDocument(quote: Quote, settings: AppSettings): PremiumDocument {
  const freight = quote.deliveryMode === 'delivery' ? quote.deliveryFee ?? 0 : 0
  const hideTax = quote.showTaxInPdf === false || (settings.taxEnabled === false && !(quote.taxAmount > 0))
  const goods = Math.round((quote.total - freight) * 100) / 100
  const factor = hideTax && quote.subtotal > 0 ? goods / quote.subtotal : 1
  const totals: [string, number][] = hideTax ? [['Subtotal', goods]] : quoteTaxRows(quote)
  if (quote.deliveryMode === 'delivery') totals.push(['Flete', freight])
  const details: [string, string][] = [['Estado', quote.status === 'open' ? 'Vigente' : 'Convertida en venta']]
  if (quote.deliveryMode) details.push(['Entrega', quoteDeliveryLabel(quote)])
  return {
    type: 'quote',
    kind: 'Cotización',
    code: quoteCode(quote),
    date: quote.createdAt,
    partyLabel: 'Cliente',
    party: [quote.customerName, quote.customerTaxId ? `RUC / NIT / RFC: ${quote.customerTaxId}` : '', quote.customerPhone ? `Tel. ${quote.customerPhone}` : '', quote.customerAddress ?? ''].filter(Boolean),
    seller: quote.sellerName,
    details,
    rows: quote.items.map((item) => ({
      qty: item.qty,
      name: item.name,
      note: [item.unitLabel, item.priceMode === 'wholesale' ? 'Precio de mayoreo' : ''].filter(Boolean).join(' · ') || undefined,
      price: factor === 1 ? item.unitPrice : Math.round(item.unitPrice * factor * 100) / 100,
    })),
    totals,
    total: quote.total,
    secondary: secondaryFor(quote.total, settings),
    notes: quote.note ? [`Nota: ${quote.note}`] : [],
    footerNotes: quoteFooter(settings),
    codAmount: quote.cod ? quote.total : undefined,
  }
}

export function purchaseDocument(purchase: Purchase, settings: AppSettings, supplier?: Supplier): PremiumDocument {
  const freight = purchase.freight ?? 0
  const totals: [string, number][] = [['Subtotal', purchase.subtotal ?? purchase.total - freight]]
  if (freight) totals.push(['Flete', freight])
  const details: [string, string][] = [['Pago', purchase.paymentStatus === 'paid' ? 'Pagado' : 'Crédito']]
  if (purchase.paymentMethod) details.push(['Método', (purchase.payments?.length ?? 0) > 1 ? 'Pago mixto' : purchaseMethodLabel(purchase)])
  if (purchase.requesterName) details.push([purchase.requesterType === 'customer' ? 'Encargo de' : 'Solicitó', purchase.requesterName])
  return {
    type: 'purchase',
    kind: 'Compra',
    code: `CP-${String(purchase.id ?? 0).padStart(6, '0')}`,
    date: purchase.createdAt,
    partyLabel: 'Proveedor',
    party: [purchase.supplierName, supplier?.address ?? '', supplier?.phone ? `Tel. ${supplier.phone}` : '', supplier?.email ?? ''].filter(Boolean),
    seller: purchase.createdBy,
    details,
    rows: purchase.items.map((item) => ({ qty: item.qty, name: item.name, price: item.unitCost })),
    totals,
    total: purchase.total,
    secondary: secondaryFor(purchase.total, settings),
    notes: [...(purchase.balance > 0 ? [`Saldo pendiente: ${formatMoney(purchase.balance, settings.locale, settings.currency)}`] : []), ...(purchase.cod?.status === 'collected' ? [`Pago contra entrega del cliente: ${codLabel(purchase.cod)}`] : [])],
    codAmount: purchase.cod?.status === 'pending' ? purchaseCodAmount(purchase) : undefined,
    footerNotes: purchasePaymentLines(purchase, (value) => formatMoney(value, settings.locale, settings.currency)),
  }
}

export function payrollDocument(payment: PayrollPayment, settings: AppSettings): PremiumDocument {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const partner = payment.kind === 'partner'
  const rows: PremiumDocument['rows'] = [{ qty: 1, name: partner ? (payment.reinvested ? 'Utilidad reinvertida en capital' : 'Retiro de utilidades') : 'Salario base', note: payment.frequency ? PAY_FREQUENCY_LABELS[payment.frequency] : undefined, price: payment.base }]
  if (payment.salesBonus) rows.push({ qty: 1, name: 'Bono por ventas', note: `Ventas del periodo ${money(payment.salesTotal ?? 0)}`, price: payment.salesBonus })
  if (payment.overtimeBonus) rows.push({ qty: payment.overtimeHours || 1, name: 'Horas extra', note: 'Horas', price: payment.overtimeBonus / (payment.overtimeHours || 1) })
  if (payment.extraBonus) rows.push({ qty: 1, name: 'Bono adicional', price: payment.extraBonus })
  const totals: [string, number][] = [[partner ? 'Utilidad' : 'Percepciones', payment.base + totalBonus(payment)]]
  if (payment.deductions) totals.push(['Deducciones', -payment.deductions])
  const details: [string, string][] = [['Registró', payment.paidBy], ['Fecha de pago', shortDate(payment.payDate, settings.locale)]]
  if (partner) details.push(['Destino', payment.reinvested ? 'Reinversión' : 'Retiro'])
  if (!payment.reinvested) details.push(['Método', EXPENSE_METHOD_LABELS[payment.method]])
  return {
    type: 'sale',
    payroll: true,
    kind: partner ? 'Nómina de socio' : 'Nómina',
    code: payrollCode(payment.id),
    date: payment.createdAt,
    partyLabel: partner ? 'Socio' : 'Empleado',
    party: [payment.name, ...(payment.position ? [payment.position] : []), `Periodo: ${rangeLabel(payment.periodFrom, payment.periodTo, settings.locale)}`],
    details,
    rows,
    totals,
    total: payment.total,
    secondary: secondaryFor(payment.total, settings),
    notes: payment.note ? [`Nota: ${payment.note}`] : [],
    footerNotes: [
      ...(partner ? [`Participación: de ${payment.shareBefore ?? 0}% a ${payment.shareAfter ?? 0}%`] : []),
      '',
      `Recibí conforme: ______________________________   ${payment.name}`,
    ],
  }
}

export function sampleDocument(settings: AppSettings, taxRate: number, taxMode: AppSettings['taxMode'], pointsDays: number, kind: PdfKind = 'sale'): PremiumDocument {
  const rows = [
    { qty: 10, name: 'Cemento gris 50 kg', note: 'Saco', price: 220 },
    { qty: 1, name: 'Martillo de uña 16 oz', note: 'Unidad', price: 180 },
    { qty: 5, name: 'Cable THW calibre 12', note: 'Metro', price: 16 },
  ]
  const subtotal = rows.reduce((sum, row) => sum + row.qty * row.price, 0)
  const tax = taxMode === 'included' ? subtotal - subtotal / (1 + taxRate / 100) : subtotal * taxRate / 100
  const total = taxMode === 'included' ? subtotal : subtotal + tax
  const validity = pointsValidity(pointsDays)
  if (kind === 'purchase') {
    const costRows = rows.map((row) => ({ ...row, price: Math.round(row.price * 0.7) }))
    const cost = costRows.reduce((sum, row) => sum + row.qty * row.price, 0)
    return {
      type: 'purchase',
      kind: 'Compra',
      code: 'CP-000042',
      date: Date.now(),
      partyLabel: 'Proveedor',
      party: ['Distribuidora Ferretera del Norte', 'Tel. 55 2200 1180'],
      seller: 'Administrador',
      details: [['Pago', 'Pagado'], ['Solicitó', 'Almacén']],
      rows: costRows,
      totals: [['Subtotal', cost], ['Flete', 150]],
      total: cost + 150,
      secondary: secondaryFor(cost + 150, settings),
      notes: [],
      footerNotes: [],
    }
  }
  if (kind === 'quote') {
    return {
      type: 'quote',
      kind: 'Cotización',
      code: 'CTZ-000057',
      date: Date.now(),
      partyLabel: 'Cliente',
      party: ['Constructora del Valle', 'RUC / NIT / RFC: CVA010101AB1'],
      seller: 'Administrador',
      details: [['Estado', 'Vigente'], ['Entrega', 'Recogida en tienda']],
      rows,
      totals: [[taxMode === 'included' && tax > 0 ? 'Base gravable' : 'Subtotal', taxMode === 'included' ? subtotal - tax : subtotal], ...(settings.taxEnabled !== false ? [[`Impuesto ${taxRate}%${taxMode === 'included' ? ' incl.' : ''}`, tax] as [string, number]] : [])],
      total,
      secondary: secondaryFor(total, settings),
      notes: ['Nota: entrega en obra.'],
      footerNotes: quoteFooter(settings),
    }
  }
  return {
    type: 'sale',
    kind: 'Venta',
    code: formatFolio(folioSettings(settings).segments.at(-1)?.start ?? 128, folioSettings(settings)),
    date: Date.now(),
    partyLabel: 'Cliente',
    party: ['Constructora del Valle', 'RUC / NIT / RFC: CVA010101AB1'],
    seller: 'Administrador',
    details: [['Pago', 'Efectivo'], ['Entrega', 'En tienda']],
    rows,
    totals: [['Subtotal', subtotal], ...(tax > 0 ? [[`Impuesto ${taxRate}%`, tax] as [string, number]] : [])],
    total,
    secondary: secondaryFor(total, settings),
    notes: [],
    footerNotes: settings.modules.loyalty ? [`Puntos: saldo 12 · ganados 1${validity ? ` · ${validity}` : ''}`] : [],
  }
}

export function sampleFor(settings: AppSettings, kind: PdfKind): PremiumDocument {
  return sampleDocument(settings, settings.taxEnabled ? settings.taxRate : 0, settings.taxMode, settings.loyaltyExpireDays, kind)
}

export async function downloadPremiumPdf(data: PremiumDocument, settings: AppSettings): Promise<void> {
  const doc = await buildPremiumPdf(data, settings)
  doc.save(`${data.code}.pdf`)
}

export async function sharePremiumPdf(data: PremiumDocument, settings: AppSettings): Promise<string> {
  const doc = await buildPremiumPdf(data, settings)
  const filename = `${data.code}.pdf`
  const file = new File([doc.output('blob')], filename, { type: 'application/pdf' })
  const title = `${data.kind} ${data.code} · ${settings.storeName}`
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title, text: `${title}. Total ${formatMoney(data.total, settings.locale, settings.currency)}` })
      return 'PDF enviado.'
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return ''
    }
  }
  doc.save(filename)
  return 'Este navegador no permite compartir archivos. Se descargó el PDF para que lo adjuntes.'
}
