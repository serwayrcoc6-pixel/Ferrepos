import { useState } from 'react'
import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { folioLine } from '../lib/folio'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { PAYMENT_LABELS, type AppSettings, type CashShift, type CreditPayment, type Sale, type TicketWidth } from '../types'
import { TicketHeader, TicketPaper } from './TicketPaper'
import { CreditTicketInstallments } from './CreditTicketInstallments'

export function SaleAskTicket({ sale, settings, width }: { sale: Sale; settings: AppSettings; width: TicketWidth }) {
  return <TicketPaper id="ticket-print" sale={sale} settings={settings} width={width} />
}

export function CreditAskTicket({ payment, settings, width }: { payment: CreditPayment; settings: AppSettings; width: TicketWidth }) {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const ticketId = `AB-${String(payment.id ?? 0).padStart(5, '0')}`
  return (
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
  )
}

export function LinesAskTicket({ title, lines, settings, width }: { title: string; lines: string[]; settings: AppSettings; width: TicketWidth }) {
  const [printedAt] = useState(() => Date.now())
  return (
    <article id="ticket-print" aria-label={title} data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
      <TicketHeader settings={settings} title={title} />
      <div className="my-2 border-t border-dashed border-black/40" />
      {lines.map((line, index) => <p key={`${index}-${line}`} className="text-[12px]">{line}</p>)}
      <p className="mt-2 text-[11px]">{formatDateTime(printedAt, settings.locale)}</p>
      <p className="mt-3 text-center text-[10px]">Comprobante guardado</p>
    </article>
  )
}

function ShiftRow({ label, value }: { label: string; value: string }) {
  return <div className="flex justify-between text-[12px]"><span>{label}</span><span>{value}</span></div>
}

export function ShiftAskTicket({ shift, settings, width }: { shift: CashShift; settings: AppSettings; width: TicketWidth }) {
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const ticketId = `CT-${String(shift.id ?? 0).padStart(6, '0')}`
  return (
    <article id="ticket-print" aria-label="Ticket de cierre" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
      <TicketHeader settings={settings} title="Cierre de caja" />
      <div className="my-2 border-t border-dashed border-black/40" />
      <p className="text-[11px]">{folioLine(ticketId, settings)}</p>
      <p className="text-[11px]">Abrió: {shift.openedBy || shift.cashier}</p>
      <p className="text-[11px]">Cerró: {shift.closedBy || shift.cashier}</p>
      <p className="text-[11px]">Apertura: {formatDateTime(shift.openedAt, settings.locale)}</p>
      {shift.closedAt ? <p className="text-[11px]">Cierre: {formatDateTime(shift.closedAt, settings.locale)}</p> : null}
      <div className="my-2 border-t border-dashed border-black/40" />
      <ShiftRow label="Fondo inicial" value={money(shift.openingAmount)} />
      <ShiftRow label="Ventas en efectivo" value={money(shift.cashSales ?? 0)} />
      <ShiftRow label="Transferencia" value={money(shift.transferSales ?? 0)} />
      <ShiftRow label="Tarjeta" value={money(shift.cardSales ?? 0)} />
      <ShiftRow label="Abonos de clientes" value={money(shift.customerPayments ?? 0)} />
      <ShiftRow label="Deudas generadas" value={money(shift.creditSales ?? 0)} />
      {settings.modules.loyalty !== false || shift.pointsDiscount ? <ShiftRow label="Puntos utilizados" value={money(shift.pointsDiscount ?? 0)} /> : null}
      <ShiftRow label="Entradas manuales" value={money(shift.cashInTotal ?? 0)} />
      <ShiftRow label="Salidas / gastos" value={money(shift.expensesTotal ?? 0)} />
      <ShiftRow label="Devoluciones efectivo" value={money(shift.returnsTotal ?? 0)} />
      <ShiftRow label="Tickets emitidos" value={String(shift.salesCount ?? 0)} />
      <ShiftRow label="Efectivo esperado" value={money(shift.expectedCash ?? 0)} />
      <ShiftRow label="Efectivo contado" value={money(shift.countedCash ?? 0)} />
      <ShiftRow label="Diferencia" value={money(shift.difference ?? 0)} />
      {dualCurrencyOn(settings) ? <ShiftRow label={`Esperado ${settings.secondaryCurrency}`} value={secondaryMoney(shift.expectedCash ?? 0, settings)} /> : null}
      {shift.closeMode === 'withdraw_all' ? <ShiftRow label="Retiro" value="Todo el efectivo" /> : null}
      {shift.closeMode === 'leave_float' ? <ShiftRow label="Queda para el siguiente" value={money(shift.leftForNext ?? 0)} /> : null}
      {shift.withdrawnAmount != null ? <ShiftRow label="Efectivo retirado" value={money(shift.withdrawnAmount)} /> : null}
      {shift.note ? <p className="mt-2 text-[11px]">Nota: {shift.note}</p> : null}
      {settings.ticketFooter ? <p className="mt-3 text-center text-[10px]">{settings.ticketFooter}</p> : null}
    </article>
  )
}
