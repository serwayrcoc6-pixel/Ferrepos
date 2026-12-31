import { useEffect, useRef, useState } from 'react'
import { useSession } from '../context/SessionContext'
import { idleLockMinutes } from '../lib/auth'
import { PinPad } from './PinPad'
import { UserAvatar } from './ProfilePanel'

const ACTIVITY = ['pointerdown', 'pointermove', 'keydown', 'touchstart', 'wheel', 'scroll'] as const

export function IdleLock() {
  const session = useSession()
  const minutes = idleLockMinutes(session.user?.idleLockMinutes)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const lastActive = useRef(0)
  const lock = session.lock

  useEffect(() => {
    lastActive.current = Date.now()
  }, [session.user?.id, minutes, session.locked])

  useEffect(() => {
    if (!session.user || session.locked || minutes === 0) return
    const bump = () => {
      lastActive.current = Date.now()
    }
    for (const event of ACTIVITY) window.addEventListener(event, bump, { passive: true })
    const timer = window.setInterval(() => {
      if (Date.now() - lastActive.current >= minutes * 60_000) lock()
    }, 1000)
    return () => {
      for (const event of ACTIVITY) window.removeEventListener(event, bump)
      window.clearInterval(timer)
    }
  }, [lock, minutes, session.locked, session.user])

  if (!session.user || !session.locked) return null

  async function unlock() {
    setBusy(true)
    setError('')
    try {
      await session.unlock(pin)
      setPin('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PIN incorrecto.')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#07090d]/92 px-4 backdrop-blur-md">
      <div className="glass w-full max-w-sm rounded-3xl p-6">
        <div className="mb-4 flex items-center gap-3">
          <UserAvatar user={session.user} className="h-12 w-12" />
          <div>
            <p className="text-xs uppercase tracking-[0.22em] text-cyan-300">Sesión bloqueada</p>
            <h2 className="text-xl font-semibold">{session.user.name}</h2>
            <p className="text-xs text-slate-400">Escribe tu PIN para continuar. El carrito se conserva.</p>
          </div>
        </div>
        <PinPad value={pin} onChange={setPin} onSubmit={() => void unlock()} disabled={busy} submitLabel={busy ? 'Revisando…' : 'Desbloquear'} expectedLength={session.user.pinLength} />
        {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
      </div>
    </div>
  )
}
