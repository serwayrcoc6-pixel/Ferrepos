import { saleFolio } from '../lib/folio'
import { opensDrawer } from '../lib/printer'
import { X } from 'lucide-react'
import { useState } from 'react'
import { PrintTicketButton } from './PrintTicketButton'
import { saleDocument } from '../lib/premiumPdf'
import type { AppSettings, Sale, TicketWidth } from '../types'
import { PdfActions } from './PdfActions'
import { TicketPaper } from './TicketPaper'

interface TicketModalProps {
  sale: Sale
  settings: AppSettings
  onClose: () => void
  onWidthChange: (width: TicketWidth) => void
  justSold?: boolean
  autoPrint?: boolean
}

export function TicketModal({ sale, settings, onClose, onWidthChange, justSold = false, autoPrint = false }: TicketModalProps) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const ticketId = saleFolio(sale.id, settings)

  function changeWidth(next: TicketWidth) {
    setWidth(next)
    onWidthChange(next)
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-6">
      <div className="glass flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
          <div>
            <p className="text-sm font-semibold">Ticket de venta</p>
            <p className="text-xs text-slate-400">{ticketId}</p>
          </div>
          <div className="flex items-center gap-2">
            <div className="flex rounded-full bg-white/5 p-1 text-xs">
              {([80, 58] as TicketWidth[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => changeWidth(option)}
                  className={`rounded-full px-3 py-1 ${
                    width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  {option} mm
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-full p-2 text-slate-300 hover:bg-white/10"
              aria-label="Cerrar ticket"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="overflow-auto bg-slate-200/90 p-4">
          <TicketPaper id="ticket-print" sale={sale} settings={settings} width={width} />
        </div>

        <div className="border-t border-white/10 px-3 pt-3">
          <PdfActions build={() => saleDocument(sale, settings)} settings={settings} />
        </div>
        <div className="flex flex-wrap gap-2 p-3">
          <PrintTicketButton settings={settings} width={width} label="Imprimir ticket" autoPrint={autoPrint} drawer={justSold && opensDrawer(sale, settings)} />
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium"
          >
            Listo
          </button>
        </div>
      </div>
    </div>
  )
}
