import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { getNegocioId } from '../lib/negocio'
import { readEmployeeTicket } from '../lib/employeeCloud'
import { db } from './database'
import { clearCloudChanges, countPendingNoticeUploads, markCloudChanges, NOTICE_TABLES, ownCloudWritesIgnored } from './cloudNotice'
import { pullCloudData } from './cloudPull'
import { syncPending } from './sync'

const REALTIME_TABLES = [
  'products', 'sales', 'customers', 'credits', 'credit_payments', 'settings', 'users', 'returns', 'quotes',
  'categories', 'warehouses', 'warehouse_stocks', 'suppliers', 'partners', 'shifts', 'cash_movements',
  'purchases', 'stock_moves', 'roles', 'capital_moves', 'payroll_employees', 'payroll_payments',
  'leave_requests', 'delivery_zones', 'vehicles', 'delivery_pickups', 'supplier_payments',
  'combos', 'warranties', 'campaigns',
]

let channelName = ''
let stop: (() => void) | null = null
let pullTimer: number | undefined
let pollTimer: number | undefined
let bootTimer: number | undefined

function cloudReachable(): boolean {
  return navigator.onLine || Boolean(window.ferreposDesktop)
}

async function settleCloudNotice(): Promise<void> {
  const uploads = await countPendingNoticeUploads()
  if (uploads > 0) {
    markCloudChanges()
    return
  }
  const remote = await detectRemoteChanges().catch(() => false)
  if (remote) {
    markCloudChanges()
    return
  }
  clearCloudChanges()
}

function schedulePull(table?: string) {
  window.clearTimeout(pullTimer)
  pullTimer = window.setTimeout(() => {
    void (async () => {
      if (!ownCloudWritesIgnored() && table && NOTICE_TABLES.has(table)) {
        const remote = await detectRemoteChanges().catch(() => false)
        if (remote) markCloudChanges()
      }
      await pullCloudData().catch(() => undefined)
      if (!ownCloudWritesIgnored()) await settleCloudNotice()
      else clearCloudChanges()
    })()
  }, 250)
}

async function detectRemoteChanges(): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase) return false
  const last = await db.meta.get('last-pull-at')
  const since = typeof last?.value === 'string' && last.value ? last.value : new Date(0).toISOString()
  const negocioId = await getNegocioId()
  if (negocioId) {
    let readable = true
    for (const table of NOTICE_TABLES) {
      const page = await supabase.from(table).select('updated_at').eq('negocio_id', negocioId).gt('updated_at', since).limit(1)
      if (page.error) {
        readable = false
        break
      }
      if ((page.data?.length ?? 0) > 0) return true
    }
    if (readable) return false
  }
  const ticket = readEmployeeTicket()
  const rpc = await supabase.rpc('check_negocio_updates', {
    p_since: since,
    p_identifier: ticket?.identifier ?? null,
    p_password: ticket?.password ?? null,
    p_pin: ticket?.pin ?? null,
  })
  return !rpc.error && rpc.data === true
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
    if (!ownCloudWritesIgnored() && await detectRemoteChanges()) {
      markCloudChanges()
      await pullCloudData().catch(() => undefined)
    }
    if (!ownCloudWritesIgnored()) await settleCloudNotice()
    else clearCloudChanges()
  } catch {
    // El aviso visual se mantiene si la comprobación periódica no puede leer la nube.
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
      channel = channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `negocio_id=eq.${negocioId}` }, () => {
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
