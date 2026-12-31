import { useState } from 'react'
import { useAppUpdate } from '../hooks/useAppUpdate'
import { applyAppUpdate } from '../lib/appUpdate'
import { getDesktop } from '../lib/desktop'

export function UpdateBanner() {
  const ready = useAppUpdate()
  const desktop = Boolean(getDesktop())
  const [busy, setBusy] = useState(false)
  if (!ready) return null
  return (
    <div role="status" className="flex items-center justify-center gap-2 border-b border-cyan-400/25 bg-cyan-400/10 px-3 py-1.5 text-xs text-cyan-100 sm:text-sm">
      <span>Nueva versión disponible</span>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setBusy(true)
          void applyAppUpdate().catch(() => setBusy(false))
        }}
        className="rounded-full bg-cyan-400 px-2.5 py-1 text-xs font-semibold text-slate-950 disabled:opacity-60"
      >
        {busy ? 'Descargando…' : desktop ? 'Descargar e instalar actualización' : 'Actualizar ahora'}
      </button>
    </div>
  )
}
