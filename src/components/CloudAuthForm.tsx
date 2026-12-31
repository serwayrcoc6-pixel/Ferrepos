import { Cloud, LogOut } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { useCloudSession } from '../hooks/useCloudSession'
import { signInCloud, signOutCloud } from '../lib/cloudAuth'
import { isSupabaseConfigured } from '../lib/supabase'

export function CloudAuthForm({ onConnected }: { onConnected?: (email: string) => void }) {
  const { email, ready, connected } = useCloudSession()
  const configured = isSupabaseConfigured()
  const [correo, setCorreo] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function connect(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const next = await signInCloud(correo, password)
      setPassword('')
      setNotice(`Nube conectada como ${next}.`)
      onConnected?.(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar a la nube.')
    } finally {
      setBusy(false)
    }
  }

  async function disconnect() {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await signOutCloud()
      setNotice('Nube desconectada.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo desconectar la nube.')
    } finally {
      setBusy(false)
    }
  }

  if (!ready) return <p className="text-sm text-slate-400">Revisando sesión de la nube…</p>

  if (connected) {
    return (
      <div className="grid gap-3 rounded-2xl border border-white/10 p-4">
        <p className="flex items-center gap-2 text-sm font-semibold">
          <Cloud className="h-4 w-4 text-cyan-300" />
          Sesión de Supabase activa
        </p>
        <p className="text-sm">
          Correo conectado: <span className="font-medium text-cyan-200">{email}</span>
        </p>
        {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
        {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
        <button type="button" disabled={busy} onClick={() => void disconnect()} className="flex w-fit items-center gap-1.5 rounded-2xl bg-white/10 px-4 py-2.5 text-sm disabled:opacity-50">
          <LogOut className="h-4 w-4" />
          {busy ? 'Desconectando…' : 'Desconectar nube'}
        </button>
      </div>
    )
  }

  return (
    <form onSubmit={(event) => void connect(event)} className="grid gap-3 rounded-2xl border border-white/10 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Cloud className="h-4 w-4 text-cyan-300" />
        Iniciar sesión en Supabase
      </p>
      <p className="text-xs text-slate-400">
        {configured
          ? 'Usa el correo y la contraseña de tu cuenta de Supabase Auth para sincronizar con la nube.'
          : 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para conectar la nube. Mientras tanto, FerrePOS sigue en modo local.'}
      </p>
      <label className="text-xs text-slate-400">
        Correo electrónico
        <input
          value={correo}
          onChange={(event) => setCorreo(event.target.value)}
          className="field mt-1"
          type="email"
          autoComplete="username"
          placeholder="correo@ejemplo.com"
          required
        />
      </label>
      <label className="text-xs text-slate-400">
        Contraseña
        <input
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="field mt-1"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
      {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
      <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">
        {busy ? 'Conectando…' : 'Conectar Nube (Supabase)'}
      </button>
    </form>
  )
}
