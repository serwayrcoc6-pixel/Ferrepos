import { dualCurrencyOn, secondaryMoney } from './currency'
import { formatDateTime } from './dates'
import { formatMoney } from './money'
import type { AppSettings, Quote } from '../types'

export function quoteCode(quote: Pick<Quote, 'id'>): string {
  return `CTZ-${String(quote.id ?? 0).padStart(6, '0')}`
}

export function quoteDeliveryLabel(quote: Pick<Quote, 'deliveryMode'>): string {
  if (quote.deliveryMode === 'delivery') return 'Envío a domicilio'
  if (quote.deliveryMode === 'pickup') return 'Recogida en tienda'
  return ''
}

export const DEFAULT_QUOTE_NOTE = 'Precios válidos por 15 días. Sujeto a disponibilidad de stock al confirmar pedido'

export function quoteNoteText(settings: Pick<AppSettings, 'quoteNote'>): string {
  return settings.quoteNote ?? DEFAULT_QUOTE_NOTE
}

export function visibleQuoteNote(settings: Pick<AppSettings, 'quoteNote' | 'showQuoteNote'>): string {
  return settings.showQuoteNote === false ? '' : quoteNoteText(settings).trim()
}

export function quoteShareText(quote: Quote, settings: AppSettings): string {
  const lines = quote.items.map(
    (item) => `${item.qty} ${item.unitLabel ?? 'x'} ${item.name} · ${formatMoney(item.unitPrice * item.qty, settings.locale, settings.currency)}`,
  )
  return [
    `${settings.storeName} · Cotización ${quoteCode(quote)}`,
    settings.ticket?.showPhone !== false && settings.storePhone?.trim() ? `Tel. ${settings.storePhone}` : '',
    formatDateTime(quote.createdAt, settings.locale),
    `Cliente: ${quote.customerName}`,
    ...lines,
    quote.deliveryMode ? `Entrega: ${quoteDeliveryLabel(quote)}` : '',
    quote.deliveryMode === 'delivery' ? `Flete: ${formatMoney(quote.deliveryFee ?? 0, settings.locale, settings.currency)}` : '',
    settings.ticket?.showTax !== false && quote.showTaxInPdf !== false && quote.taxAmount > 0 ? `Impuesto: ${formatMoney(quote.taxAmount, settings.locale, settings.currency)}` : '',
    `Total: ${formatMoney(quote.total, settings.locale, settings.currency)}`,
    dualCurrencyOn(settings) ? `Total ${settings.secondaryCurrency}: ${secondaryMoney(quote.total, settings)}` : '',
    quote.cod ? `*PAGO CONTRA ENTREGA — PENDIENTE DE COBRO AL ENTREGAR: ${formatMoney(quote.total, settings.locale, settings.currency)}*` : '',
    quote.note ? `Nota: ${quote.note}` : '',
    visibleQuoteNote(settings),
  ]
    .filter(Boolean)
    .join('\n')
}

export function quoteShareUrl(quote: Quote): string {
  return `${window.location.origin}/cotizacion/${quote.id ?? ''}`
}

export function whatsappQuoteUrl(quote: Quote, settings: AppSettings, phone?: string): string {
  const text = encodeURIComponent(`${quoteShareText(quote, settings)}\n${quoteShareUrl(quote)}`)
  const digits = phone?.replace(/\D/g, '')
  return digits ? `https://wa.me/${digits}?text=${text}` : `https://wa.me/?text=${text}`
}
