import { db, enqueueSync, getSettings } from './database'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { claimSyncMembership, cleanPassword, connectEmployeeCloud, createNegocio, ensureNegocio, fetchLoginProfile, getCloudIdentity, registerNegocioMember, signInCloud, signUpCloud, signUpInvitedUser, updateCloudPassword } from '../lib/cloudAuth'
import { pullCloudData, upsertCloudUser } from './cloudPull'
import { getNegocioId, newNegocioId, assertSameNegocio, resolveRemoteNegocio, stampLocalNegocio, ensureLocalNegocio, setNegocioId } from '../lib/negocio'
import { assertAdmin, assertAnyPermission, assertPermission, assertSignedIn } from '../lib/access'
import { productLabel } from '../lib/sizes'
import { adminPermissions, cleanAccessPin, effectivePermissions, hashPin, idleLockMinutes, newSalt, normalizePermissions, PERMISSIONS_VERSION, RESET_PERMISSION, pinHashNeedsUpgrade, verifyPin, type IdleLockMinutes } from '../lib/auth'
import { applyTax, effectiveTaxRate } from '../lib/tax'
import { roundMoney } from '../lib/money'
import { profitSummary, stockFinance } from '../lib/finance'
import { cleanCreditTerms, cleanGraceDays, CREDIT_FREQUENCIES, creditRules, creditTermsProblem, MAX_INSTALLMENTS, resolveCreditTerms } from '../lib/credit'
import type { CreditFrequency } from '../types'
import { defaultQuoteUnit, priceQuoteLine } from '../lib/pricing'
import type { FreightInfo, PaymentMethod, CreditRules, CapitalKind, AppUser, CreditTerms, DeliveryMode, CapitalMove, CreditPayment, Partner, Permission, PriceMode, Quote, SaleLine, ThemeMode, UserRole } from '../types'
import { checkout, cleanEmail } from './operations'
import { toStoredImage, type StoredImage } from '../lib/storedImage'

async function localPasswordMatches(user: AppUser | undefined, password: string): Promise<boolean> {
  if (!user) return false
  if (user.passwordHash && user.passwordSalt && await verifyPin(password, user.passwordSalt, user.passwordHash)) return true
  return Boolean(user.tempPassword && user.tempPassword === password)
}

async function repairLocalTempPassword(user: AppUser): Promise<AppUser> {
  if (!user.id || !user.debeCambiarPassword || !user.tempPassword) return user
  if (user.passwordHash && user.passwordSalt && await verifyPin(user.tempPassword, user.passwordSalt, user.passwordHash)) return user
  const passwordSalt = user.passwordSalt || newSalt()
  const passwordHash = await hashPin(user.tempPassword, passwordSalt)
  await db.users.update(user.id, { passwordSalt, passwordHash, syncStatus: 'pending', pendienteSincronizar: true })
  return { ...user, passwordSalt, passwordHash, syncStatus: 'pending', pendienteSincronizar: true }
}

async function pushUserCredentialsNow(userId: number, secrets?: { password?: string | null; pin?: string | null }): Promise<void> {
  if (!isSupabaseConfigured()) return
  if (!navigator.onLine && !window.ferreposDesktop) {
    throw new Error('Conéctate a internet para subir la contraseña y el PIN a la nube.')
  }
  const { holdUserCredentials } = await import('./credentialLock')
  holdUserCredentials(userId)
  const { pushUserRowNow } = await import('./sync')
  await pushUserRowNow(userId, secrets)
  const user = await db.users.get(userId)
  const stillQueued = await db.syncQueue.where('entity').equals('users').filter((item) => item.localId === userId).count()
  if (stillQueued > 0 || user?.syncStatus === 'pending' || user?.pendienteSincronizar) {
    throw new Error('La contraseña quedó en este dispositivo, pero no se subió a la nube. Sincroniza e inténtalo de nuevo.')
  }
}

const LOGIN_GUARD_KEY = 'ferrepos-login-guard'

function readLoginGuard(): { failures: number; lockedUntil: number } {
  try {
    const raw = sessionStorage.getItem(LOGIN_GUARD_KEY)
    if (!raw) return { failures: 0, lockedUntil: 0 }
    const parsed = JSON.parse(raw) as { failures?: number; lockedUntil?: number }
    return { failures: parsed.failures ?? 0, lockedUntil: parsed.lockedUntil ?? 0 }
  } catch {
    return { failures: 0, lockedUntil: 0 }
  }
}

function writeLoginGuard(failures: number, lockedUntil: number): void {
  sessionStorage.setItem(LOGIN_GUARD_KEY, JSON.stringify({ failures, lockedUntil }))
}

export async function loginWithPin(username: string, pin: string): Promise<AppUser> {
  const guard = readLoginGuard()
  if (guard.lockedUntil > Date.now()) {
    const seconds = Math.max(1, Math.ceil((guard.lockedUntil - Date.now()) / 1000))
    throw new Error(`Demasiados intentos. Espera ${seconds} segundos.`)
  }
  const user = await findLocalUserByLogin(username)
  if (!user || !user.active || user.needsLocalPin || !user.pinHash || user.deviceReady === false) {
    const failures = guard.failures + 1
    writeLoginGuard(failures, failures >= 5 ? Date.now() + Math.min(60_000, 5_000 * (failures - 4)) : 0)
    throw new Error('Usuario o PIN incorrecto.')
  }
  const cleanPin = pin.trim()
  const valid = await verifyPin(cleanPin, user.pinSalt, user.pinHash)
  if (!valid) {
    const failures = guard.failures + 1
    writeLoginGuard(failures, failures >= 5 ? Date.now() + Math.min(60_000, 5_000 * (failures - 4)) : 0)
    throw new Error('Usuario o PIN incorrecto.')
  }
  writeLoginGuard(0, 0)
  if (user.id && pinHashNeedsUpgrade(user.pinHash)) {
    const pinSalt = newSalt()
    const pinHash = await hashPin(cleanPin, pinSalt)
    const pinLength = cleanPin.length === 6 ? 6 : 4
    await db.users.update(user.id, { pinSalt, pinHash, pinLength })
    await rememberEmployeeCloudTicket({ ...user, pinSalt, pinHash, pinLength }, cleanPin)
    return { ...user, pinSalt, pinHash, pinLength }
  }
  if (user.id && user.pinLength !== cleanPin.length) {
    const pinLength = cleanPin.length === 6 ? 6 : 4
    await db.users.update(user.id, { pinLength })
    await rememberEmployeeCloudTicket({ ...user, pinLength }, cleanPin)
    return { ...user, pinLength }
  }
  await rememberEmployeeCloudTicket(user, cleanPin)
  return user
}

async function rememberEmployeeCloudTicket(user: AppUser, pin: string, password?: string): Promise<void> {
  if (user.role === 'admin') return
  const secret = (password || user.tempPassword || '').trim()
  const accessPin = (pin || user.accessPin || '').trim()
  if (!secret || !accessPin) return
  const { saveEmployeeTicket } = await import('../lib/employeeCloud')
  saveEmployeeTicket({
    identifier: (user.email || user.username).trim(),
    password: secret,
    pin: accessPin,
    negocioId: user.negocioId,
  })
}

async function finishLogin(user: AppUser, pin: string): Promise<AppUser> {
  writeLoginGuard(0, 0)
  await rememberEmployeeCloudTicket(user, pin)
  const pinLength = pin.length === 6 ? 6 : 4
  if (user.id && pinHashNeedsUpgrade(user.pinHash)) {
    const pinSalt = newSalt()
    const pinHash = await hashPin(pin, pinSalt)
    await db.users.update(user.id, { pinSalt, pinHash, pinLength })
    return { ...user, pinSalt, pinHash, pinLength }
  }
  if (user.id && user.pinLength !== pinLength) {
    await db.users.update(user.id, { pinLength })
    return { ...user, pinLength }
  }
  return user
}

function rejectLogin(message = 'PIN incorrecto.'): never {
  const guard = readLoginGuard()
  const failures = guard.failures + 1
  writeLoginGuard(failures, failures >= 5 ? Date.now() + Math.min(60_000, 5_000 * (failures - 4)) : 0)
  throw new Error(message)
}

function assertLoginOpen(): void {
  const guard = readLoginGuard()
  if (guard.lockedUntil > Date.now()) {
    const seconds = Math.max(1, Math.ceil((guard.lockedUntil - Date.now()) / 1000))
    throw new Error(`Demasiados intentos. Espera ${seconds} segundos.`)
  }
}

export async function loginWithUserId(userId: number, pin: string): Promise<AppUser> {
  assertLoginOpen()
  const user = await db.users.get(userId)
  const cleanPin = pin.trim()
  if (!user?.active || user.needsLocalPin || !user.pinHash || user.deviceReady === false || !(await verifyPin(cleanPin, user.pinSalt, user.pinHash))) {
    rejectLogin(user?.deviceReady === false ? 'Entra con tu usuario o correo, contraseña y PIN para activar este dispositivo.' : 'PIN incorrecto.')
  }
  return finishLogin(user, cleanPin)
}

export async function loginWithQuickPin(pin: string): Promise<AppUser> {
  assertLoginOpen()
  const cleanPin = pin.trim()
  const users = (await db.users.toArray()).filter((user) => user.active && user.pinHash && !user.needsLocalPin && user.deviceReady !== false)
  const matches: AppUser[] = []
  for (const user of users) {
    if (await verifyPin(cleanPin, user.pinSalt, user.pinHash)) matches.push(user)
  }
  if (matches.length === 1) return finishLogin(matches[0], cleanPin)
  if (matches.length > 1) throw new Error('Varios perfiles usan ese PIN. Toca tu tarjeta para entrar.')
  rejectLogin()
}

export async function unlockWithPin(userId: number, pin: string): Promise<AppUser> {
  return loginWithUserId(userId, pin)
}

export async function createInitialAdmin(input: { name: string; username: string; phone: string; email: string; pin: string; password: string; confirmPassword: string }): Promise<AppUser> {
  if ((await db.users.filter((user) => Boolean(user.pinHash) && !user.needsLocalPin).count()) > 0) {
    throw new Error('Este dispositivo ya tiene una cuenta. Inicia sesión.')
  }
  const name = input.name.trim()
  const username = input.username.trim().toLowerCase()
  const phone = input.phone.trim()
  const email = cleanEmail(input.email)
  const pin = cleanAccessPin(input.pin)
  const password = cleanPassword(input.password, input.confirmPassword)
  if (!name) throw new Error('Escribe tu nombre completo.')
  if (!username) throw new Error('Elige un nombre de usuario.')
  if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new Error('El usuario debe tener 3 a 32 caracteres: letras, números, punto, guion o guion bajo.')
  if (!phone) throw new Error('Escribe tu número de celular.')
  if (!email) throw new Error('Escribe un correo para recuperar el acceso.')
  let negocioId = newNegocioId()
  if (isSupabaseConfigured()) {
    if (!navigator.onLine) throw new Error('Conéctate a internet para crear la cuenta y poder entrar desde otros dispositivos.')
    await signUpCloud({ email, password, username, name, phone })
    await claimSyncMembership()
    await createNegocio(negocioId, name)
    const ensured = await ensureNegocio()
    if (ensured && ensured === negocioId) negocioId = ensured
    else if (ensured && !negocioId) negocioId = ensured
    await registerNegocioMember(negocioId, email)
  }
  await stampLocalNegocio(negocioId)
  const settings = await getSettings()
  await db.settings.put({ ...settings, negocioId })
  const pinSalt = newSalt()
  const passwordSalt = newSalt()
  const id = await db.users.add({
    name,
    username,
    phone,
    email,
    pinSalt,
    pinHash: await hashPin(pin, pinSalt),
    pinLength: pin.length === 6 ? 6 : 4,
    passwordSalt,
    passwordHash: await hashPin(password, passwordSalt),
    debeCambiarPassword: false,
    deviceReady: true,
    needsLocalPin: false,
    negocioId,
    pendienteSincronizar: true,
    role: 'admin',
    primaryAdmin: true,
    idleLockMinutes: 0,
    permissions: adminPermissions(true),
    permissionsVersion: PERMISSIONS_VERSION,
    active: true,
    createdAt: Date.now(),
    syncStatus: 'pending',
  })
  await enqueueSync('users', id, 'upsert')
  if (isSupabaseConfigured() && navigator.onLine) {
    const { pushNewAdminProfile, formatSyncError } = await import('./sync')
    try {
      await pushNewAdminProfile(id)
    } catch (error) {
      throw new Error(`La cuenta se creó en este dispositivo, pero no se pudo subir a Supabase: ${formatSyncError(error)}`)
    }
  }
  const user = await db.users.get(id)
  if (!user) throw new Error('No se pudo crear la cuenta de administrador.')
  return user
}

export async function findLocalUserByEmail(email: string): Promise<AppUser | undefined> {
  const clean = cleanEmail(email)?.toLowerCase()
  if (!clean) return undefined
  const users = await db.users.filter((user) => user.active && (user.email ?? '').toLowerCase() === clean).toArray()
  return users.sort((a, b) => Number(Boolean(b.primaryAdmin)) - Number(Boolean(a.primaryAdmin)))[0]
}

export async function findLocalUserByLogin(login: string): Promise<AppUser | undefined> {
  const clean = login.trim().toLowerCase()
  if (!clean) return undefined
  if (clean.includes('@')) return findLocalUserByEmail(clean)
  const compact = clean.replace(/\s+/g, '')
  const users = await db.users.filter((user) => {
    const username = (user.username ?? '').trim().toLowerCase()
    return username === clean || username.replace(/\s+/g, '') === compact
  }).toArray()
  return users.sort((a, b) => Number(Boolean(b.primaryAdmin)) - Number(Boolean(a.primaryAdmin)))[0]
}

export async function prepareCloudAccess(email: string): Promise<{ email: string; user?: AppUser; needsPinSetup: boolean }> {
  const clean = cleanEmail(email) ?? email.trim().toLowerCase()
  await claimSyncMembership()
  const localReady = (await db.users.filter((user) => Boolean(user.pinHash) && !user.needsLocalPin).count()) > 0
  if (!localReady) await pullCloudData()
  const local = (await findLocalUserByEmail(clean)) ?? (await findLocalUserByLogin(clean))
  if (local?.pinHash && !local.needsLocalPin) return { email: clean, user: local, needsPinSetup: false }
  if (local) return { email: clean, user: local, needsPinSetup: true }
  if (localReady) {
    throw new Error('Ese correo no coincide con un perfil de este dispositivo. Entra con tu PIN o pide al administrador.')
  }
  return { email: clean, needsPinSetup: true }
}

export async function activateDeviceAccess(input: { email: string; pin: string; confirm: string; name?: string; username?: string; phone?: string }): Promise<AppUser> {
  const pin = cleanAccessPin(input.pin)
  if (pin !== cleanAccessPin(input.confirm)) throw new Error('La confirmación no coincide con el PIN.')
  const email = cleanEmail(input.email) ?? input.email.trim().toLowerCase()
  const identity = await getCloudIdentity()
  const hint = await cloudProfileHint(email)
  let user = (await findLocalUserByEmail(email)) ?? (hint.username ? await db.users.where('username').equals(hint.username).first() : undefined)
  const pinSalt = newSalt()
  const pinHash = await hashPin(pin, pinSalt)
  const pinLength = pin.length === 6 ? 6 : 4
  if (user?.id) {
    await db.users.update(user.id, { pinSalt, pinHash, pinLength, needsLocalPin: false, email: user.email || email, active: true })
    const next = await db.users.get(user.id)
    if (!next) throw new Error('No se pudo activar el PIN de este dispositivo.')
    return next
  }
  const name = (input.name || hint.name || identity?.name || '').trim()
  let username = (input.username || hint.username || identity?.username || '').trim().toLowerCase()
  if (!username) username = (email.split('@')[0] ?? 'cuenta').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32)
  if (username.length < 3) username = 'cuenta'
  if (!name) throw new Error('Escribe tu nombre para activar este dispositivo.')
  const phone = (input.phone || hint.phone || identity?.phone || '').trim()
  const id = await db.users.add({
    name,
    username,
    phone: phone || undefined,
    email,
    pinSalt,
    pinHash,
    pinLength,
    needsLocalPin: false,
    role: 'admin',
    primaryAdmin: true,
    idleLockMinutes: 0,
    permissions: adminPermissions(true),
    permissionsVersion: PERMISSIONS_VERSION,
    active: true,
    createdAt: Date.now(),
    syncStatus: 'pending',
  })
  await enqueueSync('users', id, 'upsert')
  const created = await db.users.get(id)
  if (!created) throw new Error('No se pudo activar el acceso en este dispositivo.')
  return created
}

export async function loginWithCloudEmail(email: string): Promise<AppUser> {
  const prepared = await prepareCloudAccess(email)
  if (prepared.user && !prepared.needsPinSetup) return prepared.user
  throw new Error('NEED_DEVICE_PIN')
}

export async function cloudProfileHint(email: string): Promise<{ name: string; username: string; phone: string }> {
  const clean = cleanEmail(email) ?? email.trim()
  const identity = await getCloudIdentity()
  let name = identity?.name ?? ''
  let username = (identity?.username || clean.split('@')[0] || 'cuenta').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 32)
  let phone = identity?.phone ?? ''
  if (username.length < 3) username = 'cuenta'
  const supabase = getSupabase()
  if (!supabase) return { name, username, phone }
  const { data } = await supabase.from('users').select('name, username, phone, email').eq('email', clean).limit(1)
  const remote = data?.[0] as { name?: string; username?: string; phone?: string } | undefined
  if (remote?.name) name = remote.name
  if (remote?.username && /^[a-z0-9._-]{3,32}$/.test(remote.username)) username = remote.username
  if (remote?.phone) phone = remote.phone
  return { name, username, phone }
}

export async function primaryAdminId(): Promise<number | undefined> {
  const marked = await db.users.filter((user) => Boolean(user.primaryAdmin)).first()
  if (marked?.id) return marked.id
  const admins = await db.users.where('role').equals('admin').toArray()
  return admins.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))[0]?.id
}

export interface ContactInfo {
  phone?: string
  address?: string
  email?: string
  emailNotifications?: boolean
}

function cleanContact(input: ContactInfo): ContactInfo {
  const email = cleanEmail(input.email)
  if (input.emailNotifications && !email) throw new Error('Agrega un correo para activar las notificaciones.')
  return {
    phone: input.phone?.trim() || undefined,
    address: input.address?.trim() || undefined,
    email,
    emailNotifications: Boolean(input.emailNotifications && email),
  }
}

async function guardReset(actor: AppUser, next: Permission[], previous: Permission[]): Promise<Permission[]> {
  const had = previous.includes(RESET_PERMISSION)
  const wants = next.includes(RESET_PERMISSION)
  if (had === wants || actor.id === (await primaryAdminId())) return next
  if (wants) throw new Error('Solo el administrador principal puede conceder el permiso para vaciar o reiniciar el sistema.')
  return [...next, RESET_PERMISSION]
}

export async function saveUser(input: ContactInfo & {
  extraRoleIds?: number[]
  id?: number
  name: string
  username: string
  pin?: string
  password?: string
  mustChangePassword?: boolean
  role: UserRole
  roleId?: number
  permissions: Permission[]
  active: boolean
}): Promise<number> {
  const actor = assertPermission('users')
  assertPermission(input.id ? 'adminEdit' : 'adminCreate')
  if (input.role !== 'employee') assertAdmin()
  const name = input.name.trim()
  const username = input.id ? '' : input.username.trim().toLowerCase()
  if (!name || (!input.id && !username)) throw new Error('Nombre y usuario son obligatorios.')
  if (!input.id && !cleanEmail(input.email)) throw new Error('El correo electrónico es obligatorio.')
  if (!input.id && !input.password?.trim()) throw new Error('Escribe o genera una contraseña para el usuario.')
  if (!input.id) {
    const duplicate = await db.users.where('username').equals(username).first()
    if (duplicate) throw new Error('Ese usuario ya existe.')
  }
  const role = input.roleId ? await db.roles.get(input.roleId) : undefined
  const permissions = role ? effectivePermissions(role) : input.permissions
  const contact = input.phone !== undefined || input.email !== undefined || input.address !== undefined ? cleanContact(input) : {}
  const extra = input.extraRoleIds !== undefined && actor.role === 'admin'
    ? { extraRoleIds: input.role === 'admin' ? undefined : input.extraRoleIds.filter((id) => id !== input.roleId) }
    : {}
  if (extra.extraRoleIds?.length && actor.id !== (await primaryAdminId())) {
    const before = input.id ? (await db.users.get(input.id))?.extraRoleIds ?? [] : []
    for (const roleId of extra.extraRoleIds) {
      if (before.includes(roleId)) continue
      const added = await db.roles.get(roleId)
      if (added && effectivePermissions(added).includes(RESET_PERMISSION)) await guardReset(actor, [RESET_PERMISSION], [])
    }
  }

  if (input.id) {
    const current = await db.users.get(input.id)
    if (!current) throw new Error('El usuario ya no existe.')
    if (current.role === 'admin') assertAdmin()
    const primaryId = await primaryAdminId()
    if (current.id === primaryId && actor.id !== primaryId) {
      throw new Error('El administrador principal no se puede editar desde otro usuario.')
    }
    if (current.id === primaryId && (input.role !== 'admin' || !input.active)) {
      throw new Error('El administrador principal no se puede desactivar ni cambiar de rol.')
    }
    const next: AppUser = {
      ...current,
      ...contact,
      ...extra,
      name,
      username: current.username,
      role: current.id === primaryId ? 'admin' : input.role,
      roleId: input.role === 'admin' ? undefined : input.roleId,
      roleName: input.role === 'admin' ? undefined : role?.name,
      permissions: normalizePermissions(current.id === primaryId ? 'admin' : input.role, current.id === primaryId ? [...permissions, RESET_PERMISSION] : await guardReset(actor, permissions, effectivePermissions(current))),
      permissionsVersion: PERMISSIONS_VERSION,
      active: current.id === primaryId ? true : input.active,
    }
    if (input.pin?.trim()) {
      const pin = cleanAccessPin(input.pin)
      next.pinSalt = newSalt()
      next.pinHash = await hashPin(pin, next.pinSalt)
      next.pinLength = pin.length === 6 ? 6 : 4
      next.accessPin = pin
      next.pendienteSecretos = true
    }
    if (input.password?.trim()) {
      const password = cleanPassword(input.password)
      next.passwordSalt = newSalt()
      next.passwordHash = await hashPin(password, next.passwordSalt)
      next.tempPassword = password
      next.debeCambiarPassword = false
      next.pendienteSecretos = true
    }
    if (current.role === 'admin' && (input.role !== 'admin' || !input.active)) {
      const admins = await db.users.filter((user) => user.role === 'admin' && user.active).count()
      if (admins <= 1) throw new Error('Debe quedar al menos un administrador activo.')
    }
    await db.users.put({ ...next, photo: await toStoredImage(next.photo), syncStatus: 'pending', pendienteSincronizar: true })
    try {
      if (input.password?.trim() || input.pin?.trim()) {
        await pushUserCredentialsNow(input.id, {
          pin: input.pin?.trim() || undefined,
          password: input.password?.trim() || undefined,
        })
      } else {
        const { pushUserRowNow } = await import('./sync')
        await pushUserRowNow(input.id)
      }
    } catch (error) {
      await enqueueSync('users', input.id, 'upsert')
      throw error
    }
    return input.id
  }

  const pin = cleanAccessPin(input.pin ?? '')
  const password = cleanPassword(input.password ?? '')
  const email = cleanEmail(input.email)
  if (!email) throw new Error('El correo electrónico es obligatorio.')
  if (isSupabaseConfigured()) {
    if (!navigator.onLine) throw new Error('Conéctate a internet para crear el usuario y enviarle el acceso.')
    await signUpInvitedUser({ email, password, username, name, phone: contact.phone })
  }
  const negocioId = actor.negocioId || (await getNegocioId()) || (await ensureLocalNegocio())
  if (!negocioId) throw new Error('No se encontró el negocio de este administrador.')
  const pinSalt = newSalt()
  const passwordSalt = newSalt()
  const id = await db.users.add({
    ...contact,
    ...extra,
    name,
    username,
    email,
    pinSalt,
    pinHash: await hashPin(pin, pinSalt),
    pinLength: pin.length === 6 ? 6 : 4,
    accessPin: pin,
    passwordSalt,
    passwordHash: await hashPin(password, passwordSalt),
    tempPassword: password,
    debeCambiarPassword: false,
    deviceReady: false,
    pendienteSecretos: true,
    negocioId,
    pendienteSincronizar: true,
    idleLockMinutes: 0,
    role: input.role,
    roleId: input.role === 'admin' ? undefined : input.roleId,
    roleName: input.role === 'admin' ? undefined : role?.name,
    permissions: normalizePermissions(input.role, await guardReset(actor, permissions, [])),
    permissionsVersion: PERMISSIONS_VERSION,
    active: input.active,
    createdAt: Date.now(),
    syncStatus: 'pending',
  })
  try {
    await pushUserCredentialsNow(id, { password, pin })
  } catch (error) {
    await enqueueSync('users', id, 'upsert')
    throw error
  }
  return id
}

async function refreshCloudLoginInBackground(login: string, password: string, pin: string): Promise<void> {
  if (!navigator.onLine && !window.ferreposDesktop) return
  try {
    let email = ''
    let profile: Record<string, unknown> | undefined
    try {
      email = await signInCloud(login, password)
      profile = await fetchLoginProfile(email, login)
    } catch {
      profile = await connectEmployeeCloud(login, password, pin)
      email = (typeof profile.email === 'string' && profile.email) || login
    }
    try {
      await claimSyncMembership()
    } catch {
      // El perfil local ya permitió entrar; la membresía se reintenta en la siguiente sincronización.
    }
    if (!profile) profile = await fetchLoginProfile(email, login)
    if (profile) await upsertCloudUser(profile)
    const remoteNegocio = (typeof profile?.negocio_id === 'string' && profile.negocio_id) || (email ? await resolveRemoteNegocio(email) : undefined)
    if (remoteNegocio) {
      await assertSameNegocio(remoteNegocio)
      await setNegocioId(remoteNegocio)
    }
    const { syncNow } = await import('./sync')
    await syncNow()
  } catch {
    // La sesión local ya está abierta; la nube se actualiza en el siguiente intento.
  }
}

export async function loginWithPasswordAndPin(input: { login: string; password: string; pin: string }): Promise<AppUser> {
  assertLoginOpen()
  const login = input.login.trim()
  const password = input.password.trim()
  const pin = cleanAccessPin(input.pin)
  if (!login || !password) throw new Error('Escribe tu usuario o correo, la contraseña y el PIN.')
  let local = await findLocalUserByLogin(login)
  let cloudOk = false
  let employeeVerified = false
  if (local?.id && local.active && !local.debeCambiarPassword) {
    const passwordOk = await localPasswordMatches(local, password)
    const pinOk = Boolean(local.pinHash && await verifyPin(pin.trim(), local.pinSalt, local.pinHash))
    if (passwordOk && pinOk) {
      await ensureLocalNegocio()
      const negocioId = local.negocioId || (await getNegocioId())
      await db.users.update(local.id, { deviceReady: true, negocioId, needsLocalPin: false })
      local = { ...local, deviceReady: true, negocioId, needsLocalPin: false }
      await rememberEmployeeCloudTicket(local, pin, password)
      if (isSupabaseConfigured()) void refreshCloudLoginInBackground(login, password, pin)
      return finishLogin(local, pin)
    }
  }
  if (isSupabaseConfigured() && (navigator.onLine || Boolean(window.ferreposDesktop))) {
    try {
      let email = ''
      let profile: Record<string, unknown> | undefined
      try {
        email = await signInCloud(login, password, local?.email)
        profile = await fetchLoginProfile(email, login)
      } catch {
        profile = await connectEmployeeCloud(login, password, pin)
        employeeVerified = true
        email = (typeof profile.email === 'string' && profile.email) || local?.email || login
      }
      cloudOk = true
      try {
        await claimSyncMembership()
      } catch {
        // El perfil SECURITY DEFINER puede resolver el negocio aunque falle el claim antiguo.
      }
      if (!profile) profile = await fetchLoginProfile(email, login)
      if (profile) await upsertCloudUser(profile)
      const remoteNegocio = (typeof profile?.negocio_id === 'string' && profile.negocio_id) || (await resolveRemoteNegocio(email))
      if (remoteNegocio) {
        await assertSameNegocio(remoteNegocio)
        await setNegocioId(remoteNegocio)
      } else {
        await ensureLocalNegocio()
      }
      try {
        await pullCloudData()
      } catch (error) {
        const { formatSyncError } = await import('./sync')
        throw new Error(`La cuenta entró a la nube, pero no se pudieron descargar los datos del negocio: ${formatSyncError(error)}`)
      }
      local = (await findLocalUserByEmail(email)) ?? (await findLocalUserByLogin(login)) ?? local
      if (local?.id && profile) {
        const extra = profile.extra_data && typeof profile.extra_data === 'object' && !Array.isArray(profile.extra_data)
          ? profile.extra_data as Record<string, unknown>
          : {}
        const patch: Partial<AppUser> = {}
        const pickSecret = (column: unknown, extraValue: unknown) => {
          const col = typeof column === 'string' ? column : ''
          const ext = typeof extraValue === 'string' ? extraValue : ''
          if (col && ext && col !== ext) return ext
          return ext || col
        }
        const pinHash = pickSecret(profile.pin_hash, extra.pin_hash)
        const pinSalt = pickSecret(profile.pin_salt, extra.pin_salt)
        const passwordHash = pickSecret(profile.password_hash, extra.password_hash)
        const passwordSalt = pickSecret(profile.password_salt, extra.password_salt)
        if (passwordHash) patch.passwordHash = passwordHash
        if (passwordSalt) patch.passwordSalt = passwordSalt
        if (pinHash) patch.pinHash = pinHash
        if (pinSalt) patch.pinSalt = pinSalt
        patch.debeCambiarPassword = false
        if (Object.keys(patch).length) {
          await db.users.update(local.id, patch)
          local = { ...local, ...patch }
        }
      }
      if (local?.id && remoteNegocio && local.negocioId !== remoteNegocio) {
        await db.users.update(local.id, { negocioId: remoteNegocio })
        local = { ...local, negocioId: remoteNegocio }
      }
    } catch (error) {
      const localPasswordOk = await localPasswordMatches(local, password)
      if (!localPasswordOk) throw error
      await ensureLocalNegocio()
    }
  } else {
    await ensureLocalNegocio()
  }
  if (local?.id && local.debeCambiarPassword && local.tempPassword === password) {
    const repaired = await repairLocalTempPassword(local)
    local = repaired
  }
  const localPasswordOk = await localPasswordMatches(local, password)
  if (!cloudOk && !localPasswordOk) rejectLogin('Usuario, contraseña o PIN incorrecto.')
  if (!local?.active || !local.id) {
    throw new Error(cloudOk ? 'La cuenta entró a la nube, pero no se pudo descargar el perfil de este negocio. Actualiza el esquema de Supabase e inténtalo de nuevo.' : 'Usuario, contraseña o PIN incorrecto.')
  }
  if (!employeeVerified && !(await localPasswordMatches(local, password))) {
    rejectLogin(cloudOk ? 'La contraseña no coincide. Pide al administrador que la restablezca en Usuarios y permisos.' : 'Usuario, contraseña o PIN incorrecto.')
  }
  if (!employeeVerified && (!local.pinHash || !(await verifyPin(pin.trim(), local.pinSalt, local.pinHash)))) {
    rejectLogin('El PIN no coincide. Pide al administrador que lo restablezca en Usuarios y permisos.')
  }
  if (!local.passwordHash) {
    const passwordSalt = newSalt()
    const passwordHash = await hashPin(password, passwordSalt)
    await db.users.update(local.id, { passwordSalt, passwordHash })
    local = { ...local, passwordSalt, passwordHash }
  }
  const negocioId = local.negocioId || (await getNegocioId())
  if (local.id) {
    await db.users.update(local.id, { deviceReady: true, negocioId, needsLocalPin: false })
    local = { ...local, deviceReady: true, negocioId, needsLocalPin: false }
  }
  await rememberEmployeeCloudTicket(local, pin, password)
  return finishLogin(local, pin)
}

async function confirmCloudPasswordHash(password: string, remote: Record<string, unknown>): Promise<string> {
  const remoteHash = typeof remote.password_hash === 'string' ? remote.password_hash : ''
  const { isBcryptHash } = await import('../lib/auth')
  if (!isBcryptHash(remoteHash) || !(await verifyPin(password, 'bcrypt', remoteHash))) {
    throw new Error('La nube no confirmó la contraseña nueva.')
  }
  return remoteHash
}

export async function changeOwnPassword(input: { currentPassword: string; password: string; confirm: string }): Promise<void> {
  const actor = assertSignedIn()
  const current = actor.id ? await db.users.get(actor.id) : undefined
  if (!current?.id) throw new Error('Tu usuario ya no existe.')
  const currentPassword = input.currentPassword.trim()
  if (!currentPassword) throw new Error('Escribe tu contraseña actual.')
  const clean = cleanPassword(input.password, input.confirm)
  if (clean === currentPassword) throw new Error('La nueva contraseña debe ser distinta a la actual.')
  const localOk = await localPasswordMatches(current, currentPassword)
  if (!localOk && !(isSupabaseConfigured() && (navigator.onLine || Boolean(window.ferreposDesktop)))) {
    throw new Error('La contraseña actual no coincide.')
  }
  if (isSupabaseConfigured()) {
    if (!navigator.onLine && !window.ferreposDesktop) {
      throw new Error('Conéctate a internet para guardar la nueva contraseña en la nube.')
    }
    const { changeOwnEmployeePassword } = await import('../lib/cloudAuth')
    const { readEmployeeTicket, updateEmployeeTicketPassword } = await import('../lib/employeeCloud')
    const ticket = readEmployeeTicket()
    const remote = await changeOwnEmployeePassword({
      identifier: current.email || current.username,
      password: currentPassword,
      pin: ticket?.pin || current.accessPin || '',
      newPassword: clean,
    })
    const remoteHash = await confirmCloudPasswordHash(clean, remote)
    await db.users.update(current.id, {
      passwordHash: remoteHash,
      passwordSalt: 'bcrypt',
      tempPassword: clean,
      debeCambiarPassword: false,
      syncStatus: 'synced',
      pendienteSincronizar: false,
    })
    if (ticket) updateEmployeeTicketPassword(clean)
    void updateCloudPassword(clean).catch(() => undefined)
    return
  }
  if (!localOk) throw new Error('La contraseña actual no coincide.')
  const passwordSalt = newSalt()
  await db.users.update(current.id, {
    passwordSalt,
    passwordHash: await hashPin(clean, passwordSalt),
    tempPassword: clean,
    debeCambiarPassword: false,
    syncStatus: 'pending',
    pendienteSincronizar: true,
  })
}

export async function completePasswordChange(userId: number, password: string, confirm: string): Promise<AppUser> {
  const user = await db.users.get(userId)
  if (!user?.id) throw new Error('Tu usuario ya no existe.')
  const { readEmployeeTicket } = await import('../lib/employeeCloud')
  const ticket = readEmployeeTicket()
  await changeOwnPassword({
    currentPassword: ticket?.password || user.tempPassword || '',
    password,
    confirm,
  })
  const next = await db.users.get(user.id)
  if (!next) throw new Error('No se pudo guardar la nueva contraseña.')
  return next
}

export async function deleteUser(id: number): Promise<void> {
  const actor = assertPermission('users')
  assertPermission('adminDelete')
  const current = await db.users.get(id)
  if (!current) return
  if (current.role === 'admin') assertAdmin()
  if (current.id === (await primaryAdminId()) || current.primaryAdmin) {
    throw new Error('El administrador principal no se puede borrar.')
  }
  if (actor.id === id) throw new Error('No puedes borrar tu propio usuario.')
  await db.users.delete(id)
  await enqueueSync('users', id, 'delete')
}

export async function updateOwnProfile(input: { name: string; currentPin: string; newPin?: string }): Promise<void> {
  const actor = assertSignedIn()
  const current = actor.id ? await db.users.get(actor.id) : undefined
  if (!current?.id) throw new Error('Tu usuario ya no existe.')
  const valid = await verifyPin(input.currentPin.trim(), current.pinSalt, current.pinHash)
  if (!valid) throw new Error('El PIN actual no es correcto.')
  const name = input.name.trim()
  if (!name) throw new Error('El nombre es obligatorio.')
  const next: Partial<AppUser> = { name }
  if (input.newPin?.trim()) {
    const pin = cleanAccessPin(input.newPin)
    next.pinSalt = newSalt()
    next.pinHash = await hashPin(pin, next.pinSalt)
    next.pinLength = pin.length === 6 ? 6 : 4
    next.accessPin = pin
  }
  await db.users.update(current.id, next)
  if (input.newPin?.trim()) {
    const pin = cleanAccessPin(input.newPin)
    if (isSupabaseConfigured()) {
      if (!navigator.onLine && !window.ferreposDesktop) {
        throw new Error('Conéctate a internet para guardar el PIN nuevo en la nube.')
      }
      const { changeOwnEmployeePin } = await import('../lib/cloudAuth')
      const { readEmployeeTicket, updateEmployeeTicketPin } = await import('../lib/employeeCloud')
      const ticket = readEmployeeTicket()
      const password = ticket?.password || current.tempPassword || ''
      if (!password) throw new Error('Vuelve a iniciar sesión para guardar el PIN nuevo en la nube.')
      const remote = await changeOwnEmployeePin({
        identifier: current.email || current.username,
        password,
        pin: input.currentPin.trim(),
        newPin: pin,
      })
      const remotePinHash = typeof remote.pin_hash === 'string' ? remote.pin_hash : ''
      const { isBcryptHash } = await import('../lib/auth')
      if (!isBcryptHash(remotePinHash) || !(await verifyPin(pin, 'bcrypt', remotePinHash))) {
        throw new Error('La nube no confirmó el PIN nuevo.')
      }
      await db.users.update(current.id, {
        pinHash: remotePinHash,
        pinSalt: 'bcrypt',
        accessPin: pin,
        syncStatus: 'synced',
        pendienteSincronizar: false,
      })
      if (ticket) updateEmployeeTicketPin(pin)
      return
    }
    await enqueueSync('users', current.id, 'upsert')
  }
}

export async function updateOwnPreferences(input: { photo?: StoredImage | null; theme?: ThemeMode | null; contact?: ContactInfo; name?: string; idleLockMinutes?: IdleLockMinutes }): Promise<void> {
  const actor = assertSignedIn()
  if (!actor.id) throw new Error('Tu usuario ya no existe.')
  const next: Partial<AppUser> = input.contact ? { ...cleanContact(input.contact) } : {}
  if (input.name !== undefined) {
    if (!input.name.trim()) throw new Error('El nombre es obligatorio.')
    next.name = input.name.trim()
  }
  if (input.photo !== undefined) next.photo = input.photo ? await toStoredImage(input.photo) : undefined
  if (input.theme !== undefined) {
    next.theme = input.theme ?? undefined
    const { writeStoredTheme } = await import('../lib/palette')
    writeStoredTheme(actor.id, input.theme)
  }
  if (input.idleLockMinutes !== undefined) next.idleLockMinutes = idleLockMinutes(input.idleLockMinutes)
  await db.users.update(actor.id, next)
  if (input.contact || input.name !== undefined || input.theme !== undefined || input.photo !== undefined || input.idleLockMinutes !== undefined) {
    await enqueueSync('users', actor.id, 'upsert')
  }
}

export async function resetUserPassword(
  id: number,
  hooks?: { onLocalSaved?: (password: string) => void | Promise<void> },
): Promise<{ password: string; emailed: boolean }> {
  assertAdmin()
  const current = await db.users.get(id)
  if (!current?.id) throw new Error('El usuario ya no existe.')
  if (current.primaryAdmin || current.id === (await primaryAdminId())) {
    throw new Error('La contraseña del administrador principal se cambia desde su propia cuenta.')
  }
  const { generateTempPassword } = await import('../lib/cloudAuth')
  const { holdUserCredentials } = await import('./credentialLock')
  const password = generateTempPassword()
  const passwordSalt = newSalt()
  holdUserCredentials(current.id)
  await db.users.update(current.id, {
    passwordSalt,
    passwordHash: await hashPin(password, passwordSalt),
    tempPassword: password,
    debeCambiarPassword: false,
    pendienteSecretos: true,
    syncStatus: 'pending',
    pendienteSincronizar: true,
  })
  await hooks?.onLocalSaved?.(password)
  try {
    await pushUserCredentialsNow(current.id, { password, pin: current.accessPin })
  } catch (error) {
    await enqueueSync('users', current.id, 'upsert')
    throw error
  }
  let emailed = false
  if (current.email) {
    try {
      const { sendTemporaryPassword } = await import('./mail')
      await sendTemporaryPassword(current.email, current.username, password)
      emailed = true
    } catch {
      emailed = false
    }
  }
  return { password, emailed }
}

export async function recoverPasswordWithCode(input: { login: string; code: string; password: string; confirm: string; challenge: { nonce: string; expires: number; to: string; signature: string } }): Promise<void> {
  const { verifyMailChallenge } = await import('./mail')
  await verifyMailChallenge(input.challenge, input.code.trim())
  const clean = cleanPassword(input.password, input.confirm)
  const email = input.challenge.to.trim().toLowerCase()
  let remoteHash = ''
  if (isSupabaseConfigured()) {
    if (!navigator.onLine && !window.ferreposDesktop) {
      throw new Error('Conéctate a internet para guardar la nueva contraseña en la nube.')
    }
    const { resetPasswordWithCode } = await import('../lib/cloudAuth')
    const remote = await resetPasswordWithCode(email, input.code.trim(), clean)
    remoteHash = await confirmCloudPasswordHash(clean, remote)
  }
  const local = (await findLocalUserByLogin(input.login)) ?? (await findLocalUserByEmail(email))
  if (!local?.id) {
    if (!remoteHash) throw new Error('No encontramos esa cuenta en este dispositivo.')
    return
  }
  const passwordSalt = remoteHash ? 'bcrypt' : newSalt()
  await db.users.put({
    ...local,
    passwordSalt,
    passwordHash: remoteHash || await hashPin(clean, passwordSalt),
    tempPassword: clean,
    debeCambiarPassword: false,
    syncStatus: remoteHash ? 'synced' : 'pending',
    pendienteSincronizar: !remoteHash,
  })
}

export async function resetUserPin(id: number, newPin: string): Promise<void> {
  assertAdmin()
  const current = await db.users.get(id)
  if (!current?.id) throw new Error('El usuario ya no existe.')
  if (current.primaryAdmin || current.id === (await primaryAdminId())) {
    throw new Error('El PIN del administrador principal solo se cambia desde su propia cuenta.')
  }
  const pin = cleanAccessPin(newPin)
  const pinSalt = newSalt()
  await db.users.update(current.id, {
    pinSalt,
    pinHash: await hashPin(pin, pinSalt),
    pinLength: pin.length === 6 ? 6 : 4,
    accessPin: pin,
    pendienteSecretos: true,
    syncStatus: 'pending',
    pendienteSincronizar: true,
  })
  try {
    await pushUserCredentialsNow(current.id, { pin, password: current.tempPassword })
  } catch (error) {
    await enqueueSync('users', current.id, 'upsert')
    throw error
  }
}

export async function saveRole(input: { id?: number; name: string; permissions: Permission[] }): Promise<number> {
  const actor = assertAdmin()
  const name = input.name.trim()
  if (!name) throw new Error('El nombre del subrol es obligatorio.')
  const previous = input.id ? await db.roles.get(input.id) : undefined
  const permissions = normalizePermissions('employee', await guardReset(actor, input.permissions, previous ? effectivePermissions(previous) : []))
  const record = { name, permissions, permissionsVersion: PERMISSIONS_VERSION, updatedAt: Date.now() }
  let id = input.id
  if (id) await db.roles.update(id, record)
  else id = await db.roles.add(record)
  const users = await db.users.where('roleId').equals(id).toArray()
  for (const user of users) {
    if (user.id) await db.users.update(user.id, { roleName: name, permissions, permissionsVersion: PERMISSIONS_VERSION })
  }
  return id
}

export async function setCreditSelling(target: { roleId?: number; userId?: number }, allowed: boolean): Promise<void> {
  assertAdmin()
  const next = (list: Permission[]) => {
    const rest = list.filter((permission) => permission !== 'posCredit')
    return allowed ? [...rest, 'posCredit' as const] : rest
  }
  if (target.roleId) {
    const role = await db.roles.get(target.roleId)
    if (!role) throw new Error('El rol ya no existe.')
    const list = effectivePermissions(role)
    if (allowed && !list.includes('pos')) throw new Error(`${role.name} no tiene acceso al Punto de Venta.`)
    await saveRole({ id: role.id, name: role.name, permissions: next(list) })
    return
  }
  const user = target.userId ? await db.users.get(target.userId) : undefined
  if (!user?.id || user.role === 'admin' || user.roleId) throw new Error('El usuario ya no está disponible.')
  const list = effectivePermissions(user)
  if (allowed && !list.includes('pos')) throw new Error(`${user.name} no tiene acceso al Punto de Venta.`)
  await db.users.update(user.id, { permissions: normalizePermissions('employee', next(list)), permissionsVersion: PERMISSIONS_VERSION, syncStatus: 'pending' })
  await enqueueSync('users', user.id, 'upsert')
}

export async function deleteRole(id: number): Promise<void> {
  assertAdmin()
  const used = await db.users.where('roleId').equals(id).count()
  if (used > 0) throw new Error('Hay empleados con este subrol. Cámbialos antes de borrarlo.')
  await db.roles.delete(id)
  for (const user of await db.users.filter((item) => Boolean(item.extraRoleIds?.includes(id))).toArray()) {
    if (user.id) await db.users.update(user.id, { extraRoleIds: user.extraRoleIds?.filter((item) => item !== id) })
  }
}

export async function saveCapitalMove(input: { partnerId: number; amount: number; note?: string; createdAt?: number; kind?: CapitalKind; purpose?: string }): Promise<number> {
  assertAdmin()
  const partner = await db.partners.get(input.partnerId)
  if (!partner?.id) throw new Error('Elige un socio.')
  if (input.amount <= 0) throw new Error('El aporte debe ser mayor a cero.')
  const move: CapitalMove = {
    partnerId: partner.id,
    partnerName: partner.name,
    amount: roundMoney(input.amount),
    note: input.note?.trim() || undefined,
    kind: input.kind ?? 'merchandise',
    purpose: input.purpose?.trim() || undefined,
    createdAt: input.createdAt ?? Date.now(),
    syncStatus: 'pending',
  }
  return db.capitalMoves.add(move)
}

export async function recordProfitPayout(input: { from: string; to: string; rows: { partnerId: number; amount: number }[] }): Promise<number> {
  assertAdmin()
  const rows = input.rows.filter((row) => row.amount > 0)
  if (rows.length === 0) throw new Error('No hay utilidades para repartir en este periodo.')
  return db.transaction('rw', db.capitalMoves, db.partners, async () => {
    const overlap = (await db.capitalMoves.toArray()).find((move) => (move.kind === 'payout' || move.kind === 'reinvest') && move.periodFrom && move.periodTo && move.periodFrom <= input.to && move.periodTo >= input.from)
    if (overlap) throw new Error(`Ya se registró un reparto del ${overlap.periodFrom} al ${overlap.periodTo}.`)
    const now = Date.now()
    for (const row of rows) {
      const partner = await db.partners.get(row.partnerId)
      if (!partner?.id) throw new Error('Socio no encontrado.')
      await db.capitalMoves.add({
        partnerId: partner.id,
        partnerName: partner.name,
        amount: roundMoney(row.amount),
        kind: 'payout',
        periodFrom: input.from,
        periodTo: input.to,
        note: `Reparto ${input.from} a ${input.to}`,
        createdAt: now,
        syncStatus: 'pending',
      })
    }
    return rows.length
  })
}

export async function savePartner(input: { id?: number; name: string; percent: number; active: boolean }): Promise<number> {
  assertAdmin()
  const name = input.name.trim()
  if (!name) throw new Error('El nombre del socio es obligatorio.')
  if (input.percent < 0 || input.percent > 100) throw new Error('El porcentaje debe estar entre 0 y 100.')
  const others = (await db.partners.toArray()).filter((partner) => partner.id !== input.id && partner.active)
  const total = roundMoney(others.reduce((sum, partner) => sum + partner.percent, 0) + (input.active ? input.percent : 0))
  if (total > 100) throw new Error(`La participación activa sumaría ${total}%. Debe ser 100% o menos mientras completas el registro.`)

  const record: Partner = {
    name,
    percent: roundMoney(input.percent),
    active: input.active,
    updatedAt: Date.now(),
    syncStatus: 'pending',
  }
  if (input.id) {
    await db.partners.update(input.id, record)
    await enqueueSync('partners', input.id, 'upsert')
    return input.id
  }
  const id = await db.partners.add(record)
  await enqueueSync('partners', id, 'upsert')
  return id
}

export async function saveCustomer(input: {
  id?: number
  name: string
  phone?: string
  address?: string
  email?: string
  taxId?: string
}): Promise<number> {
  assertPermission(input.id ? 'clientEdit' : 'clientCreate')
  const name = input.name.trim()
  if (!name) throw new Error('El nombre del cliente es obligatorio.')
  const email = cleanEmail(input.email)
  const address = input.address?.trim() || undefined
  const now = Date.now()
  if (input.id) {
    await db.customers.update(input.id, {
      name,
      phone: input.phone?.trim() || undefined,
      address,
      email,
      taxId: input.taxId?.trim() || undefined,
      updatedAt: now,
      syncStatus: 'pending',
    })
    await enqueueSync('customers', input.id, 'upsert')
    return input.id
  }
  const id = await db.customers.add({
    name,
    phone: input.phone?.trim() || undefined,
    address,
      email,
    taxId: input.taxId?.trim() || undefined,
    points: 0,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
  })
  await enqueueSync('customers', id, 'upsert')
  return id
}

function cleanLimit(value: number | null | undefined): number | undefined {
  if (value == null) return undefined
  if (!Number.isFinite(value) || value < 0) throw new Error('El límite de crédito debe ser cero o mayor.')
  return roundMoney(value)
}

export async function saveCreditRules(input: Omit<CreditRules, 'defaultLimit'>): Promise<void> {
  assertPermission('creditSettings')
  assertPermission('adminEdit')
  const settings = await getSettings()
  const current = creditRules(settings)
  const frequencies = CREDIT_FREQUENCIES.filter((frequency) => !input.frequencies || input.frequencies.includes(frequency))
  if (frequencies.length === 0) throw new Error('Activa al menos un plazo de pago.')
  const maxByFrequency = cleanFrequencyMax(input.maxByFrequency, 'máximo')
  const allowExceedMax = Boolean(input.allowExceedMax)
  const authorizedMaxByFrequency = cleanFrequencyMax(input.authorizedMaxByFrequency ?? maxByFrequency, 'máximo autorizado')
  for (const frequency of CREDIT_FREQUENCIES) {
    if (authorizedMaxByFrequency[frequency] < maxByFrequency[frequency]) throw new Error('El máximo autorizado no puede ser menor que el máximo normal de cuotas.')
  }
  const interestFreeByFrequency = cleanFrequencyFree(input.interestFreeByFrequency)
  const interestRateByFrequency = {
    weekly: cleanRate(input.interestRateByFrequency?.weekly ?? 0, 'El interés semanal'),
    biweekly: cleanRate(input.interestRateByFrequency?.biweekly ?? 0, 'El interés quincenal'),
    monthly: cleanRate(input.interestRateByFrequency?.monthly ?? 0, 'El interés mensual'),
  }
  const extraInterestRate = cleanRate(input.extraInterestRate ?? 0, 'El interés extra')
  const draft = creditRules({ creditRules: { ...current, ...input, frequencies, maxByFrequency, authorizedMaxByFrequency, allowExceedMax, interestFreeByFrequency, interestRateByFrequency, extraInterestRate } })
  const terms = resolveCreditTerms(draft, cleanCreditTerms({ ...input.terms, interestRate: 0 }))
  if (!frequencies.includes(terms.frequency)) throw new Error('El plazo predeterminado debe estar activo.')
  const problem = creditTermsProblem(draft, terms)
  if (problem) throw new Error(problem)
  await db.settings.put({
    ...settings,
    creditRules: {
      enabled: input.enabled,
      terms,
      allowPosOverride: input.allowPosOverride,
      maxInstallments: Math.max(maxByFrequency.weekly, maxByFrequency.biweekly, maxByFrequency.monthly),
      maxByFrequency,
      allowExceedMax,
      authorizedMaxByFrequency,
      interestFreeByFrequency,
      interestRateByFrequency,
      extraInterestRate,
      requireRegistered: input.requireRegistered,
      blockOverdue: input.blockOverdue,
      graceDays: cleanGraceDays(input.graceDays),
      defaultLimit: current.defaultLimit,
      frequencies,
    },
  })
}

function cleanRate(value: number, label: string): number {
  const rate = roundMoney(value || 0)
  if (rate < 0 || rate > 100) throw new Error(`${label} debe estar entre 0% y 100%.`)
  return rate
}

function cleanFrequencyFree(value: Partial<Record<CreditFrequency, number>> | undefined): Record<CreditFrequency, number> {
  const next = { weekly: 0, biweekly: 0, monthly: 0 }
  for (const frequency of CREDIT_FREQUENCIES) {
    const count = Math.floor(value?.[frequency] ?? 0)
    if (!(count >= 0 && count <= MAX_INSTALLMENTS)) throw new Error(`Las cuotas sin interés deben estar entre 0 y ${MAX_INSTALLMENTS}.`)
    next[frequency] = count
  }
  return next
}

function cleanFrequencyMax(value: Partial<Record<CreditFrequency, number>> | undefined, label: string): Record<CreditFrequency, number> {
  const next = { weekly: 0, biweekly: 0, monthly: 0 }
  for (const frequency of CREDIT_FREQUENCIES) {
    const count = Math.floor(value?.[frequency] ?? 0)
    if (!(count >= 1 && count <= MAX_INSTALLMENTS)) throw new Error(`El ${label} de cuotas debe estar entre 1 y ${MAX_INSTALLMENTS}.`)
    next[frequency] = count
  }
  return next
}

export async function saveDefaultCreditLimit(value: number | null): Promise<void> {
  assertAdmin()
  const settings = await getSettings()
  await db.settings.put({ ...settings, creditRules: { ...creditRules(settings), defaultLimit: cleanLimit(value) } })
}

export async function saveCustomerCredit(id: number, input: { terms?: CreditTerms | null; limit?: number | null }): Promise<void> {
  const patch: { creditTerms?: CreditTerms; creditLimit?: number } = {}
  if (input.terms !== undefined) {
    assertPermission('creditSettings')
    assertPermission('adminEdit')
    const rules = creditRules(await getSettings())
    patch.creditTerms = input.terms ? resolveCreditTerms(rules, cleanCreditTerms(input.terms)) : undefined
    if (patch.creditTerms) {
      const problem = creditTermsProblem(rules, patch.creditTerms)
      if (problem) throw new Error(problem)
    }
  }
  if (input.limit !== undefined) {
    assertAdmin()
    patch.creditLimit = cleanLimit(input.limit)
  }
  await db.customers.update(id, { ...patch, updatedAt: Date.now(), syncStatus: 'pending' })
  await enqueueSync('customers', id, 'upsert')
}

export async function saveQuote(input: {
  customerId?: number
  customerName: string
  items: { productId: number; qty: number; priceMode?: PriceMode; manual?: boolean; unit?: string }[]
  note?: string
  deliveryMode?: DeliveryMode
  deliveryFee?: number
  freight?: FreightInfo
  showTaxInPdf?: boolean
  cod?: boolean
}): Promise<Quote> {
  const actor = assertPermission('quotes')
  if (input.items.length === 0) throw new Error('Agrega productos a la cotización.')
  const settings = await getSettings()
  const lines: SaleLine[] = []
  for (const item of input.items) {
    if (!(item.qty > 0)) throw new Error('Revisa las cantidades de la cotización.')
    const product = await db.products.get(item.productId)
    if (!product?.id) throw new Error('Uno de los productos ya no existe.')
    const mode = item.priceMode === 'wholesale' ? 'wholesale' : 'public'
    const priced = priceQuoteLine(product, item.qty, item.unit || defaultQuoteUnit(product), mode, item.manual)
    lines.push({
      productId: product.id,
      barcode: product.barcode,
      name: settings.modules.sizes ? productLabel(product) : product.name,
      qty: item.qty,
      purchasePrice: product.purchasePrice,
      ...priced,
    })
  }
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0))
  const customer = input.customerId ? await db.customers.get(input.customerId) : undefined
  const taxRate = effectiveTaxRate(settings, customer?.taxId)
  const taxed = applyTax(subtotal, taxRate, settings.taxMode)
  const deliveryFee = input.deliveryMode === 'delivery' ? roundMoney(Math.max(0, input.deliveryFee ?? settings.deliveryFee)) : 0
  if (input.cod && settings.modules.cod && !customer) throw new Error('Elige un cliente para una cotización con pago contra entrega.')
  const quote: Quote = {
    customerId: input.customerId,
    customerName: input.customerName.trim() || 'Cliente mostrador',
    createdAt: Date.now(),
    items: lines,
    subtotal,
    discountAmount: 0,
    taxAmount: taxed.taxAmount,
    taxMode: settings.taxMode,
    taxRate,
    total: roundMoney(taxed.total + deliveryFee),
    status: 'open',
    note: input.note?.trim() || undefined,
    sellerName: actor.name,
    customerTaxId: customer?.taxId,
    customerPhone: customer?.phone,
    customerAddress: customer?.address,
    deliveryMode: input.deliveryMode,
    deliveryFee: input.deliveryMode === 'delivery' ? deliveryFee : undefined,
    freight: input.deliveryMode === 'delivery' ? input.freight : undefined,
    showTaxInPdf: input.showTaxInPdf !== false,
    cod: input.cod && settings.modules.cod ? true : undefined,
    syncStatus: 'pending',
  }
  const id = await db.quotes.add(quote)
  await enqueueSync('quotes', id, 'upsert')
  return { ...quote, id }
}

export async function setQuotePdfTax(quoteId: number, show: boolean): Promise<void> {
  assertPermission('quotes')
  await db.quotes.update(quoteId, { showTaxInPdf: show, syncStatus: 'pending' })
  await enqueueSync('quotes', quoteId, 'upsert')
}

export async function partnerPercentTotal(): Promise<number> {
  assertAdmin()
  const partners = await db.partners.toArray()
  return roundMoney(partners.filter((partner) => partner.active).reduce((sum, partner) => sum + partner.percent, 0))
}

const CREDIT_PAY_METHODS: PaymentMethod[] = ['cash', 'card', 'transfer']

export async function payCustomerCredit(customerId: number, amount: number, note?: string, method: PaymentMethod = 'cash'): Promise<CreditPayment> {
  const actor = assertAnyPermission('creditPayments', 'salesPay', 'reportPay', 'adminPay', 'pos')
  if (amount <= 0) throw new Error('El abono debe ser mayor a cero.')
  if (!CREDIT_PAY_METHODS.includes(method)) throw new Error('Elige el método de pago del abono.')
  return db.transaction('rw', [db.customers, db.credits, db.creditPayments, db.shifts, db.syncQueue, db.meta], async () => {
    const customer = await db.customers.get(customerId)
    if (!customer?.id) throw new Error('El cliente no existe.')
    const credit = await db.credits.where('customerName').equals(customer.name).first()
    if (!credit?.id || credit.balance <= 0) throw new Error('Este cliente no tiene saldo de fiado.')
    if (amount > credit.balance) throw new Error('El abono supera el saldo pendiente.')
    const balanceBefore = credit.balance
    const balanceAfter = roundMoney(credit.balance - amount)
    await db.credits.update(credit.id, {
      balance: balanceAfter,
      updatedAt: Date.now(),
      syncStatus: 'pending',
    })
    await enqueueSync('credits', credit.id, 'upsert')
    const { getOpenShift } = await import('./database')
    const openShift = await getOpenShift()
    if (method === 'cash' && !openShift) throw new Error('Abre tu caja para registrar un abono en efectivo.')
    const payment: CreditPayment = {
      customerId: customer.id,
      customerName: customer.name,
      amount: roundMoney(amount),
      note: note?.trim() || undefined,
      shiftId: openShift?.id,
      paymentMethod: method,
      balanceBefore,
      balanceAfter,
      cashierName: actor.name,
      createdAt: Date.now(),
      syncStatus: 'pending',
    }
    const id = await db.creditPayments.add(payment)
    await enqueueSync('creditPayments', id, 'upsert')
    return { ...payment, id }
  })
}

export async function convertQuote(
  quoteId: number,
  paymentMethod: PaymentMethod,
  cashier?: { id?: number; name?: string },
  delivery?: { mode: DeliveryMode; fee?: number; at?: number; freight?: FreightInfo },
): Promise<number> {
  assertPermission('quoteConvert')
  const quote = await db.quotes.get(quoteId)
  if (!quote || quote.status !== 'open') throw new Error('La cotización ya no está disponible.')
  const sale = await checkout({
    items: quote.items,
    discountMode: 'amount',
    discountValue: 0,
    paymentMethod,
    amountPaid: quote.total,
    cashExact: paymentMethod === 'cash',
    customerId: quote.customerId,
    customerName: quote.customerName,
    cashierId: cashier?.id,
    cashierName: cashier?.name,
    quoteId,
    deliveryMode: delivery?.mode ?? 'pickup',
    deliveryFee: delivery?.mode === 'delivery' ? delivery.fee ?? 0 : 0,
    deliveryAt: delivery?.mode === 'delivery' ? delivery.at ?? Date.now() : undefined,
    freight: delivery?.mode === 'delivery' ? delivery.freight : undefined,
  })
  return sale.id!
}

export async function partnerShare(from: number, to: number) {
  assertAdmin()
  const within = <T extends { createdAt: number }>(list: T[]) => list.filter((item) => item.createdAt >= from && item.createdAt <= to)
  const sales = await db.sales.toArray()
  const result = profitSummary(within(sales), within(await db.returns.toArray()), within(await db.cashMovements.toArray()), within(await db.payrollPayments.toArray()), sales)
  const stockInvestment = stockFinance(await db.products.toArray()).invested
  return { salesTotal: result.salesTotal, stockInvestment, netProfit: result.net, cost: result.cost, expenseTotal: result.expenses, payroll: result.payroll, tax: result.tax }
}
