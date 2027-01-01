import { useLiveQuery } from 'dexie-react-hooks'
import { useState } from 'react'
import { db, getSettings } from '../db/database'
import { ExcelButton } from '../components/ExcelButton'
import { downloadExcel } from '../lib/excel'
import { deleteRole, deleteUser, resetUserPassword, resetUserPin, saveRole, saveUser } from '../db/admin'
import { generateTempPassword } from '../lib/cloudAuth'
import { copyText } from '../lib/clipboard'
import { useShowMore } from '../components/ShowMore'
import { PermissionTree } from '../components/PermissionTree'
import { Switch } from '../components/Switch'
import { useSession } from '../context/SessionContext'
import { adminPermissions, can, effectivePermissions, RESET_PERMISSION } from '../lib/auth'
import {
  EMPLOYEE_PERMISSIONS,
  type AppUser,
  type Permission,
  type UserRole,
} from '../types'

const EMPTY = {
  name: '',
  username: '',
  pin: '',
  password: '',
  phone: '',
  email: '',
  address: '',
  emailNotifications: false,
  mustChangePassword: true,
  extraRoleIds: [] as number[],
  role: 'employee' as UserRole,
  roleId: '',
  permissions: [...EMPLOYEE_PERMISSIONS],
  active: true,
}

export function UsersPage() {
  const session = useSession()
  const users = useLiveQuery(async () => {
    const list = await db.users.toArray()
    return list.sort((a, b) => a.name.localeCompare(b.name, 'es'))
  }, [], [])
  const roles = useLiveQuery(() => db.roles.orderBy('name').toArray(), [], [])
  const [editing, setEditing] = useState<AppUser | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [roleName, setRoleName] = useState('')
  const [rolePermissions, setRolePermissions] = useState<Permission[]>([...EMPLOYEE_PERMISSIONS])
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null)
  const [resetPin, setResetPin] = useState('')
  const [shownPin, setShownPin] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [copied, setCopied] = useState(false)
  const [resetPassword, setResetPassword] = useState('')
  const [resettingPassword, setResettingPassword] = useState(false)
  const [showPin, setShowPin] = useState(false)
  const [customize, setCustomize] = useState(true)
  const [roleOpen, setRoleOpen] = useState(false)

  const primaryId = (users ?? []).find((user) => user.primaryAdmin)?.id
    ?? (users ?? []).filter((user) => user.role === 'admin').sort((a, b) => (a.id ?? 0) - (b.id ?? 0))[0]?.id
  const isPrimary = primaryId != null && session.user?.id === primaryId
  const primaryLocked = Boolean(editing && editing.id === primaryId)
  const adminLocked = Boolean(editing && editing.role === 'admin' && !session.admin)
  const noAccess = !session.can(editing ? 'adminEdit' : 'adminCreate')
  const locked = primaryLocked || adminLocked || noAccess

  async function exportExcel() {
    const settings = await getSettings()
    await downloadExcel([{
      name: 'Usuarios',
      title: 'Usuarios',
      columns: [{ label: 'Nombre' }, { label: 'Usuario' }, { label: 'Rol' }, { label: 'Estado' }, { label: 'Teléfono', kind: 'code' }, { label: 'Correo' }, { label: 'Permisos activos', kind: 'number' }],
      rows: (users ?? []).map((user) => [user.name, user.username, user.role === 'admin' ? 'Administrador' : user.roleName || 'Empleado', user.active ? 'Activo' : 'Inactivo', user.phone ?? '', user.email ?? '', user.role === 'admin' ? adminPermissions(user.id === primaryId || can(user, RESET_PERMISSION)).length : effectivePermissions(user).length]),
    }], settings, 'usuarios.xlsx')
  }

  function startCreate() {
    setEditing(null)
    setForm(EMPTY)
    setCustomize(true)
    setResetPin('')
    setShownPin('')
    setResetPassword('')
    setShowPin(false)
    setCopied(false)
    setError('')
  }

  function startEdit(user: AppUser) {
    setEditing(user)
    setCustomize(true)
    setForm({
      name: user.name,
      username: user.username,
      pin: '',
      password: '',
      phone: user.phone ?? '',
      email: user.email ?? '',
      address: user.address ?? '',
      emailNotifications: Boolean(user.emailNotifications),
      mustChangePassword: Boolean(user.debeCambiarPassword),
      extraRoleIds: [...(user.extraRoleIds ?? [])],
      role: user.role,
      roleId: user.roleId ? String(user.roleId) : '',
      permissions: user.role === 'admin' ? adminPermissions(user.id === primaryId || (user.permissions ?? []).includes(RESET_PERMISSION)) : [...effectivePermissions(user)],
      active: user.active,
    })
    setResetPin('')
    setResetPassword(user.debeCambiarPassword ? (user.tempPassword ?? '') : '')
    setShownPin(user.accessPin ?? '')
    setShowPin(false)
    setCopied(false)
    setError('')
    setNotice('')
  }

  async function handleSave() {
    setError('')
    setNotice('')
    if (form.pin && form.pin.length !== 4 && form.pin.length !== 6) {
      setError('El PIN debe tener exactamente 4 o 6 dígitos.')
      return
    }
    try {
      await saveUser({
        id: editing?.id,
        name: form.name,
        username: form.username,
        pin: form.pin,
        password: form.password,
        mustChangePassword: form.mustChangePassword,
        phone: form.phone,
        email: form.email,
        address: form.address,
        emailNotifications: form.emailNotifications,
        extraRoleIds: form.extraRoleIds,
        role: form.role,
        roleId: form.roleId ? Number(form.roleId) : undefined,
        permissions: form.permissions,
        active: form.active,
      })
      const createdPassword = form.password
      const createdPin = form.pin
      const createdEmail = form.email
      if (editing?.id) {
        const saved = await db.users.get(editing.id)
        if (saved) startEdit(saved)
        setNotice('Usuario actualizado.')
      } else {
        const created = await db.users.where('username').equals(form.username.trim().toLowerCase()).first()
        if (created) startEdit(created)
        else startCreate()
        setNotice(`Empleado creado. Contraseña${form.mustChangePassword ? ' temporal' : ''}: ${createdPassword}. PIN: ${createdPin}. Cópialos o envíalos a ${createdEmail}.`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el usuario.')
    }
  }

  async function handleReset() {
    if (!editing?.id) return
    setError('')
    if (resetPin.length !== 4 && resetPin.length !== 6) {
      setError('El PIN debe tener exactamente 4 o 6 dígitos.')
      return
    }
    try {
      await resetUserPin(editing.id, resetPin)
      const saved = await db.users.get(editing.id)
      if (saved) startEdit(saved)
      setShownPin(resetPin)
      setShowPin(true)
      setResetPin('')
      setNotice('PIN restablecido. Ya puedes verlo y copiarlo en esta ficha.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo restablecer el PIN.')
    }
  }

  async function copyPassword(password: string) {
    try {
      await copyText(password)
      setCopied(true)
      setNotice('¡Copiada!')
      window.setTimeout(() => setCopied(false), 2000)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo copiar la contraseña.')
    }
  }

  async function handleResetPassword() {
    if (!editing?.id || resettingPassword) return
    setError('')
    setNotice('')
    setResettingPassword(true)
    try {
      const result = await resetUserPassword(editing.id, {
        onLocalSaved: async (password) => {
          const saved = await db.users.get(editing.id!)
          if (saved) startEdit(saved)
          setResetPassword(password)
        },
      })
      const saved = await db.users.get(editing.id)
      if (saved) startEdit(saved)
      setResetPassword(result.password)
      await copyPassword(result.password)
      setNotice(result.emailed
        ? `Contraseña temporal generada, subida a la nube y enviada a ${editing.email}. ¡Copiada!`
        : `Contraseña temporal generada y subida a la nube. Cópiala o envíala a ${editing.email || 'el empleado'}.`)
    } catch (err) {
      const saved = editing.id ? await db.users.get(editing.id) : undefined
      if (saved) startEdit(saved)
      if (saved?.tempPassword) setResetPassword(saved.tempPassword)
      setError(err instanceof Error ? err.message : 'No se pudo restablecer la contraseña.')
    } finally {
      setResettingPassword(false)
    }
  }

  async function handleDelete() {
    if (!editing?.id) return
    if (!window.confirm(`¿Borrar a ${editing.name}?`)) return
    setError('')
    try {
      await deleteUser(editing.id)
      startCreate()
      setNotice('Usuario borrado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo borrar el usuario.')
    }
  }

  async function handleRole() {
    setError('')
    try {
      await saveRole({ id: editingRoleId ?? undefined, name: roleName, permissions: rolePermissions })
      setRoleName('')
      setEditingRoleId(null)
      setRolePermissions([...EMPLOYEE_PERMISSIONS])
      setRoleOpen(false)
      setNotice('Subrol guardado.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar el subrol.')
    }
  }

  const usersPage = useShowMore(users ?? [], 8)
  const rolesPage = useShowMore(roles ?? [], 8)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Administración</p>
        <h2 className="mt-1 text-3xl font-semibold">Usuarios y permisos</h2>
        <p className="mt-1 text-sm text-slate-400">
          Crea empleados y subroles. El administrador principal no se puede editar ni borrar desde otra cuenta.
        </p>
      </div>
      {session.can('adminExport') ? <ExcelButton onExport={exportExcel} disabled={(users ?? []).length === 0} /> : null}
      </div>

      <div className="grid gap-4 xl:grid-cols-[0.9fr_1.1fr]">
        <section className="glass rounded-3xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-lg font-semibold">Equipo</h3>
            {session.can('adminCreate') ? <button type="button" onClick={startCreate} className="rounded-full bg-white/10 px-3 py-1 text-xs">Nuevo</button> : null}
          </div>
          <ul className="space-y-2">
            {usersPage.page.map((user) => (
              <li key={user.id}>
                <button type="button" onClick={() => startEdit(user)} className="flex w-full items-center justify-between rounded-2xl bg-white/5 px-3 py-3 text-left">
                  <div>
                    <p className="font-medium">{user.name}</p>
                    <p className="text-xs text-slate-400">
                      {user.username} · {user.id === primaryId ? 'Administrador principal' : user.role === 'admin' ? 'Administrador' : user.roleName || 'Empleado'}
                    </p>
                    {user.email || user.phone ? <p className="mt-0.5 break-all text-xs text-slate-400">{[user.email, user.phone].filter(Boolean).join(' · ')}</p> : null}
                    {user.address ? <p className="text-xs text-slate-500">{user.address}</p> : null}
                    {user.emailNotifications ? <p className="text-[11px] text-cyan-200">Notificaciones por correo activas</p> : null}
                  </div>
                  <span className={`rounded-full px-2 py-1 text-xs ${user.active ? 'bg-cyan-400/15 text-cyan-200' : 'bg-orange-500/15 text-orange-200'}`}>
                    {user.active ? 'Activo' : 'Inactivo'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {usersPage.more}
        </section>

        <section className="glass rounded-3xl p-5">
          <h3 className="text-lg font-semibold">{editing ? 'Editar usuario' : 'Nuevo empleado'}</h3>
          {primaryLocked ? <p className="mt-2 text-sm text-orange-300">El administrador principal no se edita ni se borra desde aquí. Cambia su nombre y PIN en Mi cuenta.</p> : adminLocked ? <p className="mt-2 text-sm text-orange-300">Solo un administrador puede editar esta cuenta.</p> : noAccess ? <p className="mt-2 text-sm text-slate-400">{editing ? 'Solo lectura: tu usuario no puede editar usuarios.' : 'Elige un usuario para ver sus datos.'}</p> : null}
          <div className="mt-4 grid gap-3">
            <input disabled={locked} value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} className="field" placeholder="Nombre completo" />
            <input disabled={locked} type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="field" placeholder="Correo electrónico" />
            <input disabled={locked || Boolean(editing)} readOnly={Boolean(editing)} value={form.username} onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))} className="field" placeholder="Nombre de usuario" />
            {editing ? <p className="text-xs text-slate-500">El nombre de usuario queda fijo después de crear la cuenta.</p> : null}
            {!editing || (!editing.primaryAdmin && editing.id !== primaryId) ? (
              <div className="grid gap-2 rounded-2xl bg-white/5 p-3">
                <p className="text-sm font-medium">{editing ? 'Contraseña' : 'Contraseña inicial'}</p>
                <input disabled={locked} value={form.password} onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))} className="field" placeholder={editing ? 'Nueva contraseña (opcional)' : 'Escribe o genera una contraseña'} autoComplete="new-password" />
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={locked} onClick={() => setForm((current) => ({ ...current, password: generateTempPassword(), mustChangePassword: true }))} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">Generar</button>
                  <button type="button" disabled={locked || !form.password} onClick={() => void copyPassword(form.password)} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">{copied ? '¡Copiada!' : 'Copiar'}</button>
                  <a
                    href={form.email && form.password ? `mailto:${encodeURIComponent(form.email)}?subject=${encodeURIComponent('Acceso a FerrePOS')}&body=${encodeURIComponent(`Usuario: ${form.username}\nContraseña temporal: ${form.password}\nEntra con tu correo o usuario, esta contraseña y tu PIN. Al ingresar deberás crear tu contraseña personal.`)}` : undefined}
                    className={`rounded-2xl bg-white/10 px-3 py-2 text-sm ${form.email && form.password ? '' : 'pointer-events-none opacity-40'}`}
                  >
                    Enviar por correo
                  </a>
                </div>
                <label className="flex items-center gap-2 text-sm text-slate-300">
                  <input disabled={locked} type="checkbox" checked={form.mustChangePassword} onChange={(event) => setForm((current) => ({ ...current, mustChangePassword: event.target.checked }))} />
                  Pedir cambiar contraseña al entrar por primera vez
                </label>
              </div>
            ) : null}
            {editing ? (
              <div className="grid gap-2 rounded-2xl bg-white/5 p-3">
                <p className="text-sm font-medium">PIN del empleado</p>
                {editing.debeCambiarPassword && (resetPassword || editing.tempPassword) ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm text-cyan-200">Contraseña temporal activa: {resetPassword || editing.tempPassword}</p>
                    <button type="button" onClick={() => void copyPassword(resetPassword || editing.tempPassword || '')} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">{copied ? '¡Copiada!' : 'Copiar'}</button>
                  </div>
                ) : editing.debeCambiarPassword ? (
                  <p className="text-xs text-slate-400">Hay una contraseña temporal activa. Restablécela para verla y copiarla otra vez.</p>
                ) : (
                  <p className="text-xs text-slate-400">Este empleado ya creó su contraseña personal.</p>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm text-cyan-200">PIN: {shownPin || editing.accessPin ? (showPin ? (shownPin || editing.accessPin) : '••••') : 'No disponible'}</p>
                  {shownPin || editing.accessPin ? (
                    <>
                      <button type="button" onClick={() => setShowPin((open) => !open)} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">{showPin ? 'Ocultar' : 'Mostrar'}</button>
                      <button type="button" onClick={() => void copyPassword(shownPin || editing.accessPin || '')} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">Copiar PIN</button>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">El PIN anterior no se guardó en claro. Restablécelo para verlo aquí.</p>
                  )}
                </div>
              </div>
            ) : null}
            <input disabled={locked} value={form.pin} onChange={(event) => setForm((current) => ({ ...current, pin: event.target.value.replace(/\D/g, '').slice(0, 6) }))} className="field" placeholder={editing ? 'Nuevo PIN de 4 o 6 dígitos (opcional)' : 'PIN de acceso rápido (4 o 6 dígitos)'} inputMode="numeric" />
            <p className="text-xs text-slate-400">El PIN puede tener exactamente 4 dígitos o exactamente 6 dígitos.</p>
            <div className="grid gap-3 rounded-2xl bg-white/5 p-3">
              <p className="text-sm font-medium">Contacto</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs text-slate-400">Teléfono
                  <input disabled={locked} type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} className="field mt-1" placeholder="55 1234 5678" />
                </label>
                <label className="text-xs text-slate-400">Correo electrónico
                  <input disabled={locked} type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} className="field mt-1" placeholder="nombre@correo.com" />
                </label>
              </div>
              <label className="text-xs text-slate-400">Dirección
                <input disabled={locked} value={form.address} onChange={(event) => setForm((current) => ({ ...current, address: event.target.value }))} className="field mt-1" placeholder="Calle, número y ciudad" />
              </label>
              <label className="flex items-center gap-2 text-sm text-slate-300">
                <input disabled={locked} type="checkbox" checked={form.emailNotifications} onChange={(event) => setForm((current) => ({ ...current, emailNotifications: event.target.checked }))} />
                Recibir notificaciones por correo
              </label>
            </div>
            <div className="flex rounded-full bg-white/5 p-1 text-sm">
              {(['employee', 'admin'] as UserRole[]).filter((role) => role === 'employee' || session.admin || form.role === 'admin').map((role) => (
                <button
                  key={role}
                  type="button"
                  disabled={locked}
                  onClick={() => setForm((current) => ({ ...current, role, permissions: role === 'admin' ? (current.role === 'admin' ? current.permissions : adminPermissions()) : current.role === 'admin' ? [...EMPLOYEE_PERMISSIONS] : current.permissions }))}
                  className={`flex-1 rounded-full px-3 py-2 ${form.role === role ? 'bg-cyan-400 text-slate-950' : ''}`}
                >
                  {role === 'admin' ? 'Administrador' : 'Empleado'}
                </button>
              ))}
            </div>
            {form.role === 'employee' ? (
              <select
                disabled={locked}
                value={form.roleId}
                onChange={(event) => {
                  const role = (roles ?? []).find((item) => String(item.id) === event.target.value)
                  setForm((current) => ({ ...current, roleId: event.target.value, permissions: role ? [...effectivePermissions(role)] : current.permissions }))
                }}
                className="field"
              >
                <option value="">Permisos personalizados</option>
                {(roles ?? []).map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}
              </select>
            ) : null}
            {form.role === 'employee' && session.admin && (roles ?? []).some((role) => String(role.id) !== form.roleId) ? (
              <fieldset className="rounded-2xl bg-white/5 p-3">
                <legend className="sr-only">Roles adicionales</legend>
                <p className="text-sm font-medium" aria-hidden="true">Roles adicionales</p>
                <p className="mb-2 text-xs text-slate-400">El empleado podrá cambiar entre estos roles desde Mi cuenta.</p>
                <div className="flex flex-wrap gap-2">
                  {(roles ?? []).filter((role) => role.id != null && String(role.id) !== form.roleId).map((role) => (
                    <label key={role.id} className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-1.5 text-sm">
                      <input type="checkbox" disabled={locked} checked={form.extraRoleIds.includes(role.id!)} onChange={(event) => setForm((current) => ({ ...current, extraRoleIds: event.target.checked ? [...current.extraRoleIds, role.id!] : current.extraRoleIds.filter((id) => id !== role.id) }))} />
                      {role.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
            <label className="flex items-center gap-2 text-sm text-slate-300">
              <input disabled={locked} type="checkbox" checked={form.active} onChange={(event) => setForm((current) => ({ ...current, active: event.target.checked }))} />
              Usuario activo
            </label>
            <div className="grid gap-2">
              <Switch
                label="Personalizar subpermisos de este usuario"
                help={form.role === 'admin'
                  ? 'El administrador tiene acceso a todas las secciones. Vaciar o reiniciar el sistema se concede aparte.'
                  : `${form.permissions.length} permisos activos${form.roleId ? ' según el subrol elegido' : ''}. Actívalo para ver y ajustar cada subpermiso.`}
                checked={customize}
                onChange={setCustomize}
              />
              {customize ? (
                <>
                  {form.role === 'employee' && form.roleId && !locked ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-cyan-400/10 px-3 py-2 text-xs text-cyan-200">
                      <span>Estos permisos vienen del subrol.</span>
                      <button type="button" onClick={() => setForm((current) => ({ ...current, roleId: '' }))} className="rounded-lg bg-cyan-400 px-2.5 py-1 font-semibold text-slate-950">Usar permisos propios</button>
                    </div>
                  ) : null}
                  <PermissionTree
                    label="Permisos del usuario"
                    value={form.permissions}
                    disabled={locked || form.role === 'admin' || Boolean(form.roleId)}
                    resetEditable={isPrimary && !locked && !(form.role === 'employee' && form.roleId)}
                    onChange={(permissions) => setForm((current) => ({ ...current, permissions }))}
                  />
                </>
              ) : null}
            </div>
            {editing && !editing.primaryAdmin && editing.id !== primaryId && session.admin ? (
              <div className="rounded-2xl bg-white/5 p-3">
                <p className="text-sm font-medium">Restablecer contraseña</p>
                <p className="mt-1 text-xs text-slate-400">Si el empleado olvidó su contraseña, genera una temporal. Deberá cambiarla al entrar.</p>
                <button type="button" disabled={resettingPassword} onClick={() => void handleResetPassword()} className="mt-2 rounded-2xl bg-white/10 px-3 py-2 text-sm disabled:opacity-40">{resettingPassword ? 'Guardando y subiendo...' : 'Restablecer contraseña (Generar nueva temporal)'}</button>
                {resetPassword || editing.tempPassword ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <p className="text-sm text-cyan-200">Contraseña temporal: {resetPassword || editing.tempPassword}</p>
                    <button type="button" onClick={() => void copyPassword(resetPassword || editing.tempPassword || '')} className="rounded-2xl bg-white/10 px-3 py-2 text-sm">{copied ? '¡Copiada!' : 'Copiar'}</button>
                    <a
                      href={editing.email ? `mailto:${encodeURIComponent(editing.email)}?subject=${encodeURIComponent('Acceso a FerrePOS')}&body=${encodeURIComponent(`Usuario: ${editing.username}\nContraseña temporal: ${resetPassword || editing.tempPassword || ''}\nEntra con tu correo o usuario, esta contraseña y tu PIN. Al ingresar deberás crear tu contraseña personal.`)}` : undefined}
                      className={`rounded-2xl bg-white/10 px-3 py-2 text-sm ${editing.email ? '' : 'pointer-events-none opacity-40'}`}
                    >
                      Enviar por correo
                    </a>
                  </div>
                ) : null}
              </div>
            ) : null}
            {editing && !editing.primaryAdmin && editing.id !== primaryId && session.admin ? (
              <div className="rounded-2xl bg-white/5 p-3">
                <p className="text-sm font-medium">Restablecer PIN</p>
                <p className="mt-1 text-xs text-slate-400">Si el empleado olvidó el PIN, asigna uno nuevo. El valor actualizado queda visible en esta ficha, con opción de ocultarlo.</p>
                <div className="mt-2 flex gap-2">
                  <input value={resetPin} onChange={(event) => setResetPin(event.target.value.replace(/\D/g, '').slice(0, 6))} className="field" placeholder="PIN de 4 o 6 dígitos" inputMode="numeric" />
                  <button type="button" onClick={() => void handleReset()} className="shrink-0 rounded-2xl bg-white/10 px-3 text-sm">Restablecer</button>
                </div>
                {shownPin || editing.accessPin ? <p className="mt-2 text-sm text-cyan-200">PIN actual: {showPin ? (shownPin || editing.accessPin) : '••••'}</p> : null}
              </div>
            ) : null}
            {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
            {notice ? <p role="status" className="text-sm text-cyan-200">{notice}</p> : null}
            {noAccess ? null : <button type="button" disabled={locked} onClick={() => void handleSave()} className="rounded-2xl bg-cyan-400 py-3 text-sm font-semibold text-slate-950 disabled:opacity-40">
              Guardar usuario
            </button>}
            {editing && !primaryLocked && !adminLocked && session.can('adminDelete') && editing.id !== primaryId ? (
              <button type="button" onClick={() => void handleDelete()} className="rounded-2xl bg-white/10 py-3 text-sm text-orange-200">Borrar usuario</button>
            ) : null}
          </div>
        </section>
      </div>

      {session.admin ? (
        <section className="glass rounded-3xl p-5">
          <h3 className="text-lg font-semibold">Subroles</h3>
          <p className="mt-1 text-sm text-slate-400">Un subrol agrupa permisos. Ejemplo: Cajero puede vender y abrir caja, pero no ver ganancias.</p>
          <div className="mt-4 grid gap-3">
            <input value={roleName} onChange={(event) => setRoleName(event.target.value)} className="field" placeholder="Nombre del subrol, por ejemplo Cajero" />
            <Switch label="Personalizar subpermisos de este subrol" help={`${rolePermissions.length} permisos activos.`} checked={roleOpen} onChange={setRoleOpen} />
            {roleOpen ? <PermissionTree label="Permisos del subrol" value={rolePermissions} onChange={setRolePermissions} resetEditable={isPrimary} /> : null}
            <button type="button" onClick={() => void handleRole()} className="rounded-2xl bg-white/10 py-3 text-sm">{editingRoleId ? 'Guardar subrol' : 'Crear subrol'}</button>
          </div>
          <ul className="mt-4 space-y-2">
            {rolesPage.page.map((role) => (
              <li key={role.id} className="flex items-center justify-between rounded-2xl bg-white/5 px-3 py-2 text-sm">
                <span>{role.name} · {effectivePermissions(role).length} permisos</span>
                <span className="flex gap-2">
                  <button type="button" className="text-cyan-200" onClick={() => { setEditingRoleId(role.id ?? null); setRoleName(role.name); setRolePermissions([...effectivePermissions(role)]); setRoleOpen(true) }}>Editar</button>
                  <button type="button" className="text-orange-200" onClick={() => role.id && void deleteRole(role.id).catch((err: unknown) => setError(err instanceof Error ? err.message : 'No se pudo borrar.'))}>Borrar</button>
                </span>
              </li>
            ))}
          </ul>
          {rolesPage.more}
        </section>
      ) : null}
    </div>
  )
}
