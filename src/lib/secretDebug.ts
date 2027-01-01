import { db } from '../db/database'
import { extraDataOf } from '../db/cloudColumns'
import { secretFormatMeta, verifyPin } from './auth'
import { getSupabase } from './supabase'

function cloudMeta(row: Record<string, unknown> | undefined) {
  if (!row) return null
  const extra = extraDataOf(row)
  const columnHash = typeof row.password_hash === 'string' ? row.password_hash : ''
  const extraHash = typeof extra.password_hash === 'string' ? extra.password_hash : ''
  const columnSalt = typeof row.password_salt === 'string' ? row.password_salt : ''
  const extraSalt = typeof extra.password_salt === 'string' ? extra.password_salt : ''
  return {
    username: typeof row.username === 'string' ? row.username : '',
    debeCambiarPassword: Boolean(row.debe_cambiar_password),
    hasTempPassword: Boolean(typeof extra.temp_password === 'string' && extra.temp_password),
    column: secretFormatMeta(columnHash, columnSalt),
    extra: secretFormatMeta(extraHash, extraSalt),
    columnEqualsExtra: Boolean(columnHash && extraHash && columnHash === extraHash && columnSalt === extraSalt),
    pinColumn: secretFormatMeta(typeof row.pin_hash === 'string' ? row.pin_hash : '', typeof row.pin_salt === 'string' ? row.pin_salt : ''),
    pinExtra: secretFormatMeta(typeof extra.pin_hash === 'string' ? extra.pin_hash : '', typeof extra.pin_salt === 'string' ? extra.pin_salt : ''),
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  }
}

export async function inspectEmployeeLogin(identifier: string, password?: string, pin?: string) {
  const login = identifier.trim().toLowerCase()
  const local = (await db.users.filter((user) => user.username === login || (user.email ?? '').toLowerCase() === login).first())
  const localMeta = local
    ? {
        username: local.username,
        pending: local.syncStatus === 'pending' || Boolean(local.pendienteSincronizar),
        debeCambiarPassword: Boolean(local.debeCambiarPassword),
        hasTempPassword: Boolean(local.tempPassword),
        password: secretFormatMeta(local.passwordHash, local.passwordSalt),
        pin: secretFormatMeta(local.pinHash, local.pinSalt),
        localPasswordMatches: password && local.passwordHash && local.passwordSalt
          ? await verifyPin(password, local.passwordSalt, local.passwordHash)
          : undefined,
        localPinMatches: pin && local.pinHash && local.pinSalt
          ? await verifyPin(pin, local.pinSalt, local.pinHash)
          : undefined,
      }
    : null

  let cloud: unknown = null
  const supabase = getSupabase()
  if (supabase) {
    const session = await supabase.auth.getSession()
    if (session.data.session) {
      const inspect = await supabase.rpc('inspect_employee_secret_format', { p_identifier: identifier.trim() })
      if (!inspect.error && inspect.data) {
        cloud = inspect.data
      } else {
        const query = login.includes('@')
          ? await supabase.from('users').select('username, email, password_hash, password_salt, pin_hash, pin_salt, extra_data, debe_cambiar_password, updated_at').ilike('email', login).limit(1)
          : await supabase.from('users').select('username, email, password_hash, password_salt, pin_hash, pin_salt, extra_data, debe_cambiar_password, updated_at').ilike('username', login).limit(1)
        cloud = query.error
          ? { error: inspect.error?.message || query.error.message }
          : cloudMeta(query.data?.[0] as Record<string, unknown> | undefined)
      }
    } else {
      cloud = { note: 'Inicia sesión como administrador para leer el formato guardado en public.users.' }
    }
  }

  const report = { local: localMeta, cloud }
  console.info('FerrePOS formato de acceso', report)
  return report
}

export function installSecretDebug(): void {
  if (typeof window === 'undefined') return
  window.ferreposInspectEmployeeLogin = inspectEmployeeLogin
}
