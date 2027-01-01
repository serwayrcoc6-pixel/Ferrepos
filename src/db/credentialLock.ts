const heldUntil = new Map<number, number>()

export function holdUserCredentials(userId: number, ms = 5 * 60_000): void {
  heldUntil.set(userId, Date.now() + ms)
}

export function releaseUserCredentials(userId: number): void {
  heldUntil.delete(userId)
}

export function userCredentialsHeld(userId?: number): boolean {
  if (!userId) return false
  const until = heldUntil.get(userId) ?? 0
  if (until <= Date.now()) {
    heldUntil.delete(userId)
    return false
  }
  return true
}
