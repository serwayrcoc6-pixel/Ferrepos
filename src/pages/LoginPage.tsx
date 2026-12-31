import { useLiveQuery } from 'dexie-react-hooks'
import { KeyRound, LogIn, ShieldPlus, UserRound } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { PinPad } from '../components/PinPad'
import { StoreLogo } from '../components/StoreLogo'
import { UserAvatar } from '../components/ProfilePanel'
import { UpdateBanner } from '../components/UpdateBanner'
import { useSession } from '../context/SessionContext'
import { cloudProfileHint, findLocalUserByLogin } from '../db/admin'
import { db, getSettings } from '../db/database'
import { recoverCloudPassword, signInCloud } from '../lib/cloudAuth'
import { isPrivateBrowsing } from '../lib/privateMode'
import { isSupabaseConfigured } from '../lib/supabase'
import type { AppUser } from '../types'

type AccessView = 'welcome' | 'profiles' | 'pin' | 'quick' | 'create' | 'cloud' | 'recover' | 'activate'

function roleLabel(user: AppUser): string {
  if (user.role === 'admin') return user.primaryAdmin ? 'Administrador principal' : 'Administrador'
  return user.roleName || 'Empleado'
}

function hasLocalPin(user: AppUser): boolean {
  return Boolean(user.active && user.pinHash && !user.needsLocalPin)
}

export function LoginPage() {
  const { loginUser, loginQuickPin, loginCloud, createAdmin, activateDevice } = useSession()
  const settings = useLiveQuery(() => getSettings())
  const users = useLiveQuery(async () => {
    const list = await db.users.filter(hasLocalPin).toArray()
    return list.sort((a, b) => {
      if (a.role !== b.role) return a.role === 'admin' ? -1 : 1
      return a.name.localeCompare(b.name, 'es')
    })
  }, [])
  const ready = users !== undefined
  const firstSetup = ready && users.length === 0
  const [privateMode, setPrivateMode] = useState(false)
  const [view, setView] = useState<AccessView>('welcome')
  const [selected, setSelected] = useState<AppUser | null>(null)
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: '', username: '', phone: '', email: '', password: '', confirmPassword: '', pin: '', confirm: '' })
  const [cloud, setCloud] = useState({ login: '', password: '' })
  const [activate, setActivate] = useState({ email: '', pin: '', confirm: '' })
  const onboarding = firstSetup || privateMode

  useEffect(() => {
    void isPrivateBrowsing().then(setPrivateMode)
  }, [])

  const title = useMemo(() => {
    if (view === 'create') return 'Crear cuenta de administrador'
    if (view === 'cloud') return 'Iniciar sesión'
    if (view === 'recover') return 'Recuperar acceso'
    if (view === 'activate') return 'Activa el PIN de este dispositivo'
    if (view === 'profiles') return 'Elige tu perfil'
    if (view === 'pin') return selected?.name ?? 'Escribe tu PIN'
    if (view === 'quick') return 'Acceso rápido por PIN'
    return onboarding ? 'Configura FerrePOS' : 'Bienvenido'
  }, [onboarding, selected?.name, view])

  async function run(task: () => Promise<void>) {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo continuar.')
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  function openProfiles() {
    setSelected(null)
    setPin('')
    setError('')
    setView(firstSetup ? 'create' : 'profiles')
  }

  async function submitPin() {
    if (!selected?.id) return
    await run(() => loginUser(selected.id!, pin))
  }

  async function submitQuickPin() {
    await run(() => loginQuickPin(pin))
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault()
    if (form.password !== form.confirmPassword) {
      setError('La confirmación no coincide con la contraseña.')
      return
    }
    if (form.pin !== form.confirm) {
      setError('La confirmación no coincide con el PIN.')
      return
    }
    await run(() => createAdmin(form))
  }

  async function handleCloud(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      const local = await findLocalUserByLogin(cloud.login)
      const email = await signInCloud(cloud.login, cloud.password, local?.email)
      setCloud((current) => ({ ...current, password: '' }))
      const prepared = await loginCloud(email)
      if (prepared.needsPinSetup) {
        const hint = await cloudProfileHint(email)
        setForm((current) => ({
          ...current,
          name: hint.name,
          username: hint.username,
          phone: hint.phone,
          email,
        }))
        setActivate({ email, pin: '', confirm: '' })
        setNotice('Cuenta validada. Crea el PIN de este dispositivo para el acceso rápido local.')
        setView('activate')
        return
      }
      if (prepared.userId) {
        const local = await db.users.get(prepared.userId)
        if (local) {
          setSelected(local)
          setPin('')
          setNotice('Contraseña correcta. Escribe el PIN de este dispositivo.')
          setView('pin')
          return
        }
      }
      throw new Error('No se pudo abrir el perfil de este dispositivo.')
    })
  }

  async function handleActivate(event: FormEvent) {
    event.preventDefault()
    if (activate.pin !== activate.confirm) {
      setError('La confirmación no coincide con el PIN.')
      return
    }
    await run(() => activateDevice({
      email: activate.email,
      pin: activate.pin,
      confirm: activate.confirm,
      name: form.name,
      username: form.username,
      phone: form.phone,
    }))
  }

  async function handleRecover(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      await recoverCloudPassword(cloud.login)
      setNotice('Revisa tu correo. Te enviamos un enlace para restablecer la contraseña.')
    })
  }

  return (
    <div className="flex min-h-svh flex-col">
      <UpdateBanner />
      <div className="grid flex-1 place-items-center px-4 py-6">
        <div className="glass w-full max-w-lg rounded-3xl p-6">
          <div className="mb-3">
            <StoreLogo logo={settings?.logo} name={settings?.storeName || 'FerrePOS'} className="h-12 w-12" />
          </div>
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">{settings?.storeName || 'FerrePOS'}</p>
          <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
          <p className="mt-2 text-sm text-slate-400">
            {!ready
              ? 'Revisando perfiles de este dispositivo…'
              : onboarding
              ? 'Este dispositivo todavía no tiene una sesión local. Crea el administrador o entra con tu usuario o correo y contraseña.'
              : 'Entra con tu perfil y PIN. El acceso funciona sin internet.'}
          </p>
          {privateMode ? <p className="mt-2 text-xs text-orange-200">Estás en modo privado o incógnito. Los datos locales no se conservan al cerrar esta ventana.</p> : null}

          {view === 'welcome' && ready ? (
            <div className="mt-6 grid gap-3">
              {onboarding ? (
                <>
                  <button type="button" onClick={() => { setError(''); setNotice(''); setView('create') }} className="flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">
                    <ShieldPlus className="h-4 w-4" />
                    Crear Cuenta (Administrador)
                  </button>
                  <button type="button" onClick={() => { setError(''); setNotice(''); setView('cloud') }} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 text-sm font-semibold">
                    <LogIn className="h-4 w-4" />
                    Iniciar sesión
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={openProfiles} className="flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">
                    <UserRound className="h-4 w-4" />
                    Iniciar Sesión
                  </button>
                  <button type="button" onClick={() => { setPin(''); setError(''); setView('quick') }} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 text-sm font-semibold">
                    <KeyRound className="h-4 w-4" />
                    Acceso rápido por PIN
                  </button>
                  <button type="button" onClick={() => { setError(''); setNotice(''); setView('cloud') }} className="text-sm text-cyan-200">
                    Iniciar sesión con usuario o correo
                  </button>
                </>
              )}
            </div>
          ) : null}

          {view === 'profiles' ? (
            <div className="mt-5 grid gap-3">
              <div className="grid gap-2 sm:grid-cols-2">
                {(users ?? []).map((user) => (
                  <button
                    key={user.id}
                    type="button"
                    onClick={() => { setSelected(user); setPin(''); setError(''); setView('pin') }}
                    className="flex items-center gap-3 rounded-2xl bg-white/5 p-3 text-left hover:bg-white/10"
                  >
                    <UserAvatar user={user} className="h-12 w-12" />
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{user.name}</span>
                      <span className="block truncate text-xs text-slate-400">{roleLabel(user)}</span>
                    </span>
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => { setPin(''); setError(''); setView('quick') }} className="rounded-2xl bg-white/10 py-2.5 text-sm">Acceso rápido por PIN</button>
              <button type="button" onClick={() => setView('welcome')} className="text-sm text-slate-400">Volver</button>
            </div>
          ) : null}

          {view === 'pin' || view === 'quick' ? (
            <div className="mt-5 grid gap-4">
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              {selected ? (
                <div className="flex items-center gap-3 rounded-2xl bg-white/5 p-3">
                  <UserAvatar user={selected} className="h-12 w-12" />
                  <div>
                    <p className="font-medium">{selected.name}</p>
                    <p className="text-xs text-slate-400">{roleLabel(selected)}</p>
                  </div>
                </div>
              ) : null}
              <PinPad
                value={pin}
                onChange={setPin}
                onSubmit={() => void (view === 'quick' ? submitQuickPin() : submitPin())}
                onCancel={() => setView(view === 'quick' && !firstSetup ? 'welcome' : 'profiles')}
                disabled={busy}
                submitLabel={busy ? 'Entrando…' : 'Entrar'}
                expectedLength={view === 'pin' ? selected?.pinLength : undefined}
              />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <button type="button" onClick={() => setView(view === 'quick' && !firstSetup ? 'welcome' : 'profiles')} className="text-sm text-slate-400">Volver</button>
            </div>
          ) : null}

          {view === 'cloud' ? (
            <form onSubmit={(event) => void handleCloud(event)} className="mt-5 grid gap-3">
              <p className="text-sm text-slate-400">
                {isSupabaseConfigured()
                  ? 'Usa tu usuario o correo y la contraseña de la cuenta. El mismo acceso funciona en PC, celular y otro navegador.'
                  : 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para entrar con usuario o correo.'}
              </p>
              <input value={cloud.login} onChange={(event) => setCloud((current) => ({ ...current, login: event.target.value }))} className="field" placeholder="Usuario o correo" autoComplete="username" />
              <input value={cloud.password} onChange={(event) => setCloud((current) => ({ ...current, password: event.target.value }))} className="field" placeholder="Contraseña" type="password" autoComplete="current-password" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                {busy ? 'Entrando…' : 'Iniciar sesión'}
              </button>
              <button type="button" onClick={() => { setError(''); setNotice(''); setView('recover') }} className="text-sm text-cyan-200">Olvidé mi contraseña</button>
              <button type="button" onClick={() => setView('welcome')} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'recover' ? (
            <form onSubmit={(event) => void handleRecover(event)} className="mt-5 grid gap-3">
              <p className="text-sm text-slate-400">Escribe el usuario o correo de tu cuenta. Te enviaremos un enlace para restablecer la contraseña.</p>
              <input value={cloud.login} onChange={(event) => setCloud((current) => ({ ...current, login: event.target.value }))} className="field" placeholder="Usuario o correo" autoComplete="username" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                {busy ? 'Enviando…' : 'Enviar enlace de recuperación'}
              </button>
              <button type="button" onClick={() => setView('cloud')} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'activate' ? (
            <form onSubmit={(event) => void handleActivate(event)} className="mt-5 grid gap-3">
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              {!form.name ? <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className="field" placeholder="Nombre completo" autoComplete="name" /> : <p className="text-sm text-slate-300">{form.name}</p>}
              <input value={activate.pin} onChange={(event) => setActivate((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="PIN de 4 o 6 dígitos" inputMode="numeric" autoComplete="new-password" />
              <input value={activate.confirm} onChange={(event) => setActivate((current) => ({ ...current, confirm: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="Confirmar PIN" inputMode="numeric" autoComplete="new-password" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                {busy ? 'Activando…' : 'Activar PIN y entrar'}
              </button>
              <button type="button" onClick={() => setView('cloud')} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'create' ? (
            <form onSubmit={(event) => void handleCreate(event)} className="mt-5 grid gap-3">
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              <input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className="field" placeholder="Nombre completo" autoComplete="name" />
              <input value={form.username} onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))} className="field" placeholder="Nombre de usuario (ej. cajero1)" autoComplete="username" />
              <input value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className="field" placeholder="Número de celular" type="tel" autoComplete="tel" />
              <input value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="field" placeholder="Correo electrónico" type="email" autoComplete="email" />
              <input value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} className="field" placeholder="Contraseña" type="password" autoComplete="new-password" />
              <input value={form.confirmPassword} onChange={(event) => setForm((current) => ({ ...current, confirmPassword: event.target.value }))} className="field" placeholder="Confirmar contraseña" type="password" autoComplete="new-password" />
              <input value={form.pin} onChange={(event) => setForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="PIN de 4 o 6 dígitos" inputMode="numeric" autoComplete="new-password" />
              <input value={form.confirm} onChange={(event) => setForm((current) => ({ ...current, confirm: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="Confirmar PIN" inputMode="numeric" autoComplete="new-password" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                {busy ? 'Creando cuenta…' : 'Crear cuenta y entrar'}
              </button>
              <button type="button" onClick={() => setView(onboarding ? 'welcome' : 'cloud')} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'welcome' && error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
        </div>
      </div>
    </div>
  )
}
