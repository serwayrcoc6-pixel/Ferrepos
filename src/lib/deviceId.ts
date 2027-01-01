const DEVICE_KEY = 'ferrepos-device-id'

export function getDeviceId(): string {
  try {
    const existing = localStorage.getItem(DEVICE_KEY)
    if (existing) return existing
    const next = crypto.randomUUID()
    localStorage.setItem(DEVICE_KEY, next)
    return next
  } catch {
    return 'local-device'
  }
}
