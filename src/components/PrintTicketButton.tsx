import { Printer } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { browserPrint, DRAWER_SETUP, drawerReady, printTicket } from '../lib/printer'
import type { AppSettings, TicketWidth } from '../types'

export function PrintTicketButton({ settings, width, label, className = 'flex-1', drawer = false, autoPrint = false, icon = true }: { settings: AppSettings; width: TicketWidth; label: string; className?: string; drawer?: boolean; autoPrint?: boolean; icon?: boolean }) {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(() => (drawer && !drawerReady(settings) ? DRAWER_SETUP : ''))
  const [failed, setFailed] = useState(() => drawer && !drawerReady(settings))
  const pulse = useRef(drawer && drawerReady(settings))
  const started = useRef(false)
  const shouldAuto = autoPrint || pulse.current

  async function handlePrint() {
    setBusy(true)
    setMessage('')
    setFailed(false)
    try {
      setMessage(await printTicket(settings, width, undefined, undefined, pulse.current))
      pulse.current = false
    } catch (err) {
      setFailed(true)
      setMessage(err instanceof Error ? err.message : 'No se pudo imprimir el ticket.')
    } finally {
      setBusy(false)
    }
  }

  const runAutoPrint = useEffectEvent(() => {
    if (started.current || !shouldAuto) return
    started.current = true
    void handlePrint()
  })
  useEffect(() => {
    const timer = window.setTimeout(() => runAutoPrint(), 300)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <>
      <button type="button" disabled={busy} onClick={() => void handlePrint()} className={`neon-cyan flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60 ${className}`}>
        {icon ? <Printer className="h-4 w-4" /> : null}
        {busy ? 'Imprimiendo…' : label}
      </button>
      {message ? (
        <p role={failed ? 'alert' : 'status'} className={`order-last basis-full text-xs sm:col-span-2 ${failed ? 'text-orange-300' : 'text-cyan-200'}`}>
          {message}
          {failed && message !== DRAWER_SETUP ? <button type="button" className="ml-2 underline" onClick={() => void browserPrint()}>Imprimir con el navegador</button> : null}
        </p>
      ) : null}
    </>
  )
}
