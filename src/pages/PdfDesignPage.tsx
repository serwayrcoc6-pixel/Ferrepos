import { useLiveQuery } from 'dexie-react-hooks'
import { Save } from 'lucide-react'
import { useState } from 'react'
import { PdfDesigner } from '../components/PdfDesigner'
import { PdfPreview } from '../components/PdfPreview'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { saveStoreSettings } from '../db/operations'
import { PDF_KINDS, sampleFor } from '../lib/premiumPdf'
import type { AppSettings, PdfKind } from '../types'

export function PdfDesignPage() {
  const canEdit = useSession().can('adminEdit')
  const settings = useLiveQuery(() => getSettings())
  const [draft, setDraft] = useState<Partial<AppSettings>>({})
  const [kind, setKind] = useState<PdfKind>('sale')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  if (!settings) return <p className="text-sm text-slate-400">Cargando el diseñador de PDF…</p>
  const live: AppSettings = { ...settings, ...draft }
  const dirty = Object.keys(draft).length > 0

  async function save() {
    setError('')
    try {
      const current = await getSettings()
      await saveStoreSettings({ ...current, ...draft })
      setDraft({})
      setNotice('Diseño de PDF guardado. Se usará en los próximos documentos.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el diseño.')
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
          <h2 className="mt-1 text-3xl font-semibold">Diseño de PDF</h2>
          <p className="mt-1 text-sm text-slate-400">Personaliza los documentos de venta, cotización y compra mientras ves el resultado en vivo.</p>
        </div>
        {canEdit ? <button type="button" disabled={!dirty} onClick={() => void save()} className="flex items-center gap-2 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
          <Save className="h-4 w-4" /> Guardar diseño
        </button> : <p className="text-sm text-slate-400">Solo lectura: tu usuario no puede modificar el diseño.</p>}
      </div>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {dirty ? <p className="text-sm text-orange-300">Hay cambios sin guardar.</p> : null}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
        <section className="glass rounded-3xl p-5 lg:max-h-[calc(100dvh-15rem)] lg:min-h-[32rem] lg:overflow-y-auto">
          <PdfDesigner
            settings={live}
            kind={kind}
            onKind={setKind}
            onError={setError}
            onChange={(partial) => { setDraft((current) => ({ ...current, ...partial })); setNotice(''); setError('') }}
          />
        </section>
        <section className="glass rounded-3xl p-4 lg:max-h-[calc(100dvh-15rem)] lg:min-h-[32rem] lg:overflow-y-auto">
          <h3 className="mb-3 text-lg font-semibold">Vista previa en vivo · {PDF_KINDS.find((item) => item.id === kind)?.label}</h3>
          <div className="rounded-2xl bg-slate-200/90 p-3 sm:p-5">
            <PdfPreview data={sampleFor(live, kind)} settings={live} />
          </div>
        </section>
      </div>
    </div>
  )
}
