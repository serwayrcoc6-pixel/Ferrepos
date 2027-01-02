import { createClient } from '@supabase/supabase-js'
import { getSupabase, isSupabaseConfigured } from './supabase'

function requireSupabase() {
  if (!isSupabaseConfigured()) {
    throw new Error('Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY para conectar la nube.')
  }
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  return supabase
}

export function cleanPassword(password: string, confirm?: string): string {
  const clean = password.trim()
  if (clean.length < 6) throw new Error('La contraseña debe tener al menos 6 caracteres.')
  if (confirm !== undefined && clean !== confirm.trim()) throw new Error('La confirmación no coincide con la contraseña.')
  return clean
}

export async function getCloudEmail(): Promise<string | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data.session?.user.email ?? (data.session ? 'sesión activa' : null)
}

export async function hasCloudSession(): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase) return false
  const { data } = await supabase.auth.getSession()
  if (data.session) return true
  const { readEmployeeTicket } = await import('./employeeCloud')
  return Boolean(readEmployeeTicket())
}

export async function getCloudIdentity(): Promise<{ email: string; username: string; name: string; phone: string } | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  const user = data.session?.user
  if (!user) return null
  const meta = user.user_metadata ?? {}
  return {
    email: user.email ?? '',
    username: typeof meta.username === 'string' ? meta.username : '',
    name: typeof meta.name === 'string' ? meta.name : '',
    phone: typeof meta.phone === 'string' ? meta.phone : '',
  }
}

export async function resolveCloudEmail(login: string, localEmail?: string | null): Promise<string> {
  const trimmed = login.trim()
  if (!trimmed) throw new Error('Escribe tu usuario o correo.')
  if (trimmed.includes('@')) return trimmed.toLowerCase()
  if (localEmail?.includes('@')) return localEmail.trim().toLowerCase()
  const supabase = getSupabase()
  if (supabase) {
    const byUsername = await supabase.rpc('get_email_by_username', { username: trimmed.toLowerCase() })
    if (!byUsername.error && typeof byUsername.data === 'string' && byUsername.data.includes('@')) return byUsername.data.toLowerCase()
    const { data, error } = await supabase.rpc('resolve_login_email', { login: trimmed.toLowerCase() })
    if (!error && typeof data === 'string' && data.includes('@')) return data.toLowerCase()
  }
  throw new Error('No encontramos ese usuario. Escribe el correo de la cuenta o actualiza el esquema de Supabase.')
}

export async function fetchLoginProfile(email?: string, login?: string): Promise<Record<string, unknown> | undefined> {
  const supabase = getSupabase()
  if (!supabase) return undefined
  const rpc = await supabase.rpc('get_login_profile')
  if (!rpc.error && rpc.data && typeof rpc.data === 'object' && !Array.isArray(rpc.data)) {
    return rpc.data as Record<string, unknown>
  }
  const session = await supabase.auth.getSession()
  const sessionEmail = (email || session.data.session?.user.email || '').trim().toLowerCase()
  if (sessionEmail) {
    const byEmail = await supabase.from('users').select('*').ilike('email', sessionEmail).limit(1)
    if (byEmail.data?.[0]) return byEmail.data[0] as Record<string, unknown>
  }
  const username = (login || '').trim().toLowerCase()
  if (username && !username.includes('@')) {
    const byUsername = await supabase.from('users').select('*').ilike('username', username).limit(1)
    if (byUsername.data?.[0]) return byUsername.data[0] as Record<string, unknown>
  }
  return undefined
}

export async function signInCloud(login: string, password: string, localEmail?: string | null): Promise<string> {
  const supabase = requireSupabase()
  if (!password) throw new Error('Escribe el usuario o correo y la contraseña.')
  const email = await resolveCloudEmail(login, localEmail)
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: password.trim() })
  if (error) throw new Error(error.message || 'No se pudo conectar a la nube.')
  const { clearEmployeeTicket } = await import('./employeeCloud')
  clearEmployeeTicket()
  return data.user?.email || email
}

export async function setUserLoginSecrets(input: {
  username: string
  email?: string | null
  localId: number
  password?: string | null
  pin?: string | null
  pinLength?: number | null
  debeCambiarPassword: boolean
}): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const { data, error } = await supabase.rpc('admin_set_user_login_secrets', {
    p_username: input.username,
    p_email: input.email ?? null,
    p_local_id: input.localId,
    p_password: input.password?.trim() || null,
    p_pin: input.pin?.trim() || null,
    p_pin_length: input.pinLength ?? null,
    p_debe_cambiar_password: false,
    p_extra_data: {},
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para guardar la contraseña del empleado. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudo guardar la contraseña y el PIN en la nube.')
  }
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('La nube no confirmó el acceso del empleado.')
  }
  return profile as Record<string, unknown>
}

export async function fetchAdminUserCredentials(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const { readEmployeeTicket } = await import('./employeeCloud')
  const ticket = readEmployeeTicket()
  const session = await supabase.auth.getSession()
  if (!session.data.session && !ticket) return
  const { data, error } = await supabase.rpc('admin_get_user_credentials', {
    p_identifier: ticket?.identifier ?? null,
    p_password: ticket?.password ?? null,
    p_pin: ticket?.pin ?? null,
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para ver la contraseña y el PIN. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudieron leer las credenciales de los usuarios.')
  }
  const rows = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!Array.isArray(rows)) return
  const { db } = await import('../db/database')
  for (const item of rows) {
    if (!item || typeof item !== 'object') continue
    const row = item as { local_id?: unknown; username?: unknown; email?: unknown; password?: unknown; pin?: unknown; extra_data?: unknown }
    const username = typeof row.username === 'string' ? row.username.trim().toLowerCase() : ''
    const email = typeof row.email === 'string' ? row.email.trim().toLowerCase() : ''
    const localId = Number(row.local_id)
    const extra = row && typeof row === 'object' && 'extra_data' in row && row.extra_data && typeof row.extra_data === 'object' ? row.extra_data as { recoverable_password?: unknown; recoverable_pin?: unknown } : {}
    const password = (typeof row.password === 'string' && row.password) || (typeof extra.recoverable_password === 'string' ? extra.recoverable_password : '')
    const pin = (typeof row.pin === 'string' && row.pin) || (typeof extra.recoverable_pin === 'string' ? extra.recoverable_pin : '')
    const user = (Number.isFinite(localId) && localId > 0 ? await db.users.get(localId) : undefined)
      ?? (email ? await db.users.filter((entry) => (entry.email ?? '').toLowerCase() === email).first() : undefined)
      ?? (username ? await db.users.where('username').equals(username).first() : undefined)
    if (!user?.id) continue
    await db.users.update(user.id, {
      ...(password ? { tempPassword: password } : {}),
      ...(pin ? { accessPin: pin } : {}),
    })
  }
}

export async function changeOwnEmployeePassword(input: {
  identifier: string
  password: string
  pin: string
  newPassword: string
}): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const { data, error } = await supabase.rpc('employee_change_own_password', {
    p_identifier: input.identifier.trim(),
    p_password: input.password,
    p_pin: input.pin.trim(),
    p_new_password: input.newPassword.trim(),
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para guardar la contraseña. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudo guardar la nueva contraseña en la nube.')
  }
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('La nube no confirmó la nueva contraseña.')
  }
  return profile as Record<string, unknown>
}

async function sha256Hex(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function registerPasswordResetChallenge(email: string, code: string): Promise<void> {
  const supabase = requireSupabase()
  const { error } = await supabase.rpc('register_password_reset_challenge', {
    p_email: email.trim().toLowerCase(),
    p_code_hash: await sha256Hex(code.trim()),
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para recuperar la contraseña. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudo preparar la recuperación de contraseña.')
  }
}

export async function resetPasswordWithCode(email: string, code: string, newPassword: string): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const { data, error } = await supabase.rpc('reset_password_with_code', {
    p_email: email.trim().toLowerCase(),
    p_code: code.trim(),
    p_new_password: newPassword.trim(),
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para recuperar la contraseña. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudo guardar la nueva contraseña en la nube.')
  }
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('La nube no confirmó la nueva contraseña.')
  }
  return profile as Record<string, unknown>
}

export async function changeOwnEmployeePin(input: {
  identifier: string
  password: string
  pin: string
  newPin: string
}): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const { data, error } = await supabase.rpc('employee_set_own_pin', {
    p_identifier: input.identifier.trim(),
    p_password: input.password,
    p_pin: input.pin.trim(),
    p_new_pin: input.newPin.trim(),
  })
  if (error) {
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
      throw new Error('Falta actualizar el esquema de Supabase para guardar el PIN. Ejecuta el SQL de la versión 0054.')
    }
    throw new Error(error.message || 'No se pudo guardar el PIN nuevo en la nube.')
  }
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) {
    throw new Error('La nube no confirmó el PIN nuevo.')
  }
  return profile as Record<string, unknown>
}

export async function fetchMustChangePassword(identifier: string, pin: string): Promise<boolean | null> {
  const supabase = getSupabase()
  if (!supabase) return null
  const { data, error } = await supabase.rpc('employee_must_change_password', {
    p_identifier: identifier.trim(),
    p_pin: pin.trim(),
  })
  if (error) return null
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) return null
  const flag = (profile as { debe_cambiar_password?: unknown }).debe_cambiar_password
  return typeof flag === 'boolean' ? flag : null
}

export async function loginEmployeeProfile(identifier: string, password: string, pin: string): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const { data, error } = await supabase.rpc('login_employee_profile', {
    p_identifier: identifier.trim(),
    p_password: password.trim(),
    p_pin: pin.trim(),
  })
  if (error) throw new Error(error.message || 'Usuario, contraseña o PIN incorrecto.')
  const profile = typeof data === 'string' ? JSON.parse(data) as unknown : data
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new Error('Usuario, contraseña o PIN incorrecto.')
  return profile as Record<string, unknown>
}

export async function connectEmployeeCloud(identifier: string, password: string, pin: string): Promise<Record<string, unknown>> {
  const supabase = requireSupabase()
  const profile = await loginEmployeeProfile(identifier, password, pin)
  const { saveEmployeeTicket } = await import('./employeeCloud')
  saveEmployeeTicket({
    identifier: identifier.trim(),
    password,
    pin,
    negocioId: typeof profile.negocio_id === 'string' ? profile.negocio_id : undefined,
  })
  const anonymous = await supabase.auth.signInAnonymously()
  if (!anonymous.error) {
    const claimed = await supabase.rpc('claim_employee_sync', {
      p_identifier: identifier.trim(),
      p_password: password,
      p_pin: pin,
    })
    if (!claimed.error && claimed.data && typeof claimed.data === 'object' && !Array.isArray(claimed.data)) {
      return claimed.data as Record<string, unknown>
    }
  }
  return profile
}

export function generateTempPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%'
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return Array.from(bytes, (byte) => alphabet[byte % alphabet.length]).join('')
}

export async function signUpInvitedUser(input: { email: string; password: string; username: string; name: string; phone?: string }): Promise<void> {
  if (!isSupabaseConfigured()) return
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY
  if (!url || !key) return
  const isolated = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  const email = input.email.trim().toLowerCase()
  const password = cleanPassword(input.password)
  const { error } = await isolated.auth.signUp({
    email,
    password,
    options: { data: { username: input.username, name: input.name, phone: input.phone ?? '' } },
  })
  if (error) {
    const message = error.message || 'No se pudo crear la cuenta del empleado en la nube.'
    if (/already|registered|exists/i.test(message)) throw new Error('Ese correo ya tiene una cuenta en la nube.')
    throw new Error(message)
  }
}

export async function updateCloudPassword(password: string): Promise<void> {
  const supabase = requireSupabase()
  const clean = cleanPassword(password)
  const { error } = await supabase.auth.updateUser({ password: clean })
  if (error) throw new Error(error.message || 'No se pudo actualizar la contraseña.')
}

export async function signUpCloud(input: { email: string; password: string; username: string; name: string; phone: string }): Promise<string> {
  const supabase = requireSupabase()
  const email = input.email.trim().toLowerCase()
  const password = cleanPassword(input.password)
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: { data: { username: input.username, name: input.name, phone: input.phone } },
  })
  if (error) {
    const message = error.message || 'No se pudo crear la cuenta en la nube.'
    if (/already|registered|exists/i.test(message)) throw new Error('Ese correo ya tiene una cuenta. Inicia sesión.')
    throw new Error(message)
  }
  if (!data.session) {
    const signed = await supabase.auth.signInWithPassword({ email, password })
    if (signed.error || !signed.data.session) {
      throw new Error('Revisa tu correo para confirmar la cuenta y luego inicia sesión.')
    }
  }
  return data.user?.email || email
}

export async function claimSyncMembership(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const { error } = await supabase.rpc('claim_sync_membership')
  if (!error) return
  if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) {
    return
  }
  throw new Error(error.message || 'Esta cuenta no está autorizada para sincronizar el negocio.')
}

export async function createNegocio(negocioId: string, nombre: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const { error } = await supabase.rpc('create_negocio', { negocio: negocioId, nombre })
  if (!error) return
  if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) return
  throw new Error(error.message || 'No se pudo crear el negocio en la nube.')
}

export async function ensureNegocio(): Promise<string | undefined> {
  const supabase = getSupabase()
  if (!supabase) return undefined
  const { data, error } = await supabase.rpc('ensure_negocio')
  if (!error && typeof data === 'string' && data) return data
  if (error && error.code !== 'PGRST202' && !/could not find the function/i.test(error.message)) {
    throw new Error(error.message || 'No se pudo vincular el negocio en la nube.')
  }
  return undefined
}

export async function registerNegocioMember(negocioId: string, email: string): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const session = await supabase.auth.getSession()
  const user = session.data.session?.user
  const userId = user?.id
  if (!userId) throw new Error('No hay sesión de Supabase para vincular el negocio.')
  const ownerSession = Boolean(user?.email) && !user?.is_anonymous
  if (ownerSession) {
    const member = await supabase.from('negocio_miembros').upsert({
      user_id: userId,
      negocio_id: negocioId,
      email: email.trim().toLowerCase(),
    }, { onConflict: 'user_id' })
    if (!member.error || member.error.code === 'PGRST205' || member.error.code === '42P01' || /could not find the table/i.test(member.error.message)) return
  }
  const rpc = await supabase.rpc('register_negocio_member', { negocio: negocioId, correo: email.trim().toLowerCase() })
  if (rpc.error && rpc.error.code !== 'PGRST202' && !/could not find the function/i.test(rpc.error.message)) {
    throw new Error(rpc.error.message || 'No se pudo vincular el negocio.')
  }
}

export async function signOutCloud(): Promise<void> {
  const { clearEmployeeTicket } = await import('./employeeCloud')
  clearEmployeeTicket()
  const supabase = getSupabase()
  if (!supabase) return
  const { error } = await supabase.auth.signOut()
  if (error) throw new Error(error.message || 'No se pudo desconectar la nube.')
}

export async function recoverCloudPassword(login: string): Promise<void> {
  const supabase = requireSupabase()
  const email = await resolveCloudEmail(login)
  const redirectTo = 'https://ferrepos.pages.dev'
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo })
  if (error) throw new Error(error.message || 'No se pudo enviar el correo de recuperación.')
}
