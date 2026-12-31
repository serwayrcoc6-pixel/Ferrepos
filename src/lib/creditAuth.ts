import { db } from '../db/database'
import { can, verifyPin } from './auth'

export async function authorizeCreditOverride(pin: string): Promise<string> {
  const clean = pin.trim()
  if (!clean) throw new Error('Escribe el PIN de autorización.')
  const users = await db.users.toArray()
  for (const user of users) {
    if (!user.active || !can(user, 'creditOverride')) continue
    if (await verifyPin(clean, user.pinSalt, user.pinHash)) return user.name
  }
  throw new Error('PIN incorrecto o sin permiso para autorizar crédito con mora.')
}
