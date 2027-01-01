import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { getNegocioId } from '../lib/negocio'
import { readEmployeeTicket } from '../lib/employeeCloud'
import { db } from './database'
import { markCloudChanges } from './cloudNotice'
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

function schedulePull() {
  window.clearTimeout(pullTimer)
  pullTimer = window.setTimeout(() => {
    markCloudChanges()
    void pullCloudData().catch(() => undefined)
  }, 250)
}

async function detectRemoteChanges(): Promise<boolean> {
  const supabase = getSupabase()
  if (!supabase) return false
  const last = await db.meta.get('last-pull-at')
  const since = typeof last?.value === 'string' && last.value ? last.value : new Date(0).toISOString()
  const ticket = readEmployeeTicket()
  const rpc = await supabase.rpc('check_negocio_updates', {
    p_since: since,
    p_identifier: ticket?.identifier ?? null,
    p_password: ticket?.password ?? null,
    p_pin: ticket?.pin ?? null,
  })
  if (!rpc.error && typeof rpc.data === 'boolean') return rpc.data
  const negocioId = await getNegocioId()
  if (!negocioId) return false
  for (const table of REALTIME_TABLES) {
    const page = await supabase.from(table).select('updated_at').eq('negocio_id', negocioId).gt('updated_at', since).limit(1)
    if (!page.error && (page.data?.length ?? 0) > 0) return true
  }
  return false
}

async function refreshFromCloud() {
  try {
    await syncPending()
  } catch {
    await pullCloudData().catch(() => undefined)
  }
  try {
    if (await detectRemoteChanges()) {
      markCloudChanges()
      await pullCloudData().catch(() => undefined)
    }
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
        schedulePull()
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
