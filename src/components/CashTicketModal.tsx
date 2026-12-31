import { folioLine } from '../lib/folio'
import { dualCurrencyOn, secondaryMoney } from '../lib/currency'
import { X } from 'lucide-react'
import { useState } from 'react'
import { PrintTicketButton } from './PrintTicketButton'
import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import type { AppSettings, CashShift, TicketWidth } from '../types'
import { TicketHeader } from './TicketPaper'

interface CashTicketModalProps {
  shift: CashShift
  settings: AppSettings
  onClose: () => void
  onWidthChange: (width: TicketWidth) => void
}

export function CashTicketModal({ shift, settings, onClose, onWidthChange, autoPrint = false }: CashTicketModalProps & { autoPrint?: boolean }) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const ticketId = `CT-${String(shift.id ?? 0).padStart(6, '0')}`

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6">
      <div className="glass flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Ticket de cierre</p>
            <p className="text-xs text-slate-400">{ticketId}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setWidth(option)
                    onWidthChange(option)
                  }}
                  className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}
                >
                  {option} mm
                </button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar ticket">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
        <div className="overflow-auto bg-slate-200/90 p-4">
          <article id="ticket-print" aria-label="Ticket de cierre" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
            <TicketHeader settings={settings} title="Cierre de caja" />
            <div className="my-2 border-t border-dashed border-black/40" />
            <p className="text-[11px]">{folioLine(ticketId, settings)}</p>
            <p className="text-[11px]">Abrió: {shift.openedBy || shift.cashier}</p>
            <p className="text-[11px]">Cerró: {shift.closedBy || shift.cashier}</p>
            <p className="text-[11px]">Apertura: {formatDateTime(shift.openedAt, settings.locale)}</p>
            {shift.closedAt ? <p className="text-[11px]">Cierre: {formatDateTime(shift.closedAt, settings.locale)}</p> : null}
            <div className="my-2 border-t border-dashed border-black/40" />
            <Row label="Fondo inicial" value={formatMoney(shift.openingAmount, settings.locale, settings.currency)} />
            <Row label="Ventas en efectivo" value={formatMoney(shift.cashSales ?? 0, settings.locale, settings.currency)} />
            <Row label="Transferencia" value={formatMoney(shift.transferSales ?? 0, settings.locale, settings.currency)} />
            <Row label="Tarjeta" value={formatMoney(shift.cardSales ?? 0, settings.locale, settings.currency)} />
            <Row label="Abonos de clientes" value={formatMoney(shift.customerPayments ?? 0, settings.locale, settings.currency)} />
            <Row label="Deudas generadas" value={formatMoney(shift.creditSales ?? 0, settings.locale, settings.currency)} />
            {settings.modules.loyalty !== false || shift.pointsDiscount ? <Row label="Puntos utilizados" value={formatMoney(shift.pointsDiscount ?? 0, settings.locale, settings.currency)} /> : null}
            <Row label="Entradas manuales" value={formatMoney(shift.cashInTotal ?? 0, settings.locale, settings.currency)} />
            <Row label="Salidas / gastos" value={formatMoney(shift.expensesTotal ?? 0, settings.locale, settings.currency)} />
            <Row label="Devoluciones efectivo" value={formatMoney(shift.returnsTotal ?? 0, settings.locale, settings.currency)} />
            <Row label="Tickets emitidos" value={String(shift.salesCount ?? 0)} />
            <Row label="Efectivo esperado" value={formatMoney(shift.expectedCash ?? 0, settings.locale, settings.currency)} />
            <Row label="Efectivo contado" value={formatMoney(shift.countedCash ?? 0, settings.locale, settings.currency)} />
            <Row label="Diferencia" value={formatMoney(shift.difference ?? 0, settings.locale, settings.currency)} />
            {dualCurrencyOn(settings) ? <Row label={`Esperado ${settings.secondaryCurrency}`} value={secondaryMoney(shift.expectedCash ?? 0, settings)} /> : null}
            {shift.closeMode === 'withdraw_all' ? <Row label="Retiro" value="Todo el efectivo" /> : null}
            {shift.closeMode === 'leave_float' ? <Row label="Queda para el siguiente" value={formatMoney(shift.leftForNext ?? 0, settings.locale, settings.currency)} /> : null}
            {shift.withdrawnAmount != null ? <Row label="Efectivo retirado" value={formatMoney(shift.withdrawnAmount, settings.locale, settings.currency)} /> : null}
            {shift.note ? <p className="mt-2 text-[11px]">Nota: {shift.note}</p> : null}
            {settings.ticketFooter ? <p className="mt-3 text-center text-[10px]">{settings.ticketFooter}</p> : null}
          </article>
        </div>
        <div className="flex flex-wrap gap-2 border-t border-white/10 p-3">
          <PrintTicketButton settings={settings} width={width} label="Imprimir ticket" autoPrint={autoPrint} />
          <button type="button" onClick={onClose} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">
            Listo
          </button>
        </div>
      </div>
    </div>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-2 text-[11px]">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}
