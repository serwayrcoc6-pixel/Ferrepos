import { ensureCatalog } from './catalog'
import { db, DEFAULT_SETTINGS } from './database'
import { migrateStoredImages } from './storedImages'
import { toStoredImage } from '../lib/storedImage'

export const SEED_FLAG = 'seeded-v1'
export const PRODUCTION_FLAG = 'production-mode'

async function ensureBusinessDefaults(): Promise<void> {
  const settings = await db.settings.get('main')
  await db.settings.put({ ...DEFAULT_SETTINGS, ...settings, logo: await toStoredImage(settings?.logo), logoLight: await toStoredImage(settings?.logoLight), id: 'main' })

  const admins = await db.users.where('role').equals('admin').toArray()
  if (admins.length && !admins.some((user) => user.primaryAdmin)) {
    const primary = admins.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))[0]
    if (primary?.id) await db.users.update(primary.id, { primaryAdmin: true })
  }
}

async function upgradeExistingCatalog(): Promise<void> {
  const products = await db.products.toArray()
  await db.transaction('rw', db.products, async () => {
    for (const product of products) {
      const needsUpgrade = !product.brand || !product.warehouse || !product.wholesalePrice
      if (!needsUpgrade && product.wholesaleMinQty) continue
      await db.products.update(product.id!, {
        brand: product.brand || 'Genérica',
        warehouse: product.warehouse || 'Principal',
        wholesalePrice: product.wholesalePrice || Math.round(product.salePrice * 0.9 * 100) / 100,
        wholesaleMinQty: product.wholesaleMinQty || 6,
      })
    }
  })

  const suppliers = await db.suppliers.toArray()
  const keepByName = new Map<string, number>()
  for (const supplier of suppliers) {
    if (!supplier.id) continue
    const keptId = keepByName.get(supplier.name)
    if (!keptId) {
      keepByName.set(supplier.name, supplier.id)
      continue
    }
    const kept = await db.suppliers.get(keptId)
    const purchases = await db.purchases.where('supplierId').equals(supplier.id).toArray()
    for (const purchase of purchases) {
      if (purchase.id) await db.purchases.update(purchase.id, { supplierId: keptId })
    }
    if (kept) {
      await db.suppliers.update(keptId, {
        balance: Math.round(((kept.balance || 0) + (supplier.balance || 0)) * 100) / 100,
        updatedAt: Date.now(),
      })
    }
    await db.suppliers.delete(supplier.id)
  }
}

let seedPromise: Promise<void> | null = null
let readyPromise: Promise<void> | null = null

export function ensureLocalReady(): Promise<void> {
  if (!readyPromise) {
    readyPromise = (async () => {
      const settings = await db.settings.get('main')
      if (!settings) await db.settings.put(DEFAULT_SETTINGS)
    })()
  }
  return readyPromise
}

export function ensureSeedData(): Promise<void> {
  if (!seedPromise) seedPromise = seedDatabase()
  return seedPromise
}

async function seedDatabase(): Promise<void> {
  const now = Date.now()
  await ensureLocalReady()
  await migrateStoredImages()
  if (!(await db.meta.get(SEED_FLAG))) await db.meta.put({ key: SEED_FLAG, value: String(now) })
  if (!(await db.meta.get(PRODUCTION_FLAG))) await db.meta.put({ key: PRODUCTION_FLAG, value: String(now) })
  await upgradeExistingCatalog()
  await ensureBusinessDefaults()
  await ensureCatalog()
}
