import { useLiveQuery } from 'dexie-react-hooks'
import { Archive } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { assertPermission } from '../lib/access'
import { commandForKey, macroSettings } from '../lib/macros'
import { openCashDrawer } from '../lib/printer'

export function CashDrawerButton({ className, slot }: { className: string; slot?: string }) {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const allowed = session.can('cashDrawer')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const running = useRef(false)
  const [target, setTarget] = useState<HTMLElement | null>(null)

  useEffect(() => {
    if (!slot) return
    const media = window.matchMedia('(min-width: 1280px)')
    const sync = () => setTarget(media.matches ? document.getElementById(slot) : null)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [slot])

  async function open() {
    if (running.current) return
    running.current = true
    setBusy(true)
    try {
      assertPermission('cashDrawer')
      setNotice({ ok: true, text: await openCashDrawer(await getSettings()) })
    } catch (err) {
      setNotice({ ok: false, text: err instanceof Error ? err.message : 'No se pudo abrir el cajón.' })
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.key !== 'F10' || event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return
    if (event.target instanceof HTMLElement && event.target.dataset.shortcutCapture !== undefined) return
    if (settings?.modules.macros !== false && commandForKey(macroSettings(settings), 'F10')) return
    event.preventDefault()
    if (!event.repeat) void open()
  })

  useEffect(() => {
    if (!allowed) return
    const listener = (event: KeyboardEvent) => onKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [allowed])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), notice.ok ? 3000 : 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  if (!allowed) return null
  const button = (
    <button type="button" disabled={busy} onClick={() => void open()} title="Abrir el cajón de dinero sin registrar una venta" className={`${className} whitespace-nowrap disabled:opacity-60`}>
      <Archive className="h-4 w-4 text-cyan-300" />
      Abrir Cajón (F10)
    </button>
  )
  return (
    <>
      {target ? createPortal(button, target) : button}
      {notice ? createPortal(
        <p role={notice.ok ? 'status' : 'alert'} className={`panel-solid fixed bottom-4 left-1/2 z-[60] w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2 rounded-2xl px-4 py-3 text-sm shadow-xl ring-1 ring-white/10 ${notice.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{notice.text}</p>,
        document.body,
      ) : null}
    </>
  )
}
