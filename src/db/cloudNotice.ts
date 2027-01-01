import { db } from './database'

const listeners = new Set<(pending: boolean) => void>()
let pending = false

export const NOTICE_QUEUE_ENTITIES = new Set(['sales', 'purchases', 'quotes', 'products'])
export const NOTICE_TABLES = new Set(['sales', 'purchases', 'cash_movements', 'quotes', 'products', 'warehouse_stocks', 'settings'])
export const SETTINGS_PENDING_KEY = 'settings-pending-sync'

export function cloudChangesPending(): boolean {
  return pending
}

export function markCloudChanges(): void {
  if (pending) return
  pending = true
  listeners.forEach((listener) => listener(true))
}

export function clearCloudChanges(): void {
  if (!pending) return
  pending = false
  listeners.forEach((listener) => listener(false))
}

let ignoreOwnWritesUntil = 0

export function ignoreOwnCloudWrites(ms = 8000): void {
  ignoreOwnWritesUntil = Date.now() + ms
}

export function ownCloudWritesIgnored(): boolean {
  return Date.now() < ignoreOwnWritesUntil
}

export function subscribeCloudChanges(listener: (pending: boolean) => void): () => void {
  listeners.add(listener)
  listener(pending)
  return () => listeners.delete(listener)
}

export async function markSettingsPendingSync(): Promise<void> {
  await db.meta.put({ key: SETTINGS_PENDING_KEY, value: '1' })
}

export async function clearSettingsPendingSync(): Promise<void> {
  await db.meta.delete(SETTINGS_PENDING_KEY)
}

export async function countPendingNoticeUploads(): Promise<number> {
  const [queue, sales, products, quotes, purchases, expenses, settings] = await Promise.all([
    db.syncQueue.filter((item) => NOTICE_QUEUE_ENTITIES.has(item.entity)).count(),
    db.sales.where('syncStatus').equals('pending').count(),
    db.products.where('syncStatus').equals('pending').count(),
    db.quotes.filter((item) => item.syncStatus === 'pending').count(),
    db.purchases.filter((item) => item.syncStatus === 'pending').count(),
    db.cashMovements.filter((item) => item.syncStatus === 'pending').count(),
    db.meta.get(SETTINGS_PENDING_KEY),
  ])
  return queue + sales + products + quotes + purchases + expenses + (settings?.value === '1' ? 1 : 0)
}
