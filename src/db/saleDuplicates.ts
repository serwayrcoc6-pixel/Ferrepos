import { getNegocioId } from '../lib/negocio'
import { getSupabase } from '../lib/supabase'
import type { Sale, SaleLine } from '../types'
import { db } from './database'

function stamp(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return 0
}

function itemsKey(items: SaleLine[] | unknown): string {
  if (!Array.isArray(items)) return ''
  return items.map((item) => {
    const row = item as Partial<SaleLine>
    return `${row.productId ?? ''}:${row.qty ?? ''}:${row.unitPrice ?? ''}:${row.name ?? ''}`
  }).join(',')
}

export function saleFingerprint(sale: Pick<Sale, 'createdAt' | 'total' | 'items'>): string {
  const minute = Math.floor(sale.createdAt / 60000)
  return `${minute}|${sale.total}|${itemsKey(sale.items)}`
}

export function cloudSaleFingerprint(row: Record<string, unknown>): string {
  return saleFingerprint({
    createdAt: stamp(row.created_at),
    total: Number(row.total) || 0,
    items: Array.isArray(row.items) ? row.items as SaleLine[] : [],
  })
}

export async function cleanupDuplicateSales(): Promise<number> {
  const sales = (await db.sales.toArray()).sort((a, b) => (a.id ?? 0) - (b.id ?? 0))
  const keep = new Map<string, Sale>()
  const remove: Sale[] = []
  for (const sale of sales) {
    const key = saleFingerprint(sale)
    const current = keep.get(key)
    if (!current) {
      keep.set(key, sale)
      continue
    }
    remove.push(sale)
  }
  const ids = remove.map((sale) => sale.id).filter((id): id is number => Boolean(id))
  if (ids.length) {
    await db.transaction('rw', db.sales, db.syncQueue, db.meta, async () => {
      await db.sales.bulkDelete(ids)
      const queued = await db.syncQueue.where('entity').equals('sales').toArray()
      await db.syncQueue.bulkDelete(queued.filter((item) => ids.includes(item.localId)).map((item) => item.id!).filter(Boolean))
      const lastDeleted = Math.max(Number((await db.meta.get('last-deleted-sale'))?.value ?? 0), ...ids)
      await db.meta.put({ key: 'last-deleted-sale', value: String(lastDeleted) })
    })
  }

  const keptRemote = new Set(
    (await db.sales.toArray()).map((sale) => sale.remoteId).filter((id): id is string => Boolean(id)),
  )
  const supabase = getSupabase()
  if (!supabase) return ids.length
  const { employeeCloudWritesActive } = await import('./cloudWrite')
  if (await employeeCloudWritesActive()) return ids.length
  const negocioId = await getNegocioId()
  let query = supabase.from('sales').select('id, created_at, total, items, extra_data')
  if (negocioId) query = query.eq('negocio_id', negocioId)
  const remote = await query
  if (remote.error || !remote.data) return ids.length

  const cloudKeep = new Map<string, string>()
  const cloudRemove: string[] = []
  const rows = [...remote.data].sort((a, b) => stamp(a.created_at) - stamp(b.created_at))
  for (const row of rows) {
    const id = typeof row.id === 'string' ? row.id : ''
    if (!id) continue
    const key = cloudSaleFingerprint(row as Record<string, unknown>)
    const current = cloudKeep.get(key)
    if (!current) {
      cloudKeep.set(key, id)
      continue
    }
    if (keptRemote.has(id) && !keptRemote.has(current)) {
      cloudRemove.push(current)
      cloudKeep.set(key, id)
      continue
    }
    cloudRemove.push(id)
  }
  for (let index = 0; index < cloudRemove.length; index += 80) {
    const chunk = cloudRemove.slice(index, index + 80)
    let del = supabase.from('sales').delete().in('id', chunk)
    if (negocioId) del = del.eq('negocio_id', negocioId)
    await del
  }
  return ids.length + cloudRemove.length
}
