import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { BackupPanel } from '../components/BackupPanel'
import { SalesArchivePanel } from '../components/SalesArchivePanel'
import { SystemResetPanel } from '../components/SystemResetPanel'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'
import { saveStoreSettings } from '../db/operations'
import type { AppSettings } from '../types'

export function BackupsPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const [error, setError] = useState('')
  if (!settings) return <p className="text-sm text-slate-400">Cargando respaldos…</p>

  function change(partial: Partial<AppSettings>) {
    setError('')
    void getSettings()
      .then((current) => saveStoreSettings({ ...current, ...partial }))
      .catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo guardar el ajuste.'))
  }

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Respaldo y Sincronización</h2>
        <p className="mt-1 text-sm text-slate-400">Protege la información de tu ferretería con respaldo silencioso, sincronización programada y puntos de restauración.</p>
      </div>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {session.admin ? (
        <section className="glass rounded-3xl p-5">
          <BackupPanel settings={settings} onChange={change} />
        </section>
      ) : null}
      {session.admin ? <SalesArchivePanel /> : null}
      <SystemResetPanel settings={settings} />
    </div>
  )
}
