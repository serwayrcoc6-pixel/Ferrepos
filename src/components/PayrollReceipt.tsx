import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { formatDateTime } from '../lib/dates'
import { folioLine } from '../lib/folio'
import { formatMoney } from '../lib/money'
import { paymentLines, payrollCode, rangeLabel, shortDate } from '../lib/payroll'
import { payrollDocument } from '../lib/premiumPdf'
import { EXPENSE_METHOD_LABELS, PAY_FREQUENCY_LABELS, type AppSettings, type PayrollPayment, type TicketWidth } from '../types'
import { PdfActions } from './PdfActions'
import { PrintTicketButton } from './PrintTicketButton'
import { TicketHeader } from './TicketPaper'

export function PayrollReceipt({ payment, settings, onClose }: { payment: PayrollPayment; settings: AppSettings; onClose: () => void }) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const code = payrollCode(payment.id)
  const partner = payment.kind === 'partner'
  return createPortal(
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6" onClick={(event) => event.stopPropagation()}>
      <div role="dialog" aria-label="Comprobante de nómina" className="panel-solid flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Comprobante de nómina</p>
            <p className="text-xs text-slate-400">{code}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button key={option} type="button" onClick={() => setWidth(option)} className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>{option} mm</button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar comprobante"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-slate-200/90 p-4">
          <article id="ticket-print" aria-label="Ticket de nómina" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
            <TicketHeader settings={settings} title={partner ? 'Nómina de socio' : 'Comprobante de nómina'} />
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className="text-[11px]">{folioLine(code, settings)}</p>
            <p className="text-[11px]">{formatDateTime(payment.createdAt, settings.locale)}</p>
            <p className="text-[11px] font-semibold">{partner ? 'Socio' : 'Empleado'}: {payment.name}</p>
            {payment.position ? <p className="text-[11px]">Puesto: {payment.position}</p> : null}
            <p className="text-[11px]">Periodo: {rangeLabel(payment.periodFrom, payment.periodTo, settings.locale)}</p>
            {payment.frequency ? <p className="text-[11px]">Pago {PAY_FREQUENCY_LABELS[payment.frequency].toLowerCase()} · {shortDate(payment.payDate, settings.locale)}</p> : null}
            <div className="my-2 border-t border-dashed border-black/40" />
            {paymentLines(payment).map(([label, value]) => <Row key={label} label={label} value={money(value)} />)}
            <div className="my-2 border-t border-dashed border-black/40" />
            <Row label="Total" value={money(payment.total)} strong />
            {dualCurrencyOn(settings) ? <Row label={`Total ${settings.secondaryCurrency}`} value={secondaryMoney(payment.total, settings)} /> : null}
            {payment.reinvested ? <p className="text-[11px]">Destino: reinvertido en capital</p> : <p className="text-[11px]">Método: {EXPENSE_METHOD_LABELS[payment.method]}</p>}
            {partner ? <p className="text-[11px]">Participación: {payment.shareBefore ?? 0}% a {payment.shareAfter ?? 0}%</p> : null}
            {payment.note ? <p className="mt-1 text-[11px]">Nota: {payment.note}</p> : null}
            <p className="mt-1 text-[11px]">Registró: {payment.paidBy}</p>
            <div className="mt-8 border-t border-black/60 pt-1 text-center text-[10px]">Firma de recibido</div>
          </article>
        </div>
        <div className="grid gap-2 border-t border-white/10 p-3">
          <div className="flex flex-wrap gap-2"><PrintTicketButton settings={settings} width={width} label="Imprimir ticket" /></div>
          <PdfActions build={() => payrollDocument(payment, settings)} settings={settings} />
        </div>
      </div>
    </div>,
    document.body,
  )
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? 'text-sm font-bold' : 'text-[11px]'}`}>
      <span>{label}</span>
      <span className="shrink-0">{value}</span>
    </div>
  )
}
