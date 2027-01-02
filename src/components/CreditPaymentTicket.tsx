import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { formatDate, formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db/database'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import { creditPaymentDocument, linesTicketText } from '../lib/receiptDocs'
import { ReceiptAskDialog } from './ReceiptAskDialog'
import { CreditAskTicket } from './ReceiptTickets'
import { PrintTicketButton } from './PrintTicketButton'
import { TicketHeader } from './TicketPaper'
import { CreditTicketInstallments, usePendingCreditInstallments } from './CreditTicketInstallments'
import { PAYMENT_LABELS, type AppSettings, type CreditPayment, type TicketWidth } from '../types'

export function CreditPaymentTicket({ payment, settings, onClose, onWidthChange, justPaid = false }: {
  payment: CreditPayment
  settings: AppSettings
  onClose: () => void
  onWidthChange: (width: TicketWidth) => void
  justPaid?: boolean
}) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const ticketId = `AB-${String(payment.id ?? 0).padStart(5, '0')}`
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const cash = (payment.paymentMethod ?? 'cash') === 'cash'
  const mode = printMode(settings, 'creditPayment')
  const customer = useLiveQuery(() => (payment.customerId ? db.customers.get(payment.customerId) : undefined), [payment.customerId])
  const pendingInstallments = usePendingCreditInstallments(payment) ?? []
  const [choice] = useState<'ask' | 'print' | 'skip'>(() => !justPaid || mode === 'auto' ? 'print' : mode === 'off' ? 'skip' : 'ask')
  const printNow = justPaid && mode === 'auto'
  const closeRef = useRef(onClose)
  closeRef.current = onClose

  useEffect(() => {
    if (choice !== 'skip') return
    let active = true
    void (async () => {
      if (cash) await pulseCashDrawer(settings)
      if (active) closeRef.current()
    })()
    return () => { active = false }
  }, [choice, cash, settings])

  function changeWidth(next: TicketWidth) {
    setWidth(next)
    onWidthChange(next)
  }

  if (choice === 'ask') {
    const lines = [
      ticketId,
      `Cliente: ${payment.customerName}`,
      `Abono: ${money(payment.amount)}`,
      `Método: ${PAYMENT_LABELS[payment.paymentMethod ?? 'cash']}`,
      payment.balanceAfter != null ? `Saldo pendiente: ${money(payment.balanceAfter)}` : '',
      ...pendingInstallments.map((item) => `${item.number}.ª cuota ${formatDate(item.dueAt, settings.locale)} · ${money(Math.max(0, item.amount - item.paid))}`),
    ].filter(Boolean)
    return (
      <ReceiptAskDialog
        settings={settings}
        title="Comprobante de abono"
        renderTicket={(next) => <CreditAskTicket payment={payment} settings={settings} width={next} />}
        ticketText={linesTicketText('Comprobante de abono', lines, settings)}
        document={creditPaymentDocument(payment, settings)}
        phone={customer?.phone}
        email={customer?.email}
        drawer={cash}
        onClose={onClose}
        onWidthChange={changeWidth}
      />
    )
  }
  if (choice === 'skip') return null

  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6">
      <div className="glass flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Comprobante de abono</p>
            <p className="text-xs text-slate-400">{ticketId}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button key={option} type="button" onClick={() => changeWidth(option)} className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>
                  {option} mm
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar comprobante">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="overflow-auto bg-slate-200/90 p-4">
          <article id="ticket-print" aria-label="Comprobante de abono" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
            <TicketHeader settings={settings} title="Comprobante de abono" />
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className="text-[11px]">{ticketId}</p>
            <p className="text-[11px]">{formatDateTime(payment.createdAt, settings.locale)}</p>
            <p className="mt-1 text-[12px] font-semibold">Cliente: {payment.customerName}</p>
            {payment.cashierName ? <p className="text-[11px]">Cobró: {payment.cashierName}</p> : null}
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className={`font-bold ${width === 58 ? 'text-sm' : 'text-base'}`}>Abono: {money(payment.amount)}</p>
            {dualCurrencyOn(settings) ? <p className="text-[11px]">{secondaryMoney(payment.amount, settings)}</p> : null}
            <p className="text-[12px]">Método: {PAYMENT_LABELS[payment.paymentMethod ?? 'cash']}</p>
            {payment.balanceBefore != null ? <p className="text-[11px]">Saldo anterior: {money(payment.balanceBefore)}</p> : null}
            {payment.balanceAfter != null ? <p className="text-[12px] font-semibold">Saldo pendiente: {money(payment.balanceAfter)}</p> : null}
            <CreditTicketInstallments payment={payment} settings={settings} />
            {payment.note ? <p className="mt-1 text-[11px]">Nota: {payment.note}</p> : null}
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className="text-center text-[11px]">Gracias por su pago</p>
          </article>
        </div>
        <div className="flex flex-wrap gap-2 p-3">
          <PrintTicketButton settings={settings} width={width} label="Imprimir ticket" autoPrint={printNow} drawer={justPaid && cash && Boolean(settings.cashDrawerAuto)} />
          <button type="button" onClick={onClose} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">Listo</button>
        </div>
      </div>
    </div>
  )
}
