import { db } from '../db/database'
import { can, isAdmin } from './auth'
import type { AppUser, Permission } from '../types'

const SESSION_KEY = 'ferrepos-session'
const SESSION_META = 'auth-session'

interface StoredSession {
  userId: number
  tokenHash: string
  createdAt: number
}

let actor: AppUser | null = null

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return toHex(digest)
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return toHex(bytes.buffer)
}

export function currentActor(): AppUser | null {
  return actor
}

export function setActor(user: AppUser | null): void {
  actor = user?.active ? user : null
}

export function assertSignedIn(): AppUser {
  if (!actor?.active) throw new Error('Inicia sesión para continuar.')
  return actor
}

export function assertPermission(permission: Permission): AppUser {
  const user = assertSignedIn()
  if (!can(user, permission)) throw new Error('No tienes permiso para esta acción.')
  return user
}

export function assertAnyPermission(...permissions: Permission[]): AppUser {
  const user = assertSignedIn()
  if (!permissions.some((permission) => can(user, permission))) throw new Error('No tienes permiso para esta acción.')
  return user
}

export function assertAdmin(): AppUser {
  const user = assertSignedIn()
  if (!isAdmin(user)) throw new Error('Solo el administrador puede hacer esto.')
  return user
}

export async function startSession(user: AppUser): Promise<void> {
  if (!user.id || !user.active) throw new Error('No se pudo iniciar sesión.')
  const token = newToken()
  const record: StoredSession = {
    userId: user.id,
    tokenHash: await hashToken(token),
    createdAt: Date.now(),
  }
  await db.meta.put({ key: SESSION_META, value: JSON.stringify(record) })
  sessionStorage.setItem(SESSION_KEY, token)
  setActor(user)
}

export async function restoreSession(): Promise<AppUser | null> {
  const token = sessionStorage.getItem(SESSION_KEY)
  const stored = await db.meta.get(SESSION_META)
  if (!token || !stored) {
    await endSession()
    return null
  }
  let record: StoredSession
  try {
    record = JSON.parse(stored.value) as StoredSession
  } catch {
    await endSession()
    return null
  }
  if (!record.userId || record.tokenHash !== (await hashToken(token))) {
    await endSession()
    return null
  }
  const user = await db.users.get(record.userId)
  if (!user?.active) {
    await endSession()
    return null
  }
  setActor(user)
  return user
}

export async function endSession(): Promise<void> {
  sessionStorage.removeItem(SESSION_KEY)
  await db.meta.delete(SESSION_META)
  setActor(null)
}
