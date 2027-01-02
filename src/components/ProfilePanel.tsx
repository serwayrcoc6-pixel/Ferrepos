import { useLiveQuery } from 'dexie-react-hooks'
import { Camera, ChevronDown, KeyRound, Mail, MapPin, Monitor, Moon, Phone, ShieldCheck, Sun, Sunset, UserRound } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { changeOwnPassword, updateOwnPreferences, updateOwnProfile } from '../db/admin'
import { getSettings } from '../db/database'
import { useObjectUrl } from '../hooks/useObjectUrl'
import { compressProductPhoto } from '../lib/image'
import { idleLockMinutes, type IdleLockMinutes } from '../lib/auth'
import { applyTheme, isLightPalette, preferredTheme, THEME_OPTIONS } from '../lib/palette'
import type { AppUser, ThemeMode } from '../types'

const IDLE_OPTIONS: { id: IdleLockMinutes; label: string }[] = [
  { id: 5, label: 'Pedir PIN tras 5 minutos de inactividad' },
  { id: 15, label: 'Pedir PIN tras 15 minutos de inactividad' },
  { id: 0, label: 'No solicitar PIN automático (Desactivado)' },
]

const THEME_ICONS: Record<ThemeMode, typeof Sun> = { light: Sun, dark: Moon, auto: Sunset, system: Monitor }

export function UserAvatar({ user, className = 'h-9 w-9' }: { user: AppUser | null; className?: string }) {
  const url = useObjectUrl(user?.photo)
  if (url) return <img src={url} alt={user?.name ?? 'Foto de perfil'} className={`${className} shrink-0 rounded-full object-cover ring-1 ring-cyan-400/40`} />
  const initials = (user?.name ?? '').trim().split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
  return (
    <span className={`${className} grid shrink-0 place-items-center rounded-full bg-cyan-400/15 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-400/30`} aria-hidden="true">
      {initials || <UserRound className="h-4 w-4" />}
    </span>
  )
}

function Field({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <label className="block text-xs text-slate-400">
      <span className="mb-1 flex items-center gap-1.5">{icon}{label}</span>
      {children}
    </label>
  )
}

export function ProfileHero() {
  const session = useSession()
  const user = session.user
  const currentRole = session.roleOptions.find((option) => option.key === session.activeRole)?.label ?? session.baseRole
  const [error, setError] = useState('')

  function handlePhoto(file?: File) {
    if (!file) return
    setError('')
    void (async () => {
      try {
        const compressed = await compressProductPhoto(file)
        await updateOwnPreferences({ photo: compressed.blob })
      } catch (err) {
        setError(err instanceof Error ? err.message : 'No se pudo cargar la foto.')
      }
    })()
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-4 rounded-2xl bg-gradient-to-r from-cyan-400/15 to-transparent p-3">
        <label className="relative cursor-pointer" title="Cambiar foto de perfil">
          <UserAvatar user={user} className="h-20 w-20" />
          <span className="absolute -bottom-1 -right-1 grid h-8 w-8 place-items-center rounded-full bg-cyan-400 text-slate-950">
            <Camera className="h-4 w-4" />
          </span>
          <input type="file" accept="image/*" className="sr-only" aria-label="Cambiar foto de perfil" onChange={(event) => { handlePhoto(event.target.files?.[0]); event.target.value = '' }} />
        </label>
        <div className="min-w-0">
          <p className="truncate text-lg font-semibold">{user?.name}</p>
          <p className="text-xs text-slate-400">@{user?.username} · {currentRole}</p>
          {user?.email ? <p className="truncate text-xs text-slate-400">{user.email}</p> : null}
          {user?.photo ? (
            <button type="button" className="mt-1 text-xs text-orange-300" onClick={() => void updateOwnPreferences({ photo: null })}>Quitar foto</button>
          ) : (
            <p className="mt-1 text-xs text-slate-500">Toca la foto para cambiarla.</p>
          )}
        </div>
      </div>
      {error ? <p role="alert" className="rounded-xl bg-orange-500/10 px-3 py-2 text-sm text-orange-300">{error}</p> : null}
    </div>
  )
}

export function ProfilePanel({ wide = false }: { wide?: boolean }) {
  const session = useSession()
  const navigate = useNavigate()
  const user = session.user
  const settings = useLiveQuery(() => getSettings())
  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [email, setEmail] = useState(user?.email ?? '')
  const [address, setAddress] = useState(user?.address ?? '')
  const [notify, setNotify] = useState(Boolean(user?.emailNotifications))
  const [currentPin, setCurrentPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [picked, setPicked] = useState<ThemeMode | undefined>()
  const [openPersonal, setOpenPersonal] = useState(false)
  const [openSecurity, setOpenSecurity] = useState(false)
  const theme = picked ?? preferredTheme(user?.id, user?.theme, settings?.themeMode) ?? (isLightPalette(settings?.palette) ? 'light' : 'dark')
  const idleLock = idleLockMinutes(user?.idleLockMinutes)

  async function run(task: () => Promise<void>, done: string, fallback: string) {
    setError('')
    setNotice('')
    setBusy(true)
    try {
      await task()
      setNotice(done)
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  async function handleTheme(next: ThemeMode) {
    setError('')
    setPicked(next)
    applyTheme(next)
    try {
      const { writeStoredTheme } = await import('../lib/palette')
      writeStoredTheme(user?.id, next)
      await updateOwnPreferences({ theme: next })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el tema.')
    }
  }

  function handleContact() {
    void run(() => updateOwnPreferences({ name, contact: { phone, email, address, emailNotifications: notify } }), 'Tus datos de contacto quedaron guardados.', 'No se pudieron guardar tus datos.')
  }

  function handlePin() {
    void run(async () => {
      if (!newPin.trim()) throw new Error('Escribe el nuevo PIN.')
      if (newPin !== confirmPin) throw new Error('La confirmación no coincide con el nuevo PIN.')
      await updateOwnProfile({ name: user?.name ?? name, currentPin, newPin })
      setCurrentPin('')
      setNewPin('')
      setConfirmPin('')
    }, 'PIN actualizado. Úsalo en tu próximo ingreso.', 'No se pudo cambiar el PIN.')
  }

  function handlePassword() {
    void run(async () => {
      await changeOwnPassword({ currentPassword, password: newPassword, confirm: confirmPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    }, 'Contraseña actualizada en la nube. Ya puedes usarla para entrar.', 'No se pudo cambiar la contraseña.')
  }

  function handleRole(key: string) {
    session.switchRole(key)
    const label = session.roleOptions.find((option) => option.key === key)?.label ?? session.baseRole
    setError('')
    setNotice(`Rol activo: ${label}.`)
    navigate(wide ? '/mi-cuenta' : '/')
  }

  const pinForm = (
          <form className="grid gap-2 rounded-2xl bg-white/5 p-3" onSubmit={(event) => { event.preventDefault(); handlePin() }}>
            <p className="flex items-center gap-2 text-sm font-medium"><KeyRound className="h-4 w-4 text-cyan-300" />Cambiar PIN</p>
            <input value={currentPin} onChange={(event) => setCurrentPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" placeholder="PIN actual" aria-label="PIN actual" type="password" inputMode="numeric" autoComplete="current-password" />
            <input value={newPin} onChange={(event) => setNewPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" placeholder="Nuevo PIN de 4 o 6 dígitos" aria-label="Nuevo PIN" type="password" inputMode="numeric" autoComplete="new-password" />
            <input value={confirmPin} onChange={(event) => setConfirmPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" placeholder="Confirmar nuevo PIN" aria-label="Confirmar nuevo PIN" type="password" inputMode="numeric" autoComplete="new-password" />
            <button type="submit" disabled={busy} className="rounded-2xl bg-white/10 py-2.5 text-sm font-semibold disabled:opacity-60">Actualizar PIN</button>
          </form>
  )

  const passwordForm = (
          <form className="grid gap-2 rounded-2xl bg-white/5 p-3" onSubmit={(event) => { event.preventDefault(); handlePassword() }}>
            <p className="flex items-center gap-2 text-sm font-medium"><KeyRound className="h-4 w-4 text-cyan-300" />Cambiar mi contraseña</p>
            <input value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="field" placeholder="Contraseña actual" aria-label="Contraseña actual" type="password" autoComplete="current-password" />
            <input value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="field" placeholder="Nueva contraseña" aria-label="Nueva contraseña" type="password" autoComplete="new-password" />
            <input value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="field" placeholder="Confirmar nueva contraseña" aria-label="Confirmar nueva contraseña" type="password" autoComplete="new-password" />
            <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-60">Guardar contraseña</button>
          </form>
  )

  return (
    <div className="space-y-4">
      {error ? <p role="alert" className="rounded-xl bg-orange-500/10 px-3 py-2 text-sm text-orange-300">{error}</p> : null}
      {notice ? <p role="status" className="rounded-xl bg-cyan-400/10 px-3 py-2 text-sm text-cyan-200">{notice}</p> : null}

      <section className="overflow-hidden rounded-2xl bg-white/5">
        <button type="button" aria-expanded={openPersonal} onClick={() => setOpenPersonal((open) => !open)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold">
          <span>1. Datos personales y Tema</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-300 transition ${openPersonal ? 'rotate-180' : ''}`} />
        </button>
        {openPersonal ? (
          <div className={`grid gap-4 px-3 pb-3 ${wide ? 'lg:grid-cols-2' : ''}`}>
            <div className="space-y-4">
              <section className="rounded-2xl bg-white/5 p-3">
                <label className="block text-sm font-medium">
                  <span className="mb-2 flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-cyan-300" />Rol activo</span>
                  <select value={session.activeRole} onChange={(event) => handleRole(event.target.value)} className="field" aria-label="Rol activo">
                    <option value="">{session.baseRole} (principal)</option>
                    {session.roleOptions.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}
                  </select>
                </label>
                <p className="mt-2 text-xs text-slate-400">
                  {session.roleOptions.length
                    ? 'Cambia la vista y los permisos durante esta sesión.'
                    : 'El administrador puede asignarte roles adicionales en Usuarios.'}
                </p>
              </section>

              <fieldset className="rounded-2xl bg-white/5 p-3">
                <legend className="sr-only">Tema</legend>
                <p className="mb-2 text-sm font-medium" aria-hidden="true">Tema</p>
                <div className="grid grid-cols-2 gap-2">
                  {THEME_OPTIONS.map((option) => {
                    const Icon = THEME_ICONS[option.id]
                    return (
                      <label key={option.id} title={option.hint} className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-xs focus-within:ring-2 focus-within:ring-cyan-400 ${theme === option.id ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                        <input type="radio" name="theme-mode" className="sr-only" checked={theme === option.id} onChange={() => void handleTheme(option.id)} />
                        <Icon className="h-4 w-4 shrink-0 text-cyan-300" />
                        {option.label}
                      </label>
                    )
                  })}
                </div>
                <p className="mt-2 text-xs text-slate-400">{THEME_OPTIONS.find((option) => option.id === theme)?.hint}.</p>
              </fieldset>
            </div>

            <form className="grid content-start gap-3 rounded-2xl bg-white/5 p-3" onSubmit={(event) => { event.preventDefault(); handleContact() }}>
              <p className="flex items-center gap-2 text-sm font-medium"><UserRound className="h-4 w-4 text-cyan-300" />Datos personales</p>
              <Field label="Nombre"><input value={name} onChange={(event) => setName(event.target.value)} className="field" /></Field>
              <Field label="Nombre de usuario"><input value={user?.username ?? ''} readOnly className="field opacity-70" /></Field>
              <Field label="Teléfono" icon={<Phone className="h-3.5 w-3.5" />}><input value={phone} onChange={(event) => setPhone(event.target.value)} className="field" type="tel" placeholder="55 1234 5678" /></Field>
              <Field label="Correo electrónico" icon={<Mail className="h-3.5 w-3.5" />}><input value={email} onChange={(event) => setEmail(event.target.value)} className="field" type="email" placeholder="nombre@correo.com" /></Field>
              <Field label="Dirección" icon={<MapPin className="h-3.5 w-3.5" />}><textarea value={address} onChange={(event) => setAddress(event.target.value)} className="field" rows={2} placeholder="Calle, número y ciudad" /></Field>
              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input type="checkbox" checked={notify} onChange={(event) => setNotify(event.target.checked)} />
                Recibir notificaciones por correo
              </label>
              <button type="submit" disabled={busy} className="rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950 disabled:opacity-60">Guardar mi cuenta</button>
            </form>
          </div>
        ) : null}
      </section>

      <section className="overflow-hidden rounded-2xl bg-white/5">
        <button type="button" aria-expanded={openSecurity} onClick={() => setOpenSecurity((open) => !open)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm font-semibold">
          <span>2. Seguridad y Acceso</span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-slate-300 transition ${openSecurity ? 'rotate-180' : ''}`} />
        </button>
        {openSecurity ? (
          <div className="space-y-4 px-3 pb-3">
            <section className="rounded-2xl bg-white/5 p-3">
              <p className="mb-2 flex items-center gap-2 text-sm font-medium"><ShieldCheck className="h-4 w-4 text-cyan-300" />Bloqueo por inactividad</p>
              <p className="mb-3 text-xs text-slate-400">El bloqueo pide solo tu PIN y conserva lo que tengas abierto, incluido el carrito.</p>
              <div className="grid gap-2">
                {IDLE_OPTIONS.map((option) => (
                  <label key={option.id} className={`flex cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm ${idleLock === option.id ? 'bg-cyan-400/15 ring-1 ring-cyan-400/50' : 'bg-white/5'}`}>
                    <input
                      type="radio"
                      name="idle-lock"
                      className="sr-only"
                      checked={idleLock === option.id}
                      onChange={() => void run(() => updateOwnPreferences({ idleLockMinutes: option.id }), 'Bloqueo por inactividad actualizado.', 'No se pudo guardar el bloqueo.')}
                    />
                    {option.label}
                  </label>
                ))}
              </div>
            </section>
            {passwordForm}
            {pinForm}
          </div>
        ) : null}
      </section>
    </div>
  )
}
