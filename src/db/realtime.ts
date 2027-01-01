import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { getDeviceId } from '../lib/deviceId'
import { getNegocioId } from '../lib/negocio'
import { db } from './database'
import { clearCloudChanges, countPendingNoticeUploads, markCloudChanges } from './cloudNotice'
import { pullCloudData } from './cloudPull'
import { syncPending } from './sync'

const REALTIME_TABLES = [
  'products', 'sales', 'customers', 'credits', 'credit_payments', 'settings', 'users', 'returns', 'quotes',
  'categories', 'warehouses', 'warehouse_stocks', 'suppliers', 'partners', 'shifts', 'cash_movements',
  'purchases', 'stock_moves', 'roles', 'capital_moves', 'payroll_employees', 'payroll_payments',
  'leave_requests', 'delivery_zones', 'vehicles', 'delivery_pickups', 'supplier_payments',
  'combos', 'warranties', 'campaigns',
]

const METADATA_KEYS = new Set(['updated_at', 'last_seen', 'heartbeat', 'pendiente_sincronizar', 'device_id'])

let channelName = ''
let stop: (() => void) | null = null
let pullTimer: number | undefined
let pollTimer: number | undefined
let bootTimer: number | undefined

function cloudReachable(): boolean {
  return navigator.onLine || Boolean(window.ferreposDesktop)
}

function extraDeviceId(row: Record<string, unknown> | null | undefined): string {
  const extra = row?.extra_data
  if (!extra || typeof extra !== 'object' || Array.isArray(extra)) return ''
  const value = (extra as Record<string, unknown>).device_id
  return typeof value === 'string' ? value : ''
}

function metadataOnly(payload: { eventType?: string; new?: Record<string, unknown>; old?: Record<string, unknown> }): boolean {
  if (payload.eventType !== 'UPDATE' || !payload.new || !payload.old) return false
  const keys = new Set([...Object.keys(payload.new), ...Object.keys(payload.old)])
  for (const key of keys) {
    if (METADATA_KEYS.has(key)) continue
    if (JSON.stringify(payload.new[key] ?? null) !== JSON.stringify(payload.old[key] ?? null)) return false
  }
  return true
}

function ownDeviceEvent(payload: { new?: Record<string, unknown>; old?: Record<string, unknown> }): boolean {
  const deviceId = getDeviceId()
  return extraDeviceId(payload.new) === deviceId || extraDeviceId(payload.old) === deviceId
}

async function settleCloudNotice(): Promise<void> {
  const uploads = await countPendingNoticeUploads()
  if (uploads > 0) {
    markCloudChanges()
    return
  }
  clearCloudChanges()
}

function schedulePull(table?: string) {
  window.clearTimeout(pullTimer)
  pullTimer = window.setTimeout(() => {
    void (async () => {
      await pullCloudData().catch(() => undefined)
      await settleCloudNotice()
    })()
  }, 250)
  void table
}

async function refreshFromCloud() {
  try {
    const queued = await db.syncQueue.count()
    if (queued > 0) await syncPending()
    else await pullCloudData()
  } catch {
    await pullCloudData().catch(() => undefined)
  }
  try {
    await settleCloudNotice()
  } catch {
    // El botón permanece en En línea si no hay pendientes locales.
  }
}

export function startRealtimeSync(): () => void {
  if (stop) return stop
  let active = true
  let channelStop: (() => void) | null = null

  const boot = async () => {
    if (!isSupabaseConfigured() || !cloudReachable()) return
    const supabase = getSupabase()
    const negocioId = await getNegocioId()
    if (!supabase || !negocioId || !active) return
    if (channelName === negocioId) return
    channelStop?.()
    channelName = negocioId
    let channel = supabase.channel(`negocio-${negocioId}`)
    for (const table of REALTIME_TABLES) {
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `negocio_id=eq.${negocioId}` }, (payload) => {
        const change = payload as { eventType?: string; new?: Record<string, unknown>; old?: Record<string, unknown> }
        if (ownDeviceEvent(change) || metadataOnly(change)) return
        schedulePull(table)
      })
    }
    channel.subscribe()
    channelStop = () => {
      channelName = ''
      void supabase.removeChannel(channel)
    }
  }

  void boot()
  void refreshFromCloud()
  bootTimer = window.setInterval(() => {
    void boot()
  }, 5000)
  pollTimer = window.setInterval(() => {
    if (!cloudReachable()) return
    void refreshFromCloud()
  }, 15000)

  const onOnline = () => {
    void refreshFromCloud()
    void boot()
  }
  window.addEventListener('online', onOnline)

  stop = () => {
    active = false
    window.clearTimeout(pullTimer)
    window.clearInterval(pollTimer)
    window.clearInterval(bootTimer)
    window.removeEventListener('online', onOnline)
    channelStop?.()
  }
  return () => {
    stop?.()
    stop = null
  }
}
