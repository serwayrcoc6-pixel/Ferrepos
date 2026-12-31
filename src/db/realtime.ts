import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import { getNegocioId } from '../lib/negocio'
import { pullCloudData } from './cloudPull'
import { syncPending } from './sync'

let channelName = ''
let stop: (() => void) | null = null
let pullTimer: number | undefined

function schedulePull() {
  window.clearTimeout(pullTimer)
  pullTimer = window.setTimeout(() => {
    void pullCloudData().catch(() => undefined)
  }, 250)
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
    const tables = ['products', 'sales', 'customers', 'credits', 'credit_payments', 'settings', 'users', 'returns', 'quotes']
    let channel = supabase.channel(`negocio-${negocioId}`)
    for (const table of tables) {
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
  const onOnline = () => {
    void syncPending().catch(() => undefined)
    void pullCloudData().catch(() => undefined)
    void boot()
  }
  window.addEventListener('online', onOnline)

  stop = () => {
    active = false
    window.clearTimeout(pullTimer)
    window.removeEventListener('online', onOnline)
    channelStop?.()
  }
  return () => {
    stop?.()
    stop = null
  }
}
