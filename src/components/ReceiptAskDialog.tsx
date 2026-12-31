import { useEffect, useRef, useState, type ReactNode } from 'react'
import { downloadPremiumPdf, sharePremiumPdf, type PremiumDocument } from '../lib/premiumPdf'
import { mailTicketUrl, whatsappTicketUrl } from '../lib/receiptDocs'
import { pulseCashDrawer } from '../lib/printRules'
import { PrintTicketButton } from './PrintTicketButton'
import type { AppSettings, TicketWidth } from '../types'

export function ReceiptAskDialog({
  settings,
  title,
  renderTicket,
  ticketText,
  document,
  phone,
  email,
  drawer = false,
  onClose,
  onWidthChange,
}: {
  settings: AppSettings
  title: string
  renderTicket: (width: TicketWidth) => ReactNode
  ticketText: string
  document: PremiumDocument
  phone?: string
  email?: string
  drawer?: boolean
  onClose: () => void
  onWidthChange?: (width: TicketWidth) => void
}) {
  const [width, setWidth] = useState<TicketWidth>(settings.ticketWidth)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [shareTicket, setShareTicket] = useState(false)
  const pulsed = useRef(false)

  useEffect(() => {
    if (!drawer || pulsed.current) return
    pulsed.current = true
    void pulseCashDrawer(settings).then((message) => { if (message) setNotice(message) })
  }, [drawer, settings])

  function changeWidth(next: TicketWidth) {
    setWidth(next)
    onWidthChange?.(next)
  }

  async function run(action: () => Promise<string | void>) {
    setBusy(true)
    setNotice('')
    try {
      setNotice((await action()) || '')
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'No se pudo completar la acción.')
    } finally {
      setBusy(false)
    }
  }

  async function sendTicket() {
    if (navigator.share) {
      try {
        await navigator.share({ title, text: ticketText })
        setNotice('Ticket compartido.')
        return
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return
      }
    }
    setShareTicket(true)
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-end bg-black/70 p-0 sm:place-items-center sm:p-4">
      <div role="dialog" aria-label="Comprobante del movimiento" className="panel-solid flex max-h-[100svh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-3xl">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 px-4 py-3">
          <div>
            <h3 className="text-base font-semibold">Comprobante guardado</h3>
            <p className="text-xs text-slate-400">{title}</p>
          </div>
          <div className="flex rounded-full bg-white/5 p-1 text-xs">
            {([80, 58] as TicketWidth[]).map((option) => (
              <button key={option} type="button" onClick={() => changeWidth(option)} className={`rounded-full px-3 py-1 ${width === option ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'}`}>{option} mm</button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-slate-200/90 p-3">
          {renderTicket(width)}
        </div>
        <div className="grid gap-2 p-3">
          <div className="flex flex-wrap"><PrintTicketButton settings={settings} width={width} label="🖨️ Imprimir Ticket" className="w-full" icon={false} /></div>
          <button type="button" disabled={busy} onClick={() => void run(() => downloadPremiumPdf(document, settings))} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium disabled:opacity-50">📄 Descargar PDF</button>
          <button type="button" disabled={busy} onClick={() => void run(async () => {
            const message = await sharePremiumPdf(document, settings)
            if (email && message.includes('descargó')) {
              window.location.href = mailTicketUrl(`${ticketText}\n\nAdjunta el PDF descargado.`, title, email)
              return 'PDF descargado. Se abrió el correo para enviarlo.'
            }
            return message || 'PDF enviado.'
          })} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium disabled:opacity-50">✉️ Enviar PDF</button>
          <button type="button" onClick={() => void sendTicket()} className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium">📲 Enviar Ticket</button>
          {shareTicket ? (
            <div className="grid grid-cols-2 gap-2">
              <a href={whatsappTicketUrl(ticketText, phone)} target="_blank" rel="noreferrer" className="rounded-2xl bg-white/10 px-3 py-2 text-center text-sm">WhatsApp</a>
              <a href={mailTicketUrl(ticketText, title, email)} className="rounded-2xl bg-white/10 px-3 py-2 text-center text-sm">Correo</a>
            </div>
          ) : null}
          <button type="button" onClick={onClose} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">✓ Solo guardar / Cerrar</button>
          {notice ? <p role="status" className="text-xs text-cyan-200">{notice}</p> : null}
        </div>
      </div>
    </div>
  )
}
