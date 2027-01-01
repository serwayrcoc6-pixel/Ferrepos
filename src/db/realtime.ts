import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { getNegocioId } from '../lib/negocio'
import { pullCloudData } from './cloudPull'
import { syncPending } from './sync'

const REALTIME_TABLES = [
  'products', 'sales', 'customers', 'credits', 'credit_payments', 'settings', 'users', 'returns', 'quotes',
  'categories', 'warehouses', 'warehouse_stocks', 'suppliers', 'partners', 'shifts', 'cash_movements',
  'purchases', 'stock_moves',
]

let channelName = ''
let stop: (() => void) | null = null
let pullTimer: number | undefined
let pollTimer: number | undefined
let bootTimer: number | undefined

function schedulePull() {
  window.clearTimeout(pullTimer)
  pullTimer = window.setTimeout(() => {
    void pullCloudData().catch(() => undefined)
  }, 250)
}

async function refreshFromCloud() {
  try {
    await syncPending()
  } catch {
    await pullCloudData().catch(() => undefined)
  }
}

export function startRealtimeSync(): () => void {
  if (stop) return stop
  let active = true
  let channelStop: (() => void) | null = null

  const boot = async () => {
    if (!isSupabaseConfigured() || !navigator.onLine) return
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
    if (!navigator.onLine) return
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
