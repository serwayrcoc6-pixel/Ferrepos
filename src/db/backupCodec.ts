import type { AppUser, MetaEntry } from '../types'

export const BACKUP_TABLES = [
  'products',
  'sales',
  'credits',
  'creditPayments',
  'shifts',
  'cashMovements',
  'suppliers',
  'purchases',
  'stockMoves',
  'settings',
  'meta',
  'users',
  'partners',
  'customers',
  'quotes',
  'returns',
  'categories',
  'warehouses',
  'warehouseStocks',
  'supplierPayments',
  'capitalMoves',
  'roles',
  'heldCarts',
  'combos',
  'warranties',
  'deliveryPickups',
  'payrollEmployees',
  'payrollPayments',
  'leaveRequests',
  'campaigns',
] as const

async function blobToData(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk))
  }
  return `data:${blob.type || 'application/octet-stream'};base64,${btoa(binary)}`
}

async function encodeValue(value: unknown): Promise<unknown> {
  if (value instanceof Blob) return { __blob: await blobToData(value) }
  if (Array.isArray(value)) return Promise.all(value.map((item) => encodeValue(item)))
  if (value && typeof value === 'object') {
    const entries = await Promise.all(Object.entries(value).map(async ([key, item]) => [key, await encodeValue(item)]))
    return Object.fromEntries(entries)
  }
  return value
}

export const SMTP_SECRET_KEY = 'smtp-secret'
export const PRIVATE_META = ['auth-session', SMTP_SECRET_KEY, 'mail-queue', 'mail-log']

export function withoutCredentials(user: AppUser): Omit<AppUser, 'pinSalt' | 'pinHash'> {
  const { pinSalt: _salt, pinHash: _hash, ...rest } = user
  return rest
}

export async function encodeBackup(read: (name: string) => Promise<unknown[]>, includeCredentials: boolean, pause?: () => Promise<void>): Promise<string> {
  const parts: string[] = []
  for (const name of BACKUP_TABLES) {
    let rows = await read(name)
    if (name === 'meta') rows = (rows as MetaEntry[]).filter((row) => !PRIVATE_META.includes(row.key))
    if (name === 'users' && !includeCredentials) rows = (rows as AppUser[]).map(withoutCredentials)
    parts.push(`${JSON.stringify(name)}:${JSON.stringify(await encodeValue(rows))}`)
    if (pause) await pause()
  }
  return `{"app":"FerrePOS","version":1,"createdAt":${Date.now()},"tables":{${parts.join(',')}}}`
}
