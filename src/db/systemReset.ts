import Dexie, { type Transaction } from 'dexie'
import { assertPermission } from '../lib/access'
import { adminPermissions, PERMISSIONS_VERSION, RESET_PERMISSION, verifyPin } from '../lib/auth'
import { folioSettings } from '../lib/folio'
import { adminEmail } from '../lib/payroll'
import type { AppSettings, AppUser, FolioSettings, MetaEntry } from '../types'
import { primaryAdminId } from './admin'
import { suspendAutoBackup } from './autoBackup'
import { SMTP_SECRET_KEY } from './backupCodec'
import { db, getSettings } from './database'
import { isEmail, MailError, mailReady, requestMailChallenge, verifyMailChallenge, type MailChallenge } from './mail'
import { PRODUCTION_FLAG, SEED_FLAG } from './seed'

export const RESET_PHRASE = 'REINICIAR FEROX'
const PIN_GUARD = 'reset-pin-guard'
const RECOVERY_DB = 'ferrepos-reset'

export type ResetVerification =
  | { mode: 'email'; challenge: MailChallenge }
  | { mode: 'pin'; reason: string }

interface Recovery {
  key: 'pending'
  settings: AppSettings
  admin: AppUser
  meta: MetaEntry[]
}

function recoveryDb() {
  const store = new Dexie(RECOVERY_DB)
  store.version(1).stores({ pending: 'key' })
  return store
}

async function primaryAdmin(): Promise<AppUser> {
  const id = await primaryAdminId()
  const admin = id ? await db.users.get(id) : undefined
  if (!admin?.id) throw new Error('No se encontró al administrador principal.')
  return admin
}

export async function resetRecipient(): Promise<string> {
  return adminEmail(await getSettings(), await db.users.toArray())
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split('@')
  if (!domain) return email
  return `${name.slice(0, 2)}${'•'.repeat(Math.max(2, Math.min(6, name.length - 2)))}@${domain}`
}

export async function startResetVerification(): Promise<ResetVerification> {
  assertPermission(RESET_PERMISSION)
  if (!navigator.onLine) return { mode: 'pin', reason: 'No hay conexión a internet.' }
  const to = await resetRecipient()
  if (!isEmail(to)) throw new Error('Registra el correo del administrador en Configuración → Correo y Notificaciones antes de reiniciar el sistema.')
  if (!(await mailReady())) throw new Error('Configura el envío de correo en Configuración → Correo y Notificaciones para recibir el código de verificación.')
  try {
    return { mode: 'email', challenge: await requestMailChallenge(to) }
  } catch (err) {
    if (err instanceof MailError && err.unreachable && !navigator.onLine) return { mode: 'pin', reason: 'Se perdió la conexión a internet.' }
    throw err
  }
}

async function verifyPrimaryPin(pin: string): Promise<void> {
  const raw = (await db.meta.get(PIN_GUARD))?.value
  const guard = raw ? (JSON.parse(raw) as { failures: number; until: number }) : { failures: 0, until: 0 }
  if (guard.until > Date.now()) throw new Error(`Demasiados intentos. Espera ${Math.ceil((guard.until - Date.now()) / 1000)} segundos.`)
  const admin = await primaryAdmin()
  if (pin.trim() && (await verifyPin(pin.trim(), admin.pinSalt, admin.pinHash))) {
    await db.meta.delete(PIN_GUARD)
    return
  }
  const failures = guard.failures + 1
  await db.meta.put({ key: PIN_GUARD, value: JSON.stringify({ failures, until: failures >= 5 ? Date.now() + Math.min(15 * 60_000, 30_000 * (failures - 4)) : 0 }) })
  throw new Error('El PIN del administrador principal no es correcto.')
}

export function resetFolio(settings: Pick<AppSettings, 'folio'>): FolioSettings | undefined {
  if (!settings.folio) return undefined
  const config = folioSettings(settings)
  const start = config.segments.at(-1)?.start ?? 1
  return { ...config, segments: start === 1 ? [] : [{ fromId: 1, start }] }
}

function cleanSettings(settings: AppSettings): AppSettings {
  const macros = settings.macros && {
    ...settings.macros,
    items: (Array.isArray(settings.macros.items) ? settings.macros.items : [])
      .map((item) => ({ ...item, steps: (Array.isArray(item.steps) ? item.steps : []).filter((step) => step.kind !== 'product' && step.kind !== 'customer') }))
      .filter((item) => item.steps.length > 0),
  }
  return { ...settings, id: 'main', folio: resetFolio(settings), macros }
}

async function recreate(recovery: Recovery): Promise<void> {
  const now = Date.now()
  const populate = (tx: Transaction) => {
    void tx.table('settings').put(recovery.settings)
    void tx.table('users').put(recovery.admin)
    void tx.table('meta').bulkPut(recovery.meta)
    void tx.table('warehouses').add({ name: 'Principal', active: true, updatedAt: now })
    void tx.table('categories').add({ name: 'General', updatedAt: now })
  }
  await db.delete({ disableAutoOpen: true })
  db.on('populate', populate)
  try {
    await db.open()
  } finally {
    db.on.populate.unsubscribe(populate)
  }
}

export async function resumeInterruptedReset(): Promise<void> {
  if (!(await Dexie.exists(RECOVERY_DB))) return
  const store = recoveryDb()
  try {
    const pending = (await store.table('pending').get('pending')) as Recovery | undefined
    if (pending) {
      await recreate(pending)
    }
  } finally {
    store.close()
  }
  await Dexie.delete(RECOVERY_DB)
}

export async function resetSystem(verification: ResetVerification, code: string, phrase: string): Promise<void> {
  const actor = assertPermission(RESET_PERMISSION)
  if (phrase !== RESET_PHRASE) throw new Error(`Escribe exactamente ${RESET_PHRASE} para continuar.`)
  if (verification.mode === 'email') {
    if (verification.challenge.to !== (await resetRecipient())) throw new Error('El correo del administrador cambió. Solicita un código nuevo.')
    await verifyMailChallenge(verification.challenge, code.trim())
  } else {
    await verifyPrimaryPin(code)
  }

  const admin = await primaryAdmin()
  const settings = cleanSettings(await getSettings())
  const now = String(Date.now())
  const meta: MetaEntry[] = [{ key: SEED_FLAG, value: now }, { key: PRODUCTION_FLAG, value: now }]
  const secret = await db.meta.get(SMTP_SECRET_KEY)
  if (secret) meta.push(secret)
  const session = actor.id === admin.id ? await db.meta.get('auth-session') : undefined
  if (session) meta.push(session)
  const recovery: Recovery = {
    key: 'pending',
    settings,
    admin: { ...admin, role: 'admin', primaryAdmin: true, active: true, roleId: undefined, roleName: undefined, extraRoleIds: undefined, permissions: adminPermissions(true), permissionsVersion: PERMISSIONS_VERSION },
    meta,
  }

  const store = recoveryDb()
  await store.table('pending').put(recovery)
  store.close()
  await suspendAutoBackup()
  await recreate(recovery)
  await Dexie.delete(RECOVERY_DB)
  if (!session) sessionStorage.clear()
  else sessionStorage.removeItem('ferrepos-active-role')
}
