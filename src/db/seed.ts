import { ensureCatalog } from './catalog'
import { db, DEFAULT_SETTINGS } from './database'
import { hashPin, newSalt } from '../lib/auth'
import { ALL_PERMISSIONS } from '../types'
import type { Product, Sale } from '../types'
import { roundMoney } from '../lib/money'
import { toDateInput } from '../lib/dates'

export const SEED_FLAG = 'seeded-v1'
export const PRODUCTION_FLAG = 'production-mode'

interface SeedProduct {
  barcode: string
  name: string
  category: string
  brand: string
  warehouse: string
  purchasePrice: number
  salePrice: number
  wholesalePrice: number
  wholesaleMinQty: number
  stock: number
  minStock: number
  expiresAt?: string
  unit?: Product['unit']
  packSize?: number
  packPrice?: number
  packLabel?: string
  warrantyDays?: number
}

const CATALOG: SeedProduct[] = [
  { barcode: '7501000000011', name: 'Martillo de uña 16 oz', category: 'Herramientas', brand: 'Truper', warehouse: 'Principal', purchasePrice: 89, salePrice: 149, wholesalePrice: 132, wholesaleMinQty: 6, stock: 18, minStock: 6, warrantyDays: 90 },
  { barcode: '7501000000028', name: 'Destornillador Phillips #2', category: 'Herramientas', brand: 'Pretul', warehouse: 'Principal', purchasePrice: 22, salePrice: 45, wholesalePrice: 38, wholesaleMinQty: 10, stock: 34, minStock: 10 },
  { barcode: '7501000000035', name: 'Cinta métrica 5 m', category: 'Herramientas', brand: 'Truper', warehouse: 'Principal', purchasePrice: 38, salePrice: 79, wholesalePrice: 68, wholesaleMinQty: 6, stock: 12, minStock: 5 },
  { barcode: '7501000000042', name: 'Llave stillson 14"', category: 'Herramientas', brand: 'Truper', warehouse: 'Principal', purchasePrice: 165, salePrice: 289, wholesalePrice: 259, wholesaleMinQty: 3, stock: 4, minStock: 3 },
  { barcode: '7501000000059', name: 'Tornillos para madera 1"', category: 'Fijaciones', brand: 'Fiero', warehouse: 'Principal', purchasePrice: 0.4, salePrice: 0.7, wholesalePrice: 0.55, wholesaleMinQty: 100, stock: 900, minStock: 200, unit: 'Unidad', packSize: 100, packPrice: 55, packLabel: 'Caja' },
  { barcode: '7501000000066', name: 'Clavos 2.5"', category: 'Fijaciones', brand: 'Fiero', warehouse: 'Bodega', purchasePrice: 0.35, salePrice: 0.6, wholesalePrice: 0.5, wholesaleMinQty: 100, stock: 2100, minStock: 400, unit: 'Unidad', packSize: 100, packPrice: 48, packLabel: 'Caja' },
  { barcode: '7501000000073', name: 'Bisagra 3" par', category: 'Fijaciones', brand: 'Hermex', warehouse: 'Principal', purchasePrice: 14, salePrice: 29, wholesalePrice: 24, wholesaleMinQty: 12, stock: 40, minStock: 12 },
  { barcode: '7501000000080', name: 'Candado 40 mm', category: 'Cerrajería', brand: 'Hermex', warehouse: 'Principal', purchasePrice: 48, salePrice: 95, wholesalePrice: 82, wholesaleMinQty: 4, stock: 7, minStock: 4, warrantyDays: 180 },
  { barcode: '7501000000097', name: 'Cerradura de perilla', category: 'Cerrajería', brand: 'Hermex', warehouse: 'Principal', purchasePrice: 120, salePrice: 219, wholesalePrice: 195, wholesaleMinQty: 3, stock: 3, minStock: 4 },
  { barcode: '7501000000103', name: 'Pintura vinílica blanca 4 L', category: 'Pinturas', brand: 'Comex', warehouse: 'Bodega', purchasePrice: 210, salePrice: 349, wholesalePrice: 319, wholesaleMinQty: 4, stock: 6, minStock: 4, expiresAt: '2027-08-15' },
  { barcode: '7501000000110', name: 'Brocha 3"', category: 'Pinturas', brand: 'Truper', warehouse: 'Principal', purchasePrice: 18, salePrice: 39, wholesalePrice: 33, wholesaleMinQty: 8, stock: 25, minStock: 8 },
  { barcode: '7501000000127', name: 'Lija grano 120 pliego', category: 'Pinturas', brand: 'Fandeli', warehouse: 'Principal', purchasePrice: 4.5, salePrice: 9, wholesalePrice: 7.5, wholesaleMinQty: 20, stock: 80, minStock: 20 },
  { barcode: '7501000000134', name: 'Cable THW calibre 12 (metro)', category: 'Eléctrico', brand: 'Iusa', warehouse: 'Bodega', purchasePrice: 8.5, salePrice: 16, wholesalePrice: 13.5, wholesaleMinQty: 50, stock: 140, minStock: 40, unit: 'Metro' },
  { barcode: '7501000000141', name: 'Contacto dúplex', category: 'Eléctrico', brand: 'Iusa', warehouse: 'Principal', purchasePrice: 16, salePrice: 35, wholesalePrice: 29, wholesaleMinQty: 10, stock: 22, minStock: 8 },
  { barcode: '7501000000158', name: 'Foco LED 9W', category: 'Eléctrico', brand: 'Volteck', warehouse: 'Principal', purchasePrice: 19, salePrice: 42, wholesalePrice: 35, wholesaleMinQty: 12, stock: 5, minStock: 10, warrantyDays: 365 },
  { barcode: '7501000000165', name: 'Cinta de aislar negra', category: 'Eléctrico', brand: 'Truper', warehouse: 'Principal', purchasePrice: 7, salePrice: 15, wholesalePrice: 12, wholesaleMinQty: 12, stock: 30, minStock: 10 },
  { barcode: '7501000000172', name: 'Tubo PVC 1/2" (metro)', category: 'Plomería', brand: 'Amanco', warehouse: 'Bodega', purchasePrice: 11, salePrice: 22, wholesalePrice: 18, wholesaleMinQty: 20, stock: 60, minStock: 20, unit: 'Metro' },
  { barcode: '7501000000189', name: 'Pegamento PVC 250 ml', category: 'Plomería', brand: 'Amanco', warehouse: 'Principal', purchasePrice: 36, salePrice: 69, wholesalePrice: 59, wholesaleMinQty: 6, stock: 11, minStock: 5, expiresAt: '2027-03-01' },
  { barcode: '7501000000196', name: 'Silicona transparente', category: 'Adhesivos', brand: 'Sista', warehouse: 'Principal', purchasePrice: 42, salePrice: 79, wholesalePrice: 69, wholesaleMinQty: 6, stock: 2, minStock: 6, expiresAt: '2026-11-20' },
  { barcode: '7501000000202', name: 'Guantes de carnaza', category: 'Seguridad', brand: 'Truper', warehouse: 'Principal', purchasePrice: 35, salePrice: 69, wholesalePrice: 59, wholesaleMinQty: 6, stock: 14, minStock: 6 },
  { barcode: '7501000000219', name: 'Cemento gris 42.5 kg', category: 'Construcción', brand: 'Cemex', warehouse: 'Principal', purchasePrice: 190, salePrice: 245, wholesalePrice: 230, wholesaleMinQty: 20, stock: 80, minStock: 20, unit: 'Saco' },
  { barcode: '7501000000226', name: 'Block de concreto 15x20x40', category: 'Construcción', brand: 'Genérica', warehouse: 'Principal', purchasePrice: 11, salePrice: 16, wholesalePrice: 14, wholesaleMinQty: 100, stock: 400, minStock: 100 },
]

const SAMPLE_WEIGHTS: Record<string, number> = {
  '7501000000011': 0.7, '7501000000028': 0.15, '7501000000035': 0.25, '7501000000042': 1.4, '7501000000059': 0.003,
  '7501000000066': 0.004, '7501000000073': 0.2, '7501000000080': 0.3, '7501000000097': 0.6, '7501000000103': 5.5,
  '7501000000110': 0.1, '7501000000127': 0.02, '7501000000134': 0.04, '7501000000141': 0.08, '7501000000158': 0.06,
  '7501000000165': 0.07, '7501000000172': 0.25, '7501000000189': 0.3, '7501000000196': 0.35, '7501000000202': 0.2,
  '7501000000219': 42.5, '7501000000226': 13,
}

function todayAt(hour: number, minute: number): number {
  const date = new Date()
  date.setHours(hour, minute, 0, 0)
  const stamp = date.getTime()
  if (stamp > Date.now()) return Date.now() - 12 * 60 * 1000
  return stamp
}

async function ensureBusinessDefaults(): Promise<void> {
  const settings = await db.settings.get('main')
  await db.settings.put({ ...DEFAULT_SETTINGS, ...settings, id: 'main' })

  const admins = await db.users.where('role').equals('admin').toArray()
  if (admins.length && !admins.some((user) => user.primaryAdmin)) {
    const primary = admins.sort((a, b) => (a.id ?? 0) - (b.id ?? 0))[0]
    if (primary?.id) await db.users.update(primary.id, { primaryAdmin: true })
  }

  if ((await db.users.count()) === 0) {
    const pinSalt = newSalt()
    await db.users.add({
      name: 'Administrador',
      username: 'admin',
      pinSalt,
      pinHash: await hashPin('1234', pinSalt),
      role: 'admin',
      primaryAdmin: true,
      permissions: [...ALL_PERMISSIONS],
      active: true,
      createdAt: Date.now(),
      syncStatus: 'pending',
    })
  }

  if ((await db.partners.count()) === 0) {
    const now = Date.now()
    await db.partners.bulkAdd([
      { name: 'Socio A', percent: 60, active: true, updatedAt: now, syncStatus: 'pending' },
      { name: 'Socio B', percent: 40, active: true, updatedAt: now, syncStatus: 'pending' },
    ])
  }

  if ((await db.customers.count()) === 0) {
    const now = Date.now()
    await db.customers.add({
      name: 'Taller Mendoza',
      phone: '55 2200 1188',
      taxId: 'TME010101AB1',
      points: 40,
      createdAt: now,
      updatedAt: now,
      syncStatus: 'pending',
    })
  }

  const customer = await db.customers.where('name').equals('Taller Mendoza').first()
  const pointsFlag = await db.meta.get('sample-points-v1')
  if (!pointsFlag && customer?.id && customer.points === 0) {
    await db.customers.update(customer.id, { points: 40, updatedAt: Date.now() })
  }
  if (!pointsFlag) await db.meta.put({ key: 'sample-points-v1', value: '1' })

  if (customer?.id) {
    const creditSales = await db.sales.filter((sale) => sale.paymentMethod === 'credit' && sale.customerName === customer.name).toArray()
    for (const sale of creditSales) {
      if (sale.id && !sale.customerId) await db.sales.update(sale.id, { customerId: customer.id })
    }
    const existingCredit = await db.credits.where('customerName').equals(customer.name).first()
    if (!existingCredit && creditSales.length > 0) {
      const balance = creditSales.reduce((sum, sale) => sum + sale.total, 0)
      await db.credits.add({
        customerName: customer.name,
        phone: customer.phone,
        balance,
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
    }
  }
}

async function upgradeExistingCatalog(): Promise<void> {
  const byBarcode = new Map(CATALOG.map((item) => [item.barcode, item]))
  const products = await db.products.toArray()
  await db.transaction('rw', db.products, async () => {
    for (const product of products) {
      const seed = byBarcode.get(product.barcode)
      const needsUpgrade = !product.brand || !product.warehouse || !product.wholesalePrice
      if (!needsUpgrade && product.wholesaleMinQty) continue
      await db.products.update(product.id!, {
        brand: product.brand || seed?.brand || 'Genérica',
        warehouse: product.warehouse || seed?.warehouse || 'Principal',
        wholesalePrice: product.wholesalePrice || seed?.wholesalePrice || roundMoney(product.salePrice * 0.9),
        wholesaleMinQty: product.wholesaleMinQty || seed?.wholesaleMinQty || 6,
        expiresAt: product.expiresAt || seed?.expiresAt,
      })
    }
  })

  const defaults = [
    { name: 'Distribuidora del Norte', phone: '55 3000 1100' },
    { name: 'Aceros y Fijaciones SA', phone: '55 3000 2200' },
  ]
  for (const supplier of defaults) {
    const existing = await db.suppliers.where('name').equals(supplier.name).first()
    if (!existing) {
      await db.suppliers.add({
        ...supplier,
        balance: 0,
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
    }
  }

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

export function ensureSeedData(): Promise<void> {
  if (!seedPromise) seedPromise = seedDatabase()
  return seedPromise
}

async function seedDatabase(): Promise<void> {
  if (await db.meta.get(PRODUCTION_FLAG)) {
    const settings = await db.settings.get('main')
    await db.settings.put({ ...DEFAULT_SETTINGS, ...settings, id: 'main' })
    await ensureCatalog()
    return
  }
  const flag = await db.meta.get(SEED_FLAG)
  if (flag) {
    await upgradeExistingCatalog()
    await ensureBusinessDefaults()
    await ensureCatalog()
    return
  }

  const now = Date.now()
  let fresh = false
  await db.transaction('rw', db.products, db.sales, db.settings, db.meta, async () => {
    const existing = await db.products.count()
    fresh = existing === 0
    if (existing === 0) {
      const products: Product[] = CATALOG.map((item) => ({
        ...item,
        weight: SAMPLE_WEIGHTS[item.barcode],
        weightUnit: 'kg',
        createdAt: now,
        updatedAt: now,
        syncStatus: 'pending',
      }))
      await db.products.bulkAdd(products)
    }

    const settings = await db.settings.get('main')
    if (!settings) await db.settings.put(DEFAULT_SETTINGS)

    const salesCount = await db.sales.count()
    if (salesCount === 0) {
      const products = await db.products.toArray()
      const byBarcode = new Map(products.map((product) => [product.barcode, product]))
      const sampleSales = buildSampleSales(byBarcode)
      await db.sales.bulkAdd(sampleSales)
    }

    await db.meta.put({ key: SEED_FLAG, value: String(now) })
  })
  await upgradeExistingCatalog()
  await ensureBusinessDefaults()
  await ensureCatalog()
  if (fresh && (await db.combos.count()) === 0) {
    const hammer = await db.products.where('barcode').equals('7501000000011').first()
    const tape = await db.products.where('barcode').equals('7501000000035').first()
    if (hammer?.id && tape?.id) {
      await db.combos.add({
        name: 'Kit de ejemplo: martillo y cinta',
        items: [{ productId: hammer.id, name: hammer.name, qty: 1 }, { productId: tape.id, name: tape.name, qty: 1 }],
        price: 199,
        startsAt: toDateInput(now),
        endsAt: toDateInput(now + 30 * 86_400_000),
        active: true,
        updatedAt: now,
      })
    }
  }
}

function line(product: Product, qty: number) {
  return {
    productId: product.id!,
    barcode: product.barcode,
    name: product.name,
    qty,
    unitPrice: product.salePrice,
    purchasePrice: product.purchasePrice,
    priceMode: 'public' as const,
  }
}

function saleFrom(
  createdAt: number,
  items: Sale['items'],
  paymentMethod: Sale['paymentMethod'],
  extra?: Partial<Sale>,
): Sale {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0))
  const discountAmount = extra?.discountAmount ?? 0
  const total = roundMoney(subtotal - discountAmount)
  const amountPaid = extra?.amountPaid ?? total
  return {
    createdAt,
    items,
    subtotal,
    discountMode: extra?.discountMode ?? 'amount',
    discountValue: extra?.discountValue ?? 0,
    discountAmount,
    total,
    paymentMethod,
    amountPaid,
    change: roundMoney(Math.max(0, amountPaid - total)),
    customerName: extra?.customerName,
    customerPhone: extra?.customerPhone,
    cashierName: extra?.cashierName,
    syncStatus: 'pending',
  }
}

function buildSampleSales(byBarcode: Map<string, Product>): Sale[] {
  const hammer = byBarcode.get('7501000000011')
  const tape = byBarcode.get('7501000000035')
  const screws = byBarcode.get('7501000000059')
  const paint = byBarcode.get('7501000000103')
  const bulb = byBarcode.get('7501000000158')
  const cable = byBarcode.get('7501000000134')
  const gloves = byBarcode.get('7501000000202')
  if (!hammer || !tape || !screws || !paint || !bulb || !cable || !gloves) return []

  return [
    saleFrom(todayAt(9, 15), [line(hammer, 1), line(tape, 1)], 'cash', { amountPaid: 250, cashierName: 'Administrador' }),
    saleFrom(todayAt(11, 40), [line(screws, 2), line(gloves, 1)], 'card', { cashierName: 'Administrador' }),
    saleFrom(todayAt(13, 5), [line(paint, 1), line(cable, 8)], 'transfer', {
      discountMode: 'percent',
      discountValue: 5,
      discountAmount: roundMoney((349 + 16 * 8) * 0.05),
      cashierName: 'Administrador',
    }),
    saleFrom(todayAt(15, 20), [line(bulb, 2)], 'credit', {
      customerName: 'Taller Mendoza',
      customerPhone: '55 2200 1188',
      cashierName: 'Administrador',
    }),
  ]
}
