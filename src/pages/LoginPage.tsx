import { useLiveQuery } from 'dexie-react-hooks'
import { useState, type FormEvent } from 'react'
import { StoreLogo } from '../components/StoreLogo'
import { UpdateBanner } from '../components/UpdateBanner'
import { useSession } from '../context/SessionContext'
import { getSettings } from '../db/database'

export function LoginPage() {
  const { login } = useSession()
  const settings = useLiveQuery(() => getSettings())
  const [username, setUsername] = useState('')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await login(username, pin)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo entrar.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col">
      <UpdateBanner />
      <div className="grid flex-1 place-items-center px-4">
        <form onSubmit={(event) => void handleSubmit(event)} className="glass w-full max-w-md rounded-3xl p-6">
          <div className="mb-3">
            <StoreLogo logo={settings?.logo} name={settings?.storeName ?? 'FerrePOS'} className="h-12 w-12" />
          </div>
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">{settings?.storeName ?? 'FerrePOS'}</p>
          <h1 className="mt-2 text-3xl font-semibold">Entrar al sistema</h1>
          <p className="mt-2 text-sm text-slate-400">Usa tu usuario y PIN. El acceso funciona sin internet.</p>
          <div className="mt-5 grid gap-3">
            <input value={username} onChange={(event) => setUsername(event.target.value)} className="field" placeholder="Usuario" autoComplete="username" />
            <input value={pin} onChange={(event) => setPin(event.target.value)} className="field" placeholder="PIN" type="password" autoComplete="current-password" />
            {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
            <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
              {busy ? 'Entrando…' : 'Entrar'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
