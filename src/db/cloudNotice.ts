const listeners = new Set<(pending: boolean) => void>()
let pending = false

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

export function subscribeCloudChanges(listener: (pending: boolean) => void): () => void {
  listeners.add(listener)
  listener(pending)
  return () => listeners.delete(listener)
}
