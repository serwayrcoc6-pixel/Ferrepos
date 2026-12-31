import { useLiveQuery } from 'dexie-react-hooks'
import { AlertTriangle, FileSpreadsheet, KeyRound, Lock, MailCheck, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'
import { useSession } from '../context/SessionContext'
import { exportBackupExcel } from '../db/backup'
import { db } from '../db/database'
import { maskEmail, RESET_PHRASE, resetFolio, resetRecipient, resetSystem, startResetVerification, type ResetVerification } from '../db/systemReset'
import { useOnline } from '../hooks/useOnline'
import { RESET_PERMISSION } from '../lib/auth'
import { folioSettings, formatFolio, nextFolio } from '../lib/folio'
import type { AppSettings } from '../types'

export function SystemResetPanel({ settings }: { settings: AppSettings }) {
  const session = useSession()
  const [open, setOpen] = useState(false)
  const allowed = session.can(RESET_PERMISSION)
  const folio = folioSettings({ folio: resetFolio(settings) })
  const first = formatFolio(nextFolio(0, folio), folio)

  return (
    <section className="glass rounded-3xl p-5 ring-1 ring-red-500/30" aria-label="Limpieza Total / Reiniciar Sistema para Producción">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-2xl">
          <h3 className="flex items-center gap-2 text-lg font-semibold"><AlertTriangle className="h-5 w-5 shrink-0 status-text-out" />Limpieza Total / Reiniciar Sistema para Producción</h3>
          <p className="mt-1 text-sm text-slate-400">Borra ventas, compras, caja, turnos, gastos, clientes, productos y demás registros de prueba. Solo se conservan la configuración del negocio y el administrador principal. Las ventas volverán a empezar en {first}.</p>
        </div>
        <button type="button" disabled={!allowed} onClick={() => setOpen(true)} className="inline-flex items-center gap-2 rounded-2xl bg-[#b91c1c] px-4 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40">
          {allowed ? <Trash2 className="h-4 w-4" /> : <Lock className="h-4 w-4" />}Vaciar datos de prueba y reiniciar sistema
        </button>
      </div>
      {allowed ? null : <p className="mt-3 text-xs text-slate-400">Tu usuario no tiene el permiso «Permitir vaciar/reiniciar datos del sistema». Solo el administrador principal puede concederlo en Usuarios.</p>}
      {open ? <ResetWizard firstFolio={first} onClose={() => setOpen(false)} /> : null}
    </section>
  )
}

function ResetWizard({ firstFolio, onClose }: { firstFolio: string; onClose: () => void }) {
  const online = useOnline()
  const info = useLiveQuery(async () => ({
    recipient: await resetRecipient(),
    counts: [
      ['Ventas', await db.sales.count()],
      ['Productos', await db.products.count()],
      ['Clientes', await db.customers.count()],
      ['Compras', await db.purchases.count()],
      ['Turnos de caja', await db.shifts.count()],
      ['Movimientos y gastos', await db.cashMovements.count()],
    ] as [string, number][],
  }))
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [understood, setUnderstood] = useState(false)
  const [backedUp, setBackedUp] = useState(false)
  const [verification, setVerification] = useState<ResetVerification | null>(null)
  const [code, setCode] = useState('')
  const [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await task()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.')
    } finally {
      setBusy(false)
    }
  }

  function sendCode() {
    setStep(2)
    setVerification(null)
    setCode('')
    void run(async () => setVerification(await startResetVerification()))
  }

  function execute() {
    if (!verification) return
    void run(async () => {
      await resetSystem(verification, code, phrase)
      window.location.replace('/')
    })
  }

  const email = verification?.mode === 'email'
  const codeReady = email ? /^\d{6}$/.test(code) : code.trim().length >= 4
  const close = () => { if (!busy) onClose() }

  return createPortal(
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-3">
      <div role="dialog" aria-modal="true" aria-label="Vaciar datos de prueba y reiniciar sistema" className="panel-solid max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-3xl p-5">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-[0.2em] status-text-out">Paso {step} de 3</p>
            <h3 className="mt-1 text-lg font-semibold">{step === 1 ? 'Confirma la advertencia' : step === 2 ? 'Verificación de seguridad' : 'Ejecutar la limpieza'}</h3>
          </div>
          <button type="button" onClick={close} disabled={busy} className="rounded-full bg-white/10 p-2 disabled:opacity-40" aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </div>
        <div className="mb-4 grid grid-cols-3 gap-1.5" aria-hidden="true">
          {[1, 2, 3].map((item) => <span key={item} className={`h-1.5 rounded-full ${item <= step ? 'bg-red-500' : 'bg-white/10'}`} />)}
        </div>

        {step === 1 ? (
          <div className="space-y-4">
            <p className="rounded-2xl bg-red-500/10 p-3 text-sm status-text-out">Esta acción es permanente. Se borrarán todos los registros y la caché local de este dispositivo, incluidos los puntos de restauración guardados aquí. Solo quedarán la configuración del negocio y el administrador principal.</p>
            <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
              {(info?.counts ?? []).map(([label, count]) => (
                <div key={label} className="rounded-xl bg-white/5 px-3 py-2">
                  <dt className="text-xs text-slate-400">{label}</dt>
                  <dd className="font-semibold tabular-nums">{count}</dd>
                </div>
              ))}
            </dl>
            <button type="button" disabled={busy} onClick={() => void run(async () => { await exportBackupExcel(); setBackedUp(true) })} className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-white/10 px-4 py-3 text-sm font-medium disabled:opacity-50">
              <FileSpreadsheet className="h-4 w-4" />{backedUp ? 'Respaldo .xlsx descargado' : 'Descargar respaldo .xlsx'}
            </button>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1" checked={understood} onChange={(event) => setUnderstood(event.target.checked)} />
              Entiendo que todos estos datos se eliminarán de forma permanente.
            </label>
            <p className="text-xs text-slate-400">{online ? (info?.recipient ? `Al continuar enviaremos un código de 6 dígitos a ${maskEmail(info.recipient)}.` : 'Configura el correo del administrador para recibir el código de verificación.') : 'Estás sin internet. En el siguiente paso se pedirá el PIN del administrador principal.'}</p>
            <button type="button" disabled={!understood || busy} onClick={sendCode} className="w-full rounded-2xl bg-[#b91c1c] py-3 text-sm font-semibold text-white disabled:opacity-40">Continuar</button>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="space-y-4">
            {busy ? <p role="status" className="rounded-2xl bg-white/5 p-4 text-sm text-slate-300">Enviando el código de verificación…</p> : null}
            {verification?.mode === 'email' ? (
              <div className="flex gap-3 rounded-2xl bg-cyan-400/10 p-4 text-sm">
                <MailCheck className="h-5 w-5 shrink-0 text-cyan-300" />
                <p>Enviamos un código de 6 dígitos a <strong>{maskEmail(verification.challenge.to)}</strong>. El código vence en 10 minutos.</p>
              </div>
            ) : null}
            {verification?.mode === 'pin' ? (
              <div className="flex gap-3 rounded-2xl bg-orange-500/10 p-4 text-sm">
                <KeyRound className="h-5 w-5 shrink-0 text-orange-300" />
                <p>{verification.reason} Para continuar sin correo, en el siguiente paso ingresa el PIN del administrador principal.</p>
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => { setStep(1); setError('') }} className="rounded-2xl bg-white/10 px-4 py-3 text-sm disabled:opacity-40">Volver</button>
              {!busy && (online || !verification) ? <button type="button" onClick={sendCode} className="rounded-2xl bg-white/10 px-4 py-3 text-sm">{verification ? 'Reenviar código' : 'Intentar de nuevo'}</button> : null}
              <button type="button" disabled={!verification || busy} onClick={() => { setError(''); setStep(3) }} className="flex-1 rounded-2xl bg-[#b91c1c] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">Continuar</button>
            </div>
          </div>
        ) : null}

        {step === 3 && verification ? (
          <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); execute() }}>
            <label className="block text-sm">
              <span className="mb-1 block text-slate-300">{email ? 'Código recibido por correo' : 'PIN del administrador principal'}</span>
              {email ? (
                <input className="field text-center text-xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="000000" autoFocus />
              ) : (
                <input className="field" type="password" inputMode="numeric" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} autoFocus />
              )}
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-slate-300">Escribe exactamente <strong className="select-none font-mono status-text-out">{RESET_PHRASE}</strong></span>
              <input className="field font-mono" value={phrase} onChange={(event) => setPhrase(event.target.value)} autoComplete="off" spellCheck={false} autoCapitalize="characters" onPaste={(event) => event.preventDefault()} />
            </label>
            <p className="text-xs text-slate-400">Al terminar, los folios quedarán listos para empezar en {firstFolio}.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => { setError(''); setStep(2) }} className="rounded-2xl bg-white/10 px-4 py-3 text-sm disabled:opacity-40">Volver</button>
              <button type="submit" disabled={busy || !codeReady || phrase !== RESET_PHRASE} className="flex-1 rounded-2xl bg-[#b91c1c] px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{busy ? 'Reiniciando…' : 'Borrar todo y reiniciar'}</button>
            </div>
          </form>
        ) : null}

        {error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
      </div>
    </div>,
    document.body,
  )
}
