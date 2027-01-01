import { registerSW } from 'virtual:pwa-register'
import { fetchLatestChangelog, type AppChangelog } from './changelog'
import { getDesktop } from './desktop'

const UPDATE_CHECK_MS = 60_000

export interface AppUpdateState {
  ready: boolean
  version: string
  notes: AppChangelog | null
}

let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | undefined
let updateState: AppUpdateState = { ready: false, version: '', notes: null }
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

async function markUpdateReady(version = '') {
  if (updateState.ready && updateState.notes) return
  const notes = await fetchLatestChangelog()
  updateState = {
    ready: true,
    version: version || notes.version,
    notes,
  }
  emit()
}

function watchForUpdates(registration: ServiceWorkerRegistration | undefined) {
  if (!registration) return
  const check = () => {
    if (document.visibilityState === 'visible') void registration.update()
  }
  window.setInterval(check, UPDATE_CHECK_MS)
  document.addEventListener('visibilitychange', check)
  window.addEventListener('focus', check)
  window.addEventListener('online', check)
}

export function startAppUpdates() {
  const desktop = getDesktop()
  if (desktop) {
    desktop.onUpdateReady((info) => {
      void markUpdateReady(info.version ? `v${info.version.replace(/^v/, '')}` : '')
    })
    void desktop.checkForUpdates()
    applyUpdate = async () => {
      await desktop.installUpdate()
    }
    return
  }
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh: () => {
      void markUpdateReady()
    },
    onRegisteredSW(_swUrl, registration) {
      watchForUpdates(registration)
    },
  })
}

export function appUpdateState() {
  return updateState
}

export function appUpdateReady() {
  return updateState.ready
}

export function subscribeAppUpdate(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export async function applyAppUpdate() {
  await applyUpdate?.()
}
