import { formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { X } from 'lucide-react'
import { useState } from 'react'
import { PrintTicketButton } from './PrintTicketButton'
import { TicketHeader } from './TicketPaper'
import type { AppSettings, TicketWidth } from '../types'

export function OperationReceipt({ title, lines, settings, autoPrint, drawer, onClose, onWidthChange }: {
  title: string
  lines: string[]
  settings: AppSettings
  autoPrint?: boolean
  drawer?: boolean
  onClose: () => void
  onWidthChange: (width: TicketWidth) => void
}) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  return (
    <div className="fixed inset-0 z-[60] grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6">
      <div className="glass flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <p className="text-sm font-semibold">{title}</p>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button key={option} type="button" onClick={() => { setWidth(option); onWidthChange(option) }} className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>{option} mm</button>
              ))}
            </div>
            <button type="button" onClick={onClose} className="rounded-full p-2 text-slate-300 hover:bg-white/10" aria-label="Cerrar comprobante"><X className="h-4 w-4" /></button>
          </div>
        </div>
        <div className="overflow-auto bg-slate-200/90 p-4">
          <article id="ticket-print" aria-label={title} data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
            <TicketHeader settings={settings} title={title} />
            <div className="my-2 border-t border-dashed border-black/40" />
            {lines.map((line) => <p key={line} className="text-[12px]">{line}</p>)}
            <p className="mt-2 text-[11px]">{formatDateTime(Date.now(), settings.locale)}</p>
            <p className="mt-3 text-center text-[10px]">Comprobante guardado</p>
          </article>
        </div>
        <div className="flex flex-wrap gap-2 p-3">
          <PrintTicketButton settings={settings} width={width} label="Imprimir ticket" autoPrint={autoPrint} drawer={drawer} />
          <button type="button" onClick={onClose} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">Listo</button>
        </div>
      </div>
    </div>
  )
}

export function cashMoveLines(kind: 'in' | 'out', amount: number, concept: string, settings: AppSettings): string[] {
  return [
    kind === 'in' ? 'Entrada de efectivo' : 'Salida / gasto de caja',
    `Concepto: ${concept}`,
    `Monto: ${formatMoney(amount, settings.locale, settings.currency)}`,
  ]
}
