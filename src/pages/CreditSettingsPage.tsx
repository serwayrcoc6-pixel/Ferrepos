import { useState } from 'react'
import { CreditSettings } from '../components/CreditSettings'
import { CreditPayDialog } from '../components/RecordDialogs'
import { useSession } from '../context/SessionContext'

export function CreditSettingsPage() {
  const session = useSession()
  const [paying, setPaying] = useState(false)
  const [notice, setNotice] = useState('')
  const canEdit = session.can('adminEdit')
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
          <h2 className="mt-1 text-3xl font-semibold">Crédito / Fiado</h2>
          <p className="mt-1 text-sm text-slate-400">Decide cuánto se puede fiar, en qué plazos, con qué interés y quién puede hacerlo.</p>
        </div>
        {session.can('adminPay') ? <button type="button" onClick={() => setPaying(true)} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950">Registrar abono</button> : null}
      </div>
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      {canEdit ? null : <p className="rounded-2xl bg-white/5 px-4 py-3 text-sm text-slate-400">Solo lectura: tu usuario no puede modificar la configuración de crédito.</p>}
      <fieldset disabled={!canEdit} className="min-w-0">
        <CreditSettings />
      </fieldset>
      {paying ? <CreditPayDialog onClose={() => setPaying(false)} onDone={setNotice} /> : null}
    </div>
  )
}
