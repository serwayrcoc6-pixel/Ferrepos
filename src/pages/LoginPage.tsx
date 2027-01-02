import { useLiveQuery } from 'dexie-react-hooks'
import { KeyRound, LogIn, ShieldPlus } from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { PinPad } from '../components/PinPad'
import { brandLogo, StoreLogo } from '../components/StoreLogo'
import { applyTheme, resolveTheme } from '../lib/palette'
import { UpdateBanner } from '../components/UpdateBanner'
import { useSession } from '../context/SessionContext'
import { db, getSettings } from '../db/database'
import { loginWithPin, loginWithQuickPin, loginWithUserId, recoverPasswordWithCode } from '../db/admin'
import { requestPasswordChallenge, type MailChallenge } from '../db/mail'
import { recoverCloudPassword, resolveCloudEmail } from '../lib/cloudAuth'
import { isPrivateBrowsing } from '../lib/privateMode'
import { isSupabaseConfigured } from '../lib/supabase'
import type { AppUser } from '../types'

type AccessView = 'welcome' | 'pin' | 'quick' | 'create' | 'login' | 'recover'

function canQuickLogin(user: AppUser): boolean {
  return Boolean(user.active && user.pinHash && !user.needsLocalPin && user.deviceReady !== false)
}

export function LoginPage() {
  const { createAdmin, loginPasswordPin, enterUser } = useSession()
  const settings = useLiveQuery(() => getSettings())
  const users = useLiveQuery(async () => {
    const list = await db.users.filter(canQuickLogin).toArray()
    return list.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [])
  const ready = users !== undefined
  const [hasAnyUser, setHasAnyUser] = useState(false)
  const [privateMode, setPrivateMode] = useState(false)
  const [view, setView] = useState<AccessView>('welcome')
  const [pin, setPin] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [form, setForm] = useState({ name: '', username: '', phone: '', email: '', password: '', confirmPassword: '', pin: '', confirm: '' })
  const [login, setLogin] = useState({ login: '', password: '', pin: '' })
  const [picked, setPicked] = useState<AppUser | null>(null)
  const [recoverChallenge, setRecoverChallenge] = useState<MailChallenge | null>(null)
  const [recoverForm, setRecoverForm] = useState({ code: '', password: '', confirm: '' })
  const onboarding = (ready && users.length === 0 && !hasAnyUser) || privateMode

  useEffect(() => {
    void isPrivateBrowsing().then(setPrivateMode)
  }, [])

  useEffect(() => {
    void db.users.count().then((count) => setHasAnyUser(count > 0))
  }, [users])

  useEffect(() => {
    applyTheme(settings?.themeMode)
  }, [settings?.themeMode])

  const title = useMemo(() => {
    if (view === 'create') return 'Crear cuenta de administrador'
    if (view === 'login') return 'Iniciar sesión'
    if (view === 'recover') return 'Recuperar acceso'
    if (view === 'quick' || view === 'pin') return 'Acceso rápido por PIN'
    return onboarding ? 'Configura FerrePOS' : 'Bienvenido'
  }, [onboarding, view])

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

  async function submitQuickPin() {
    await run(async () => {
      const user = picked?.id ? await loginWithUserId(picked.id, pin) : await loginWithQuickPin(pin)
      await enterUser(user)
    })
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

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      if (!login.password.trim()) {
        const local = await db.users.filter((user) => {
          const value = login.login.trim().toLowerCase()
          return user.username === value || (user.email ?? '').toLowerCase() === value
        }).first()
        if (!local?.deviceReady) {
          throw new Error('En un dispositivo nuevo escribe también la contraseña.')
        }
        const user = await loginWithPin(login.login.trim(), login.pin)
        setLogin((current) => ({ ...current, password: '', pin: '' }))
        await enterUser(user)
        return
      }
      const user = await loginPasswordPin({ ...login, login: login.login.trim(), password: login.password.trim() })
      setLogin((current) => ({ ...current, password: '', pin: '' }))
      if (user.id) await db.users.update(user.id, { deviceReady: true })
      await enterUser({ ...user, deviceReady: true })
    })
  }

  async function handleRecoverLink(event: FormEvent) {
    event.preventDefault()
    await run(async () => {
      await recoverCloudPassword(login.login)
      setNotice('Revisa tu correo. Te enviamos un enlace para restablecer la contraseña.')
    })
  }

  async function handleRecoverCode() {
    await run(async () => {
      const local = await db.users.filter((user) => {
        const loginValue = login.login.trim().toLowerCase()
        return user.username === loginValue || (user.email ?? '').toLowerCase() === loginValue
      }).first()
      const email = local?.email || (login.login.includes('@') ? login.login.trim().toLowerCase() : await resolveCloudEmail(login.login, local?.email))
      const challenge = await requestPasswordChallenge(email)
      setRecoverChallenge(challenge)
      setRecoverForm({ code: '', password: '', confirm: '' })
      setNotice(`Enviamos un código de 6 dígitos a ${email}. Escríbelo aquí y crea tu nueva contraseña.`)
    })
  }

  async function handleRecoverSave(event: FormEvent) {
    event.preventDefault()
    if (!recoverChallenge) return
    await run(async () => {
      await recoverPasswordWithCode({
        login: login.login,
        code: recoverForm.code,
        password: recoverForm.password,
        confirm: recoverForm.confirm,
        challenge: recoverChallenge,
      })
      setRecoverChallenge(null)
      setNotice('Contraseña actualizada. Ya puedes iniciar sesión con la nueva clave.')
      setView('login')
    })
  }

  return (
    <div className="flex min-h-svh flex-col">
      <UpdateBanner />
      <div className="grid flex-1 place-items-center px-4 py-6">
        <div className="glass w-full max-w-lg rounded-3xl p-6">
          <div className="mb-3">
            <StoreLogo logo={brandLogo(settings, resolveTheme(settings?.palette ?? 'cyan', settings?.themeMode) === 'light')} name={settings?.storeName || 'FerrePOS'} className="h-12 w-12" />
          </div>
          <p className="text-xs uppercase tracking-[0.28em] text-cyan-300">{settings?.storeName || 'FerrePOS'}</p>
          <h1 className="mt-2 text-3xl font-semibold">{title}</h1>
          <p className="mt-2 text-sm text-slate-400">
            {!ready
              ? 'Revisando perfiles de este dispositivo…'
              : onboarding
              ? 'Este dispositivo todavía no tiene cuentas locales. Inicia sesión con una cuenta registrada o crea el administrador.'
              : 'Entra con tu usuario o correo, contraseña y PIN. Después podrás usar el PIN rápido en este dispositivo.'}
          </p>
          {privateMode ? <p className="mt-2 text-xs text-orange-200">Estás en modo privado o incógnito. Los datos locales no se conservan al cerrar esta ventana.</p> : null}

          {view === 'welcome' && ready ? (
            <div className="mt-6 grid gap-3">
              <button type="button" onClick={() => { setError(''); setNotice(''); setView('login') }} className="flex items-center justify-center gap-2 rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950">
                <LogIn className="h-4 w-4" />
                Iniciar Sesión
              </button>
              {onboarding ? (
                <button type="button" onClick={() => { setError(''); setNotice(''); setView('create') }} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 text-sm font-semibold">
                  <ShieldPlus className="h-4 w-4" />
                  Crear Cuenta de Administrador
                </button>
              ) : (
                <button type="button" onClick={() => { setPicked(null); setPin(''); setError(''); setView('quick') }} className="flex items-center justify-center gap-2 rounded-2xl bg-white/10 py-3 text-sm font-semibold">
                  <KeyRound className="h-4 w-4" />
                  Acceso rápido por PIN
                </button>
              )}
              {!onboarding && (users?.length ?? 0) > 0 ? (
                <div className="grid gap-2">
                  <p className="text-sm text-slate-400">O toca tu perfil y escribe el PIN.</p>
                  {users?.map((user) => (
                    <button
                      key={user.id}
                      type="button"
                      onClick={() => { setPicked(user); setPin(''); setError(''); setView('pin') }}
                      className="rounded-2xl bg-white/5 px-3 py-3 text-left"
                    >
                      <span className="block font-medium">{user.name}</span>
                      <span className="text-xs text-slate-400">{user.username}{user.email ? ` · ${user.email}` : ''}</span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}

          {view === 'pin' || view === 'quick' ? (
            <div className="mt-5 grid gap-4">
              {picked ? <p className="text-sm text-slate-300">PIN de {picked.name}</p> : null}
              <PinPad
                value={pin}
                onChange={setPin}
                onSubmit={() => void submitQuickPin()}
                onCancel={() => setView('welcome')}
                disabled={busy}
                submitLabel={busy ? 'Entrando…' : 'Entrar'}
              />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              <button type="button" onClick={() => { setPicked(null); setError(''); setView('welcome') }} className="text-sm text-slate-400">Volver</button>
            </div>
          ) : null}

          {view === 'login' ? (
            <form onSubmit={(event) => void handleLogin(event)} className="mt-5 grid gap-3">
              <p className="text-sm text-slate-400">
                {isSupabaseConfigured()
                  ? 'En un dispositivo nuevo escribe correo o usuario, contraseña y PIN. Si esta cuenta ya quedó vinculada aquí, puedes entrar con correo o usuario y el PIN.'
                  : 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para entrar desde otro dispositivo. En este equipo también puedes usar la cuenta local.'}
              </p>
              <input value={login.login} onChange={(event) => setLogin((current) => ({ ...current, login: event.target.value }))} className="field" placeholder="Correo electrónico o usuario" autoComplete="username" />
              <input value={login.password} onChange={(event) => setLogin((current) => ({ ...current, password: event.target.value }))} className="field" placeholder="Contraseña (opcional si ya entraste en este dispositivo)" type="password" autoComplete="current-password" />
              <input value={login.pin} onChange={(event) => setLogin((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="PIN de 4 o 6 dígitos" inputMode="numeric" autoComplete="one-time-code" />
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                {busy ? 'Entrando…' : 'Entrar / Siguiente'}
              </button>
              <button type="button" onClick={() => { setError(''); setNotice(''); setView('recover') }} className="text-sm text-cyan-200">Olvidé mi contraseña</button>
              <button type="button" onClick={() => { setError(''); setNotice(''); setView('welcome') }} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'recover' ? (
            <form onSubmit={(event) => recoverChallenge ? void handleRecoverSave(event) : void handleRecoverLink(event)} className="mt-5 grid gap-3">
              <p className="text-sm text-slate-400">Escribe tu correo. Te enviaremos un código de 6 dígitos para crear una contraseña nueva en la nube, sin pedírsela al administrador.</p>
              <input value={login.login} onChange={(event) => setLogin((current) => ({ ...current, login: event.target.value }))} className="field" placeholder="Correo electrónico o usuario" autoComplete="username" />
              {recoverChallenge ? (
                <>
                  <input value={recoverForm.code} onChange={(event) => setRecoverForm((current) => ({ ...current, code: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder="Código de 6 dígitos" inputMode="numeric" />
                  <input value={recoverForm.password} onChange={(event) => setRecoverForm((current) => ({ ...current, password: event.target.value }))} className="field" placeholder="Nueva contraseña" type="password" autoComplete="new-password" />
                  <input value={recoverForm.confirm} onChange={(event) => setRecoverForm((current) => ({ ...current, confirm: event.target.value }))} className="field" placeholder="Confirmar nueva contraseña" type="password" autoComplete="new-password" />
                </>
              ) : null}
              {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
              {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
              {recoverChallenge ? (
                <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                  {busy ? 'Guardando…' : 'Guardar nueva contraseña'}
                </button>
              ) : (
                <>
                  <button type="button" disabled={busy} onClick={() => void handleRecoverCode()} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-60">
                    {busy ? 'Enviando…' : 'Enviar código al correo'}
                  </button>
                  <button type="submit" disabled={busy} className="rounded-2xl bg-white/10 py-3 text-sm font-semibold disabled:opacity-60">
                    {busy ? 'Enviando…' : 'Enviar enlace de recuperación'}
                  </button>
                </>
              )}
              <button type="button" onClick={() => { setRecoverChallenge(null); setView('login') }} className="text-sm text-slate-400">Volver</button>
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
              <button type="button" onClick={() => setView('welcome')} className="text-sm text-slate-400">Volver</button>
            </form>
          ) : null}

          {view === 'welcome' && error ? <p role="alert" className="mt-3 text-sm text-orange-300">{error}</p> : null}
        </div>
      </div>
    </div>
  )
}
