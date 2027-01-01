import { useLiveQuery } from 'dexie-react-hooks'
import { Cloud, DatabaseBackup, Download, FileSpreadsheet, History, RefreshCw, RotateCcw, Trash2, Upload, Wifi, WifiOff } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { allowUnload, flushBackup } from '../db/autoBackup'
import { backupSummary, deleteLocalBackup, downloadBackupJson, exportBackupExcel, exportBackupJson, importBackupJson, restoreLocalBackup, saveLocalBackup } from '../db/backup'
import { db } from '../db/database'
import { syncNow } from '../db/sync'
import { useOnline } from '../hooks/useOnline'
import { formatDateTime } from '../lib/dates'
import { formatBytes } from '../lib/image'
import { isSupabaseConfigured } from '../lib/supabase'
import { IDLE_OPTIONS, intervalLabel, SYNC_INTERVALS, syncSchedule } from '../lib/syncSchedule'
import type { AppSettings, BackupRecord, BackupUnit, SyncMode, SyncSchedule } from '../types'
import { CloudAuthForm } from './CloudAuthForm'
import { Switch } from './Switch'

export function BackupPanel({ settings, onChange }: { settings: AppSettings; onChange: (partial: Partial<AppSettings>) => void }) {
  const online = useOnline()
  const cloud = isSupabaseConfigured()
  const backups = useLiveQuery(() => db.backups.orderBy('createdAt').reverse().toArray(), [], [])
  const pending = useLiveQuery(() => db.syncQueue.count(), [], 0)
  const lastSync = useLiveQuery(async () => Number((await db.meta.get('last-sync-at'))?.value || 0), [], 0)
  const fileRef = useRef<HTMLInputElement>(null)
  const [label, setLabel] = useState('')
  const [every, setEvery] = useState(String(settings.backupEvery))
  const [busy, setBusy] = useState(false)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState<number | null>(null)
  const points = useMemo(() => (backups ?? []).map((item) => ({ item, summary: backupSummary(item.payload) })), [backups])
  const continuous = (backups ?? []).find((item) => item.continuous)
  const when = (value: number) => formatDateTime(value, settings.locale)
  const schedule = syncSchedule(settings)
  const autoSync = settings.autoSync !== false
  const setSchedule = (patch: Partial<SyncSchedule>) => onChange({ syncSchedule: { ...schedule, ...patch } })
  const scheduleText = schedule.mode === 'interval' ? `${intervalLabel(schedule.everyMinutes)}.`
    : schedule.mode === 'idle' ? `Cuando la caja lleve ${schedule.idleMinutes} minutos inactiva.`
    : `${intervalLabel(schedule.everyMinutes)} o cuando la caja lleve ${schedule.idleMinutes} minutos inactiva.`

  async function run(task: () => Promise<string | void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await task()
      if (result) setNotice(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la operación de respaldo.')
    } finally {
      setBusy(false)
    }
  }

  async function reloadAfterRestore() {
    await flushBackup(true)
    allowUnload()
    window.location.reload()
  }

  function restore(item: BackupRecord) {
    if (!item.id) return
    void run(async () => {
      await restoreLocalBackup(item.id!)
      await reloadAfterRestore()
    })
  }

  function importFile(file?: File) {
    if (!file) return
    if (!window.confirm('Importar un respaldo reemplaza los datos de este dispositivo. ¿Continuar?')) return
    void run(async () => {
      const text = await file.text()
      await saveLocalBackup(false, 'Antes de importar')
      await importBackupJson(text)
      await reloadAfterRestore()
    })
  }

  const action = 'flex items-center gap-1.5 rounded-2xl bg-white/10 px-3 py-2 text-sm disabled:opacity-50'

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <article className="rounded-2xl bg-white/5 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><DatabaseBackup className="h-4 w-4 text-cyan-300" />Respaldo silencioso local</p>
          <p className="mt-2 text-sm">{settings.backupContinuous ? (continuous ? `Último guardado: ${when(continuous.createdAt)}` : 'Esperando el primer guardado') : 'Desactivado'}</p>
          {settings.backupContinuous && continuous ? <p className="mt-1 text-xs text-cyan-200">{continuous.label}</p> : null}
          <p className="mt-1 text-xs text-slate-400">Se guarda en segundo plano en IndexedDB después de cada venta, compra o producto, aun sin internet.</p>
        </article>
        <article className="rounded-2xl bg-white/5 p-4">
          <p className="flex items-center gap-2 text-sm font-semibold"><Cloud className="h-4 w-4 text-cyan-300" />Sincronización con Supabase</p>
          <p className="mt-2 flex items-center gap-1.5 text-sm">
            {online ? <Wifi className="h-4 w-4 text-cyan-300" /> : <WifiOff className="h-4 w-4 text-orange-300" />}
            {!cloud ? 'Nube sin configurar' : !online ? 'Sin internet' : pending ? `${pending} cambios pendientes` : 'Al día'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {!cloud ? 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para enviar los datos a la nube.' : lastSync ? `Última sincronización: ${when(lastSync)}` : 'Todavía no se ha sincronizado.'}
            {cloud && autoSync && lastSync && schedule.mode !== 'idle' ? ` Próxima subida desde ${when(lastSync + schedule.everyMinutes * 60_000)}.` : ''}
          </p>
          <button
            type="button"
            disabled={busy || syncing}
            onClick={() => {
              setSyncing(true)
              setError('')
              setNotice('Sincronizando...')
              void syncNow()
                .then((result) => setNotice(result.message))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo sincronizar.'))
                .finally(() => setSyncing(false))
            }}
            className="mt-2 flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-1.5 text-xs disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> {syncing ? 'Sincronizando...' : 'Sincronizar ahora'}
          </button>
          {syncing ? <p role="status" className="mt-2 text-xs text-cyan-200">Sincronizando...</p> : null}
          {!syncing && notice ? <p role="status" className="mt-2 text-xs text-cyan-200">{notice}</p> : null}
          {error ? <p role="alert" className="mt-2 text-xs text-orange-300">{error}</p> : null}
        </article>
      </div>

      <CloudAuthForm />

      <div className="grid gap-2">
        <Switch label="Respaldo silencioso en IndexedDB" help="Guarda una copia local en segundo plano al registrar ventas, compras o productos, sin detener el cobro." checked={settings.backupContinuous} onChange={(backupContinuous) => onChange({ backupContinuous })} />
        <Switch label="Sincronizar automáticamente con Supabase" help="Sube los cambios pendientes según el horario elegido y espera si la caja está en uso." checked={autoSync} onChange={(value) => onChange({ autoSync: value })} />
        {autoSync ? (
          <div className="grid gap-3 rounded-2xl border border-white/10 p-3" role="group" aria-label="Horario de subida a Supabase">
            <div className="grid gap-2 sm:grid-cols-3">
              {([
                ['interval', 'Por intervalo', 'Cada cierto número de horas'],
                ['idle', 'Caja inactiva', 'Cuando nadie usa el sistema'],
                ['both', 'Ambos', 'Lo que ocurra primero'],
              ] as [SyncMode, string, string][]).map(([mode, title, hint]) => (
                <button key={mode} type="button" aria-pressed={schedule.mode === mode} onClick={() => setSchedule({ mode })} className={`rounded-xl px-3 py-2.5 text-left ${schedule.mode === mode ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                  <span className="block text-sm font-medium">{title}</span>
                  <span className="block text-xs text-slate-400">{hint}</span>
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {schedule.mode !== 'idle' ? (
                <label className="text-xs text-slate-400">Intervalo de subida
                  <select value={schedule.everyMinutes} onChange={(event) => setSchedule({ everyMinutes: Number(event.target.value) })} className="field mt-1">
                    {SYNC_INTERVALS.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                  </select>
                </label>
              ) : null}
              <label className="text-xs text-slate-400">Tiempo de inactividad de la caja
                <select value={schedule.idleMinutes} onChange={(event) => setSchedule({ idleMinutes: Number(event.target.value) })} className="field mt-1">
                  {IDLE_OPTIONS.map((value) => <option key={value} value={value}>{value} minutos</option>)}
                </select>
              </label>
            </div>
            <p className="text-xs text-cyan-200">{scheduleText} Si hay una venta en curso, la subida espera a que termine.</p>
          </div>
        ) : null}
        <Switch label="Alerta de respaldo al cerrar" help="Si intentas cerrar la pestaña o la aplicación con cambios recientes, se guarda un respaldo y se pide confirmación." checked={settings.backupOnExit} onChange={(backupOnExit) => onChange({ backupOnExit })} />
      </div>

      <div>
        <p className="text-sm font-medium">Respaldo programado</p>
        <p className="mb-2 text-xs text-slate-400">Crea un punto de restauración cada cierto tiempo. Ejemplo: cada 24 horas.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <input aria-label="Frecuencia del respaldo programado" value={every} inputMode="numeric" className="field" onChange={(event) => {
            const value = event.target.value.replace(/\D/g, '')
            setEvery(value)
            if (Number(value) >= 1) onChange({ backupEvery: Number(value) })
          }} />
          <select aria-label="Unidad del respaldo programado" value={settings.backupUnit} onChange={(event) => onChange({ backupUnit: event.target.value as BackupUnit })} className="field">
            <option value="hours">Horas</option>
            <option value="days">Días</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy} className={action} onClick={() => void run(() => exportBackupJson())}><Download className="h-4 w-4" />Exportar JSON</button>
        <button type="button" disabled={busy} className={action} onClick={() => void run(() => exportBackupExcel())}><FileSpreadsheet className="h-4 w-4" />Exportar Excel</button>
        <button type="button" disabled={busy} className={action} onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" />Importar respaldo</button>
        <input ref={fileRef} type="file" accept="application/json,.json" className="hidden" onChange={(event) => { importFile(event.target.files?.[0]); event.target.value = '' }} />
      </div>

      <section aria-label="Historial de puntos de restauración">
        <h3 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4 text-cyan-300" />Puntos de restauración</h3>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={label} onChange={(event) => setLabel(event.target.value)} className="field" placeholder="Nombre del punto, por ejemplo Antes del inventario" aria-label="Nombre del punto de restauración" />
          <button type="button" disabled={busy} onClick={() => void run(async () => { await saveLocalBackup(false, label); setLabel(''); return 'Punto de restauración creado.' })} className="shrink-0 rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">Crear punto</button>
        </div>
        {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
        {notice ? <p role="status" className="mt-3 text-sm text-cyan-200">{notice}</p> : null}
        {points.length === 0 ? <p className="mt-3 rounded-2xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">Todavía no hay puntos de restauración.</p> : null}
        <ul className="mt-3 space-y-2">
          {points.map(({ item, summary }) => (
            <li key={item.id} className="rounded-2xl bg-white/5 p-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{item.label}</p>
                  <p className="text-xs text-slate-400">{when(item.createdAt)} · {summary.products} productos · {summary.sales} ventas · {summary.customers} clientes · {formatBytes(summary.bytes)}</p>
                </div>
                <div className="flex items-center gap-1.5">
                  <button type="button" disabled={busy} onClick={() => setConfirming(item.id ?? null)} className="flex items-center gap-1.5 rounded-xl bg-cyan-400/15 px-3 py-2 text-xs font-medium text-cyan-200">
                    <RotateCcw className="h-3.5 w-3.5" /> Restaurar
                  </button>
                  <button type="button" aria-label={`Descargar ${item.label}`} onClick={() => downloadBackupJson(item.payload, `ferrepos-${item.createdAt}.json`)} className="rounded-xl bg-white/10 p-2"><Download className="h-3.5 w-3.5" /></button>
                  {!item.continuous ? <button type="button" aria-label={`Borrar ${item.label}`} onClick={() => void run(async () => { await deleteLocalBackup(item.id!); return 'Punto de restauración borrado.' })} className="rounded-xl bg-white/10 p-2 text-orange-300"><Trash2 className="h-3.5 w-3.5" /></button> : null}
                </div>
              </div>
              {confirming === item.id ? (
                <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-orange-500/10 p-2 text-xs">
                  <span className="flex-1">Se reemplazarán los datos actuales. Antes se guardará un punto de seguridad.</span>
                  <button type="button" disabled={busy} onClick={() => restore(item)} className="rounded-lg bg-orange-500 px-3 py-1.5 font-semibold text-white">{busy ? 'Restaurando…' : 'Confirmar restauración'}</button>
                  <button type="button" onClick={() => setConfirming(null)} className="rounded-lg bg-white/10 px-3 py-1.5">Cancelar</button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  )
}
