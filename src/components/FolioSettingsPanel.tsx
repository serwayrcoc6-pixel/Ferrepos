import { useLiveQuery } from 'dexie-react-hooks'
import { Hash } from 'lucide-react'
import { useState } from 'react'
import { db, getSettings } from '../db/database'
import { lastSaleId, saveFolioSettings } from '../db/operations'
import { folioLine, folioNumber, folioSettings, formatFolio, nextFolio, withFolioStart } from '../lib/folio'
import type { FolioSettings } from '../types'

const LABELS = ['Folio', 'Ticket', 'Orden', 'Recibo', '']

export interface FolioPreview {
  folio: FolioSettings
  id: number
}

export function FolioSettingsPanel({ onPreview }: { onPreview: (preview: FolioPreview | null) => void }) {
  const data = useLiveQuery(async () => {
    const [settings, lastId, ids] = await Promise.all([getSettings(), lastSaleId(), db.sales.orderBy('id').primaryKeys()])
    return { folio: folioSettings(settings), lastId, ids: ids as number[] }
  })
  const [draft, setDraft] = useState<{ label: string; prefix: string; start: string } | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [busy, setBusy] = useState(false)

  if (!data) return null
  const { folio, lastId, ids } = data
  const saved = { label: folio.label, prefix: folio.prefix, start: String(nextFolio(lastId, folio)).padStart(folio.digits, '0') }
  const form = draft ?? saved

  function build(next: typeof saved): FolioSettings | null {
    try {
      return withFolioStart({ ...folio, label: next.label.trim(), prefix: next.prefix.trim() }, lastId, next.start)
    } catch {
      return null
    }
  }

  function change(patch: Partial<typeof saved>) {
    const next = { ...form, ...patch }
    setDraft(next)
    setMessage(null)
    const built = build(next)
    onPreview(built ? { folio: built, id: lastId + 1 } : null)
  }

  const built = build(form)
  const start = Number(form.start)
  const overlaps = built !== null && form.start !== saved.start && ids.some((id) => folioNumber(id, folio) >= start)

  async function save() {
    setBusy(true)
    setMessage(null)
    try {
      await saveFolioSettings(form)
      setDraft(null)
      onPreview(null)
      setMessage({ ok: true, text: 'Numeración guardada.' })
    } catch (err) {
      setMessage({ ok: false, text: err instanceof Error ? err.message : 'No se pudo guardar la numeración.' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="grid gap-3 rounded-2xl bg-white/5 p-4" aria-label="Folios y numeración">
      <div>
        <h4 className="flex items-center gap-2 font-semibold"><Hash className="h-4 w-4 text-cyan-300" />Folios y numeración</h4>
        <p className="mt-1 text-xs text-slate-400">Solo visible para el Administrador. Se aplica a tickets, documentos y listados.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="text-xs text-slate-400">Palabra
          <input value={form.label} maxLength={20} onChange={(event) => change({ label: event.target.value })} className="field mt-1" placeholder="Vacía" />
        </label>
        <label className="text-xs text-slate-400">Prefijo
          <input value={form.prefix} maxLength={10} onChange={(event) => change({ prefix: event.target.value })} className="field mt-1" placeholder="FP-" />
        </label>
        <label className="text-xs text-slate-400">Número inicial
          <input value={form.start} maxLength={10} inputMode="numeric" onChange={(event) => change({ start: event.target.value.replace(/\D/g, '') })} className="field mt-1" placeholder="0001" />
        </label>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Palabras sugeridas">
        {LABELS.map((label) => (
          <button key={label || 'empty'} type="button" aria-pressed={form.label === label} onClick={() => change({ label })} className={`rounded-full px-3 py-1 text-xs ${form.label === label ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{label || 'Sin palabra'}</button>
        ))}
      </div>
      <p className="text-sm">Próxima venta: <span className="font-semibold text-cyan-200">{built ? folioLine(formatFolio(nextFolio(lastId, built), built), { folio: built }) : '—'}</span></p>
      <p className="text-xs text-slate-400">El número inicial se usa desde la próxima venta. Los ceros a la izquierda definen la cantidad de dígitos, por ejemplo 0001 o 0100.</p>
      {overlaps ? <p className="rounded-xl status-low px-3 py-2 text-xs">Ya hay ventas con números iguales o mayores. Cambia el prefijo para distinguir las nuevas.</p> : null}
      {message ? <p role={message.ok ? 'status' : 'alert'} className={`text-sm ${message.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{message.text}</p> : null}
      <button type="button" disabled={!draft || busy || !built} onClick={() => void save()} className="justify-self-start rounded-2xl bg-cyan-400 px-4 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-50">{busy ? 'Guardando…' : 'Guardar numeración'}</button>
    </section>
  )
}
