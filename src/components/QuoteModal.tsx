import { folioLine } from '../lib/folio'
import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { Copy, MessageCircle, X } from 'lucide-react'
import { useState } from 'react'
import { PrintTicketButton } from './PrintTicketButton'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { quoteDocument, quoteTaxRows } from '../lib/premiumPdf'
import { quoteCode, quoteDeliveryLabel, quoteShareUrl, visibleQuoteNote, whatsappQuoteUrl } from '../lib/quoteShare'
import type { AppSettings, Quote, TicketWidth } from '../types'
import { PdfActions } from './PdfActions'
import { Switch } from './Switch'
import { CodTicketAlert, TicketHeader } from './TicketPaper'

export function QuoteModal({
  quote,
  settings,
  phone,
  onClose,
  onTogglePdfTax,
}: {
  onTogglePdfTax?: (show: boolean) => void
  quote: Quote
  settings: AppSettings
  phone?: string
  onClose: () => void
}) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const [notice, setNotice] = useState('')
  const quoteId = quoteCode(quote)
  const taxOn = settings.taxEnabled !== false || quote.taxAmount > 0
  const showTax = taxOn && settings.ticket?.showTax !== false && quote.showTaxInPdf !== false
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)

  async function copyLink() {
    const url = quoteShareUrl(quote)
    try {
      await navigator.clipboard.writeText(url)
      setNotice('Enlace copiado. Se abre en este dispositivo.')
    } catch {
      setNotice(url)
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6">
      <div role="dialog" aria-label="Cotización" className="glass flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Cotización</p>
            <p className="text-xs text-slate-400">{quoteId}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => setWidth(option)}
                  className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}
                >
                  {option} mm
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar cotización">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="overflow-auto bg-slate-200/90 p-4">
          <article id="ticket-print" aria-label="Ticket de cotización" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
            <TicketHeader settings={settings} title="COTIZACIÓN" />
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className="text-[11px]">{formatDateTime(quote.createdAt, settings.locale)}</p>
            <p className="text-[11px]">{folioLine(quoteId, settings)}</p>
            {settings.ticket?.showCustomer !== false ? (
              <>
                <p className="text-[11px]">Cliente: {quote.customerName}</p>
                {quote.customerPhone ? <p className="text-[11px]">Tel. {quote.customerPhone}</p> : null}
                {quote.customerAddress ? <p className="text-[11px]">{quote.customerAddress}</p> : null}
              </>
            ) : null}
            {quote.deliveryMode ? <p className="text-[11px]">Entrega: {quoteDeliveryLabel(quote)}</p> : null}
            {settings.ticket?.showSeller !== false && quote.sellerName ? <p className="text-[11px]">Vendedor: {quote.sellerName}</p> : null}
            {quote.cod ? <CodTicketAlert amount={formatMoney(quote.total, settings.locale, settings.currency)} width={width} /> : null}
            <div className="my-2 border-t border-dashed border-black/40" />
            <ul className="space-y-1">
              {quote.items.map((item, index) => (
                <li key={`${item.productId}-${index}`} className="text-[11px]">
                  <div className="flex justify-between gap-2">
                    <span>{item.qty} x {item.name}</span>
                    <span>{formatMoney(item.unitPrice * item.qty, settings.locale, settings.currency)}</span>
                  </div>
                  <p className="text-[10px]">{item.unitLabel ?? 'Unidad'} · {item.priceMode === 'wholesale' ? 'Precio de mayoreo' : item.priceMode === 'pack' ? 'Precio por caja' : 'Precio por unidad'}</p>
                </li>
              ))}
            </ul>
            <div className="my-2 border-t border-dashed border-black/40" />
            <div className="space-y-0.5 text-[11px]">
              {showTax ? quoteTaxRows(quote).map(([label, value]) => (
                <div key={label} className="flex justify-between"><span>{label}</span><span>{money(value)}</span></div>
              )) : (
                <>
                  <div className="flex justify-between"><span>Subtotal</span><span>{money(quote.taxMode !== 'included' ? quote.subtotal + (quote.taxAmount ?? 0) : quote.subtotal)}</span></div>
                  {quote.discountAmount > 0 ? <div className="flex justify-between"><span>Descuento</span><span>-{money(quote.discountAmount)}</span></div> : null}
                </>
              )}
              {quote.deliveryMode === 'delivery' ? (
                <div className="flex justify-between"><span>Flete</span><span>{formatMoney(quote.deliveryFee ?? 0, settings.locale, settings.currency)}</span></div>
              ) : null}
              <div className="flex justify-between text-sm font-bold"><span>Total</span><span>{formatMoney(quote.total, settings.locale, settings.currency)}</span></div>
              {dualCurrencyOn(settings) ? <div className="flex justify-between"><span>Total {settings.secondaryCurrency}</span><span>{secondaryMoney(quote.total, settings)}</span></div> : null}
            </div>
            {quote.note ? <p className="mt-2 text-[11px]">Nota: {quote.note}</p> : null}
            {visibleQuoteNote(settings) ? <p className="mt-3 whitespace-pre-line text-center text-[10px]">{visibleQuoteNote(settings)}</p> : null}
            {settings.ticketFooter ? <p className="mt-1 text-center text-[10px]">{settings.ticketFooter}</p> : null}
          </article>
        </div>
        {notice ? <p role="status" className="px-4 pt-2 text-xs text-cyan-200">{notice}</p> : null}
        <div className="grid gap-2 border-t border-white/10 p-3 sm:grid-cols-2">
          {onTogglePdfTax && taxOn ? <div className="sm:col-span-2"><Switch label="Mostrar impuesto en el PDF" checked={quote.showTaxInPdf !== false} onChange={onTogglePdfTax} /></div> : null}
          <PrintTicketButton settings={settings} width={width} label="Imprimir cotización" className="" />
          <div className="sm:col-span-2"><PdfActions build={() => quoteDocument(quote, settings)} settings={settings} /></div>
          <a
            href={whatsappQuoteUrl(quote, settings, phone)}
            target="_blank"
            rel="noreferrer"
            className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium"
          >
            <MessageCircle className="h-4 w-4" />
            WhatsApp
          </a>
          <button type="button" onClick={() => void copyLink()} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">
            <Copy className="h-4 w-4" />
            Copiar enlace
          </button>
        </div>
      </div>
    </div>
  )
}
