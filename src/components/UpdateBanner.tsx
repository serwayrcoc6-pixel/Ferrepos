import { useState } from 'react'
import { useAppUpdate } from '../hooks/useAppUpdate'
import { applyAppUpdate } from '../lib/appUpdate'

export function UpdateBanner() {
  const update = useAppUpdate()
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  if (!update.ready) return null
  const versionLabel = update.version ? (update.version.startsWith('v') ? update.version : `v${update.version}`) : ''
  return (
    <div role="status" className="border-b border-cyan-400/25 bg-cyan-400/10 px-3 py-2 text-xs text-cyan-100 sm:text-sm">
      <div className="flex flex-wrap items-center justify-center gap-2">
        <span>Nueva versión disponible{versionLabel ? ` (${versionLabel})` : ''}</span>
        <button type="button" onClick={() => setOpen((value) => !value)} className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-semibold text-cyan-50">
          Ver mejoras
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setBusy(true)
            void applyAppUpdate().catch(() => setBusy(false))
          }}
          className="rounded-full bg-cyan-400 px-2.5 py-1 text-xs font-semibold text-slate-950 disabled:opacity-60"
        >
          {busy ? 'Aplicando…' : 'Actualizar ahora'}
        </button>
      </div>
      {open ? (
        <div className="mx-auto mt-2 max-w-2xl rounded-2xl bg-slate-950/40 p-3 text-left text-slate-100">
          <p className="font-semibold">{update.notes?.title || 'Nuevas mejoras y errores corregidos'}</p>
          <ul className="mt-2 grid gap-1 text-slate-300">
            {(update.notes?.items ?? []).map((item) => <li key={item}>• {item}</li>)}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
