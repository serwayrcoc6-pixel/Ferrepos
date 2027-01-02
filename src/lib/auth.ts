import { compare } from 'bcryptjs'
import type { AppUser, Permission } from '../types'
import { ALL_PERMISSIONS, PERMISSION_TREE } from '../types'
import { SETTINGS_TAB_PERMISSIONS } from './accessCatalog'

const PIN_ITERATIONS = 120_000

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

async function legacyHash(pin: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${pin}`)
  const digest = await crypto.subtle.digest('SHA-256', data)
  return toHex(digest)
}

export async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin.trim()), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: new TextEncoder().encode(salt),
      iterations: PIN_ITERATIONS,
      hash: 'SHA-256',
    },
    key,
    256,
  )
  return `pbkdf2$${PIN_ITERATIONS}$${toHex(bits)}`
}

export function isBcryptHash(stored?: string | null): boolean {
  return /^\$2[aby]\$/.test((stored ?? '').trim())
}

export async function verifyPin(pin: string, salt: string, stored: string): Promise<boolean> {
  const clean = pin.trim()
  const saved = stored.trim()
  if (!saved) return false
  if (isBcryptHash(saved)) return compare(clean, saved)
  if (/^\d{4}(\d{2})?$/.test(saved)) return saved === clean
  if (!salt) return saved === clean
  if (saved.toLowerCase().startsWith('pbkdf2$')) {
    const next = await hashPin(clean, salt)
    return next.toLowerCase() === saved.toLowerCase()
  }
  return (await legacyHash(clean, salt)) === saved.toLowerCase()
}

export function secretFormatMeta(hash?: string, salt?: string): { kind: string; hashLen: number; saltLen: number; hexLower: boolean | null } {
  const saved = (hash ?? '').trim()
  const kind = !saved
    ? 'empty'
    : saved.toLowerCase().startsWith('pbkdf2$')
      ? saved.toLowerCase().split('$').slice(0, 2).join('$')
      : /^\d{4}(\d{2})?$/.test(saved)
        ? 'plain-pin'
        : 'legacy-or-plain'
  return {
    kind,
    hashLen: saved.length,
    saltLen: (salt ?? '').trim().length,
    hexLower: saved.toLowerCase().startsWith('pbkdf2$') ? saved === saved.toLowerCase() : null,
  }
}

export function pinHashNeedsUpgrade(stored: string): boolean {
  return !stored.startsWith('pbkdf2$')
}

export function newSalt(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return Array.from(bytes)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
}

export function cleanAccessPin(pin: string): string {
  const clean = pin.trim()
  if (!/^\d{4}(\d{2})?$/.test(clean)) throw new Error('El PIN debe tener 4 o 6 dígitos.')
  return clean
}

export type IdleLockMinutes = 0 | 5 | 15

export function idleLockMinutes(value: unknown): IdleLockMinutes {
  return value === 5 || value === 15 ? value : 0
}

export const PERMISSIONS_VERSION = 7

const LEGACY: Permission[] = ['reports', 'pos', 'sales', 'cash', 'expenses', 'inventory', 'editPrices', 'purchases', 'clients', 'quotes', 'settings', 'users', 'profits']
const V2_CHILDREN: Partial<Record<Permission, Permission[]>> = {
  reports: ['reportSummary', 'reportSales', 'reportProfits', 'reportInvestment', 'reportPurchases', 'reportExpenses', 'reportInventory', 'reportExport'],
  pos: ['posDiscount', 'posWholesale', 'posCredit', 'posDelivery'],
  sales: ['salesReturns', 'salesWarranties', 'salesDeliveries'],
  inventory: ['stockAdjust', 'productDelete', 'warehouses', 'categories', 'combos'],
  purchases: ['suppliers', 'supplierPayments'],
  clients: ['creditPayments'],
  quotes: ['quoteConvert'],
}
const V4_GRANTS: [Permission, Permission[]][] = [
  ['inventory', ['productEdit']],
  ['editPrices', ['productCreate', 'editCost']],
  ['stockAdjust', ['stockDecrease']],
  ['categories', ['categoryCreate', 'categoryEdit', 'categoryDelete']],
  ['sales', ['salesEdit', 'salesPay', 'salesExport']],
  ['cash', ['cashCreate', 'cashEdit', 'cashExport']],
  ['purchases', ['purchaseCreate', 'purchaseExport']],
  ['clients', ['clientCreate', 'clientEdit', 'clientExport']],
]
const ADMIN_SECTIONS: Permission[] = ['settings', 'creditSettings', 'freight', 'units', 'users']
const PARENT_OF = new Map<Permission, Permission>(
  PERMISSION_TREE.flatMap((group) => (group.parent ? [...group.children, ...(group.extra ?? [])].map((child) => [child, group.parent!] as [Permission, Permission]) : [])),
)
// Selling does not require access to the sales history.
PARENT_OF.delete('pos')
PARENT_OF.delete('cashDrawer')
for (const child of ['posDiscount', 'posWholesale', 'posCredit', 'posDelivery', 'creditOverride'] as Permission[]) PARENT_OF.set(child, 'pos')

export function permissionParent(permission: Permission): Permission | undefined {
  return PARENT_OF.get(permission)
}

export function effectivePermissions(source: { permissions: Permission[]; permissionsVersion?: number }): Permission[] {
  const list = source.permissions ?? []
  const version = source.permissionsVersion ?? 1
  if (version >= PERMISSIONS_VERSION) return list
  const next = new Set<Permission>(list)
  if (version < 2) {
    for (const [parent, children] of Object.entries(V2_CHILDREN) as [Permission, Permission[]][]) {
      if (!next.has(parent)) continue
      for (const child of children) {
        if (LEGACY.includes(child)) continue
        if ((child === 'reportProfits' || child === 'reportInvestment') && !next.has('profits')) continue
        next.add(child)
      }
    }
  }
  if (version < 3 && (next.has('profits') || next.has('reportProfits'))) {
    if (next.has('sales')) next.add('marginsSales')
    if (next.has('reports')) next.add('marginsSummary')
  }
  if ((list as string[]).includes('marginsProducts')) next.add('profits')
  for (const [source, grants] of V4_GRANTS) {
    if (next.has(source)) for (const grant of grants) next.add(grant)
  }
  if (next.has('expenses')) {
    next.add('cash')
    if (next.has('reports')) next.add('reportCreate')
  }
  if (next.has('combos') && !next.has('editPrices')) next.delete('combos')
  if (ADMIN_SECTIONS.some((item) => next.has(item))) {
    for (const grant of ['adminView', 'adminCreate', 'adminEdit', 'adminDelete', 'adminExport'] as Permission[]) next.add(grant)
  }
  if (version < 6) {
    if (next.has('sales') || next.has('salesReturns') || next.has('salesWarranties')) next.add('returns')
    if (next.has('inventory')) next.add('expirations')
    if (next.has('settings')) {
      next.add('pdfDesign')
      for (const tab of SETTINGS_TAB_PERMISSIONS) next.add(tab)
    }
    if (next.has('systemReset')) next.add('backups')
  }
  if (version < 7 && next.has('settings')) next.add('settingsSonidos')
  return [...next].filter((item) => ALL_PERMISSIONS.includes(item))
}

export const RESET_PERMISSION: Permission = 'systemReset'

export function adminPermissions(reset = false): Permission[] {
  return ALL_PERMISSIONS.filter((permission) => permission !== RESET_PERMISSION || reset)
}

export function can(user: AppUser | null, permission: Permission): boolean {
  if (!user || !user.active) return false
  if (user.role === 'admin') return permission !== RESET_PERMISSION || Boolean(user.primaryAdmin) || (user.permissions ?? []).includes(RESET_PERMISSION)
  const list = effectivePermissions(user)
  if (!list.includes(permission)) return false
  const parent = PARENT_OF.get(permission)
  return !parent || list.includes(parent)
}

export function isAdmin(user: AppUser | null): boolean {
  return Boolean(user?.active && user.role === 'admin')
}

export function normalizePermissions(role: AppUser['role'], permissions: Permission[]): Permission[] {
  if (role === 'admin') return adminPermissions(permissions.includes(RESET_PERMISSION))
  return ALL_PERMISSIONS.filter((permission) => {
    if (!permissions.includes(permission)) return false
    const parent = PARENT_OF.get(permission)
    return !parent || permissions.includes(parent)
  })
}
