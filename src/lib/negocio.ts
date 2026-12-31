import { db } from '../db/database'
import { getSupabase } from './supabase'

export const NEGOCIO_META_KEY = 'negocio-id'

export function newNegocioId(): string {
  return crypto.randomUUID()
}

export async function getNegocioId(): Promise<string | undefined> {
  const stored = (await db.meta.get(NEGOCIO_META_KEY))?.value
  if (stored) return stored
  const user = await db.users.filter((item) => Boolean(item.negocioId)).first()
  return user?.negocioId
}

export async function setNegocioId(negocioId: string): Promise<void> {
  await db.meta.put({ key: NEGOCIO_META_KEY, value: negocioId })
}

export async function requireNegocioId(): Promise<string> {
  const current = await getNegocioId()
  if (current) return current
  throw new Error('Este dispositivo todavía no tiene un negocio asignado.')
}

export async function assertSameNegocio(remoteId?: string | null): Promise<string> {
  if (!remoteId) throw new Error('La cuenta no tiene un negocio asignado en la nube.')
  const local = await getNegocioId()
  if (local && local !== remoteId) {
    const products = await db.products.count()
    const sales = await db.sales.count()
    if (products > 0 || sales > 0) {
      throw new Error('Este dispositivo ya tiene otro negocio. Entra desde un equipo o navegador de ese negocio.')
    }
  }
  await setNegocioId(remoteId)
  return remoteId
}

export async function stampLocalNegocio(negocioId: string): Promise<void> {
  await setNegocioId(negocioId)
  const settings = await db.settings.get('main')
  if (settings) await db.settings.put({ ...settings, negocioId })
  await db.users.toCollection().modify((user) => {
    user.negocioId = user.negocioId || negocioId
  })
  await db.products.toCollection().modify((product) => {
    product.negocioId = product.negocioId || negocioId
  })
  await db.sales.toCollection().modify((sale) => {
    sale.negocioId = sale.negocioId || negocioId
  })
  await db.customers.toCollection().modify((customer) => {
    customer.negocioId = customer.negocioId || negocioId
  })
  await db.credits.toCollection().modify((credit) => {
    credit.negocioId = credit.negocioId || negocioId
  })
}

function asId(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

export async function resolveRemoteNegocio(email?: string): Promise<string | undefined> {
  const supabase = getSupabase()
  if (!supabase) return undefined
  const session = await supabase.auth.getSession()
  const uid = session.data.session?.user.id
  const sessionEmail = (email || session.data.session?.user.email || '').trim().toLowerCase()

  const mine = await supabase.rpc('my_negocio_id')
  if (!mine.error && asId(mine.data)) return asId(mine.data)

  const profile = await supabase.rpc('get_login_profile')
  if (!profile.error && profile.data && typeof profile.data === 'object' && !Array.isArray(profile.data)) {
    const fromProfile = asId((profile.data as { negocio_id?: unknown }).negocio_id)
    if (fromProfile) return fromProfile
  }

  if (uid) {
    const member = await supabase.from('negocio_miembros').select('negocio_id').eq('user_id', uid).limit(1)
    const fromMember = asId((member.data?.[0] as { negocio_id?: string } | undefined)?.negocio_id)
    if (fromMember) return fromMember
    const syncMember = await supabase.from('sync_members').select('negocio_id').eq('user_id', uid).limit(1)
    const fromSync = asId((syncMember.data?.[0] as { negocio_id?: string } | undefined)?.negocio_id)
    if (fromSync) return fromSync
  }

  if (sessionEmail) {
    const { data } = await supabase.from('users').select('negocio_id').ilike('email', sessionEmail).limit(1)
    const remote = asId((data?.[0] as { negocio_id?: string } | undefined)?.negocio_id)
    if (remote) return remote
  }

  const ensured = await supabase.rpc('ensure_negocio')
  if (!ensured.error && asId(ensured.data)) return asId(ensured.data)
  return undefined
}

export async function ensureLocalNegocio(): Promise<string | undefined> {
  const current = await getNegocioId()
  if (current) return current
  const remote = await resolveRemoteNegocio()
  if (remote) {
    await stampLocalNegocio(remote)
    return remote
  }
  const users = await db.users.count()
  const products = await db.products.count()
  if (users === 0 && products === 0) return undefined
  const created = newNegocioId()
  await stampLocalNegocio(created)
  return created
}
