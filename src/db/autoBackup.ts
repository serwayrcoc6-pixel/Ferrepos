import Dexie, { type ObservabilitySet } from 'dexie'
import { isSupabaseConfigured } from '../lib/supabase'
import { DEFAULT_SYNC_SCHEDULE, syncSchedule } from '../lib/syncSchedule'
import { saveContinuousBackup, stopBackupWorker, WATCHED_TABLES } from './backup'
import { db, getSettings } from './database'
import { flushPendingSync, syncPending, type SyncResult } from './sync'

const watched = new Set<string>(WATCHED_TABLES)
const REASONS: [string, string][] = [['sales', 'venta'], ['purchases', 'compra'], ['products', 'producto']]
let dirty = false
let unacknowledged = false
let running: Promise<void> | null = null
let timer: number | undefined
let skipPrompt = false
let reason: string | undefined
let lastReason: { label?: string; at: number } = { at: 0 }
let options = { continuous: true, onExit: true, autoSync: true, schedule: DEFAULT_SYNC_SCHEDULE }

let lastActivity = Date.now()
let posBusy = false
let checkoutBusy = false

export function setPosActivity(state: { cartOpen: boolean; checkingOut: boolean }): void {
  posBusy = state.cartOpen
  checkoutBusy = state.checkingOut
}

export function allowUnload(): void {
  skipPrompt = true
}

let suspended = false

export async function suspendAutoBackup(): Promise<void> {
  suspended = true
  skipPrompt = true
  window.clearTimeout(timer)
  dirty = false
  if (running) await running
  stopBackupWorker()
}

export async function flushBackup(force = false): Promise<void> {
  window.clearTimeout(timer)
  if (suspended) return
  if (running) await running
  if (!dirty && !force) return
  dirty = false
  const label = reason ?? (Date.now() - lastReason.at < 15_000 ? lastReason.label : undefined)
  if (reason) lastReason = { label: reason, at: Date.now() }
  reason = undefined
  running = saveContinuousBackup(label)
    .then(() => undefined)
    .catch(() => {
      dirty = true
    })
    .finally(() => {
      running = null
    })
  await running
}

function whenIdle(task: () => void) {
  if ('requestIdleCallback' in window) window.requestIdleCallback(() => task(), { timeout: 3000 })
  else setTimeout(task, 50)
}

const onPos = () => window.location.pathname === '/caja'

function syncAllowed(): boolean {
  if (checkoutBusy) return false
  if (!onPos()) return true
  const quiet = Date.now() - lastActivity
  return posBusy ? quiet >= options.schedule.idleMinutes * 60_000 : quiet >= 20_000
}

export function startAutoBackup(onSync: (result: SyncResult) => void, onExitReminder: () => void): () => void {
  let active = true
  let syncing = false
  let lastAttempt = 0
  skipPrompt = false
  lastActivity = Date.now()

  const refreshOptions = async () => {
    const settings = await getSettings()
    options = { continuous: settings.backupContinuous !== false, onExit: settings.backupOnExit !== false, autoSync: settings.autoSync !== false, schedule: syncSchedule(settings) }
  }

  const checkSync = async () => {
    if (!active || suspended || syncing || !options.autoSync || !navigator.onLine || !isSupabaseConfigured() || !syncAllowed()) return
    const { mode, everyMinutes, idleMinutes } = options.schedule
    const now = Date.now()
    const lastSync = Number((await db.meta.get('last-sync-at'))?.value || 0)
    const since = Math.max(lastSync, lastAttempt)
    const intervalDue = mode !== 'idle' && now - since >= everyMinutes * 60_000
    const idleDue = mode !== 'interval' && now - lastActivity >= idleMinutes * 60_000 && lastAttempt < lastActivity
    if (!intervalDue && !idleDue) return
    if (!(await db.syncQueue.count())) return
    if (!active || syncing || !syncAllowed()) return
    syncing = true
    lastAttempt = now
    try {
      const result = await syncPending({ shouldContinue: () => active && syncAllowed() })
      if (active && !result.skipped && (result.pushed > 0 || !result.ok)) onSync(result)
      if (result.paused) lastAttempt = 0
    } catch {
      // The queue stays in IndexedDB and is retried on the next attempt.
    } finally {
      syncing = false
    }
  }

  const onMutation = (parts: ObservabilitySet) => {
    if (suspended) return
    const tables = Object.keys(parts).map((key) => key.split('/')[3])
    if (tables.includes('settings')) void refreshOptions()
    if (!tables.some((name) => watched.has(name))) return
    dirty = true
    const found = REASONS.find(([name]) => tables.includes(name))
    if (found && (!reason || found[0] !== 'products')) reason = found[1]
    window.clearTimeout(timer)
    timer = window.setTimeout(() => {
      whenIdle(() => {
        if (active && options.continuous) void flushBackup()
      })
    }, 1200)
    if (!syncing) unacknowledged = true
  }

  const onOnline = () => {
    if (options.continuous) void flushBackup()
    void checkSync()
  }

  const onActivity = () => {
    lastActivity = Date.now()
  }

  const flushOnClose = () => {
    if (options.continuous || options.onExit) void flushBackup()
    if (navigator.onLine) void flushPendingSync()
  }

  const onBeforeUnload = (event: BeforeUnloadEvent) => {
    if (skipPrompt) return
    const pending = dirty || running != null
    flushOnClose()
    if (!options.onExit || (!pending && !unacknowledged)) return
    unacknowledged = false
    event.preventDefault()
    event.returnValue = ''
    window.setTimeout(() => {
      if (active) onExitReminder()
    }, 300)
  }

  const onHide = () => {
    if (document.visibilityState === 'hidden') flushOnClose()
  }
  const onPageHide = () => {
    flushOnClose()
  }

  void refreshOptions().then(async () => {
    if (!active || !options.continuous) return
    const existing = await db.backups.filter((item) => item.continuous === true).count()
    if (!existing) whenIdle(() => void flushBackup(true))
  })

  const activityEvents = ['pointerdown', 'keydown', 'input', 'wheel'] as const
  for (const name of activityEvents) window.addEventListener(name, onActivity, { passive: true, capture: true })
  Dexie.on('storagemutated', onMutation)
  window.addEventListener('online', onOnline)
  window.addEventListener('beforeunload', onBeforeUnload)
  window.addEventListener('pagehide', onPageHide)
  document.addEventListener('visibilitychange', onHide)
  const interval = window.setInterval(() => void checkSync(), 15_000)
  const diskTimer = window.setInterval(() => {
    if (active && window.ferreposDesktop && options.continuous) void flushBackup(true)
  }, 5 * 60_000)
  const stopDesktopClose = window.ferreposDesktop?.onFlushBeforeClose?.(() => {
    void (async () => {
      flushOnClose()
      try {
        await flushBackup(true)
        await flushPendingSync()
      } finally {
        window.ferreposDesktop?.notifyCloseReady?.()
      }
    })()
  })

  return () => {
    active = false
    for (const name of activityEvents) window.removeEventListener(name, onActivity, { capture: true })
    Dexie.on.storagemutated.unsubscribe(onMutation)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('beforeunload', onBeforeUnload)
    window.removeEventListener('pagehide', onPageHide)
    document.removeEventListener('visibilitychange', onHide)
    window.clearInterval(interval)
    window.clearInterval(diskTimer)
    stopDesktopClose?.()
    if (options.continuous || options.onExit) void flushBackup()
  }
}
