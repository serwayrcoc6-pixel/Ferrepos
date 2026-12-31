import { registerSW } from 'virtual:pwa-register'
import { getDesktop } from './desktop'

const UPDATE_CHECK_MS = 60_000

let applyUpdate: ((reloadPage?: boolean) => Promise<void>) | undefined
let updateReady = false
const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

function markUpdateReady() {
  if (updateReady) return
  updateReady = true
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
    desktop.onUpdateReady(() => markUpdateReady())
    void desktop.checkForUpdates()
    applyUpdate = async () => {
      await desktop.installUpdate()
    }
    return
  }
  applyUpdate = registerSW({
    immediate: true,
    onNeedRefresh: markUpdateReady,
    onRegisteredSW(_swUrl, registration) {
      watchForUpdates(registration)
    },
  })
}

export function appUpdateReady() {
  return updateReady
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
