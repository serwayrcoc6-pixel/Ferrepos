import { db } from './database'
import { assertPermission } from '../lib/access'
import { roundMoney } from '../lib/money'
import type { Category, Product, Warehouse } from '../types'
import { toStoredImage, type StoredImage } from '../lib/storedImage'

export async function ensureCatalog(): Promise<void> {
  const now = Date.now()
  if ((await db.warehouses.count()) === 0) {
    await db.warehouses.add({ name: 'Principal', active: true, updatedAt: now })
  }
  if ((await db.categories.count()) === 0) {
    await db.categories.add({ name: 'General', updatedAt: now })
  }

  const products = await db.products.toArray()
  const warehouses = await db.warehouses.toArray()
  const byName = new Map(warehouses.map((item) => [item.name, item]))
  for (const product of products) {
    if (!product.id) continue
    const warehouseName = product.warehouse || 'Principal'
    let warehouse = byName.get(warehouseName)
    if (!warehouse?.id) {
      const id = await db.warehouses.add({ name: warehouseName, active: true, updatedAt: now })
      warehouse = { id, name: warehouseName, active: true, updatedAt: now }
      byName.set(warehouseName, warehouse)
    }
    const categoryName = product.category || 'General'
    const category = await db.categories.where('name').equals(categoryName).first()
    if (!category) await db.categories.add({ name: categoryName, updatedAt: now })

    const existing = await db.warehouseStocks.where('[productId+warehouseId]').equals([product.id, warehouse.id!]).first()
    if (!existing) {
      const already = await db.warehouseStocks.where('productId').equals(product.id).count()
      if (already === 0) {
        await db.warehouseStocks.add({
          productId: product.id,
          warehouseId: warehouse.id!,
          qty: product.stock || 0,
          updatedAt: now,
        })
      }
    }
    if (!product.unit) {
      await db.products.update(product.id, {
        unit: 'Unidad',
        packSize: product.packSize || 0,
        packPrice: product.packPrice || 0,
        packLabel: product.packLabel || 'Caja',
      })
    }
  }
}

export async function ensureCategory(name: string): Promise<string> {
  const clean = name.trim() || 'General'
  const existing = await db.categories.where('name').equals(clean).first()
  if (!existing) await db.categories.add({ name: clean, updatedAt: Date.now() })
  return clean
}

export async function ensureWarehouse(name: string): Promise<Warehouse> {
  const clean = name.trim() || 'Principal'
  const existing = await db.warehouses.where('name').equals(clean).first()
  if (existing) return existing
  const id = await db.warehouses.add({ name: clean, active: true, updatedAt: Date.now() })
  return { id, name: clean, active: true, updatedAt: Date.now() }
}

async function pooledStock(): Promise<boolean> {
  const settings = await db.settings.get('main')
  return settings?.modules?.multiWarehouse === false
}

export async function warehouseQty(productId: number, warehouseName: string): Promise<number> {
  if (await pooledStock()) {
    const rows = await db.warehouseStocks.where('productId').equals(productId).toArray()
    return roundMoney(rows.reduce((sum, item) => sum + item.qty, 0))
  }
  const warehouse = await db.warehouses.where('name').equals(warehouseName).first()
  if (!warehouse?.id) return 0
  const row = await db.warehouseStocks.where('[productId+warehouseId]').equals([productId, warehouse.id]).first()
  return row?.qty ?? 0
}

export async function applyWarehouseDelta(productId: number, warehouseName: string, delta: number): Promise<number> {
  const warehouse = await ensureWarehouse(warehouseName)
  if (delta < 0 && (await pooledStock())) {
    const rows = await db.warehouseStocks.where('productId').equals(productId).toArray()
    const total = roundMoney(rows.reduce((sum, item) => sum + item.qty, 0))
    if (roundMoney(total + delta) < 0) {
      const product = await db.products.get(productId)
      throw new Error(`No hay stock suficiente de ${product?.name ?? 'producto'}.`)
    }
    let remaining = -delta
    rows.sort((a, b) => Number(b.warehouseId === warehouse.id) - Number(a.warehouseId === warehouse.id))
    for (const item of rows) {
      if (remaining <= 0 || !item.id) break
      const take = Math.min(item.qty, remaining)
      if (take <= 0) continue
      await db.warehouseStocks.update(item.id, { qty: roundMoney(item.qty - take), updatedAt: Date.now() })
      remaining = roundMoney(remaining - take)
    }
    const next = roundMoney(total + delta)
    await db.products.update(productId, { stock: next, updatedAt: Date.now(), syncStatus: 'pending' })
    return next
  }
  const row = await db.warehouseStocks.where('[productId+warehouseId]').equals([productId, warehouse.id!]).first()
  const next = roundMoney((row?.qty ?? 0) + delta)
  if (next < 0) {
    const product = await db.products.get(productId)
    throw new Error(`No hay stock suficiente de ${product?.name ?? 'producto'} en ${warehouse.name}.`)
  }
  if (row?.id) await db.warehouseStocks.update(row.id, { qty: next, updatedAt: Date.now() })
  else await db.warehouseStocks.add({ productId, warehouseId: warehouse.id!, qty: next, updatedAt: Date.now() })

  const rows = await db.warehouseStocks.where('productId').equals(productId).toArray()
  const total = roundMoney(rows.reduce((sum, item) => sum + item.qty, 0))
  await db.products.update(productId, { stock: total, updatedAt: Date.now(), syncStatus: 'pending' })
  return total
}

export async function setWarehouseQty(productId: number, warehouseName: string, qty: number): Promise<void> {
  const current = await warehouseQty(productId, warehouseName)
  await applyWarehouseDelta(productId, warehouseName, roundMoney(qty - current))
}

export async function saveCategory(name: string, id?: number, image?: { value?: StoredImage }): Promise<number> {
  assertPermission(id ? 'categoryEdit' : 'categoryCreate')
  const clean = name.trim()
  if (!clean) throw new Error('El nombre de la categoría es obligatorio.')
  const duplicate = await db.categories.where('name').equals(clean).first()
  if (duplicate && duplicate.id !== id) throw new Error('Esa categoría ya existe.')
  if (id) {
    const current = await db.categories.get(id)
    if (!current) throw new Error('La categoría ya no existe.')
    await db.categories.update(id, { name: clean, ...(image ? { image: await toStoredImage(image.value) } : {}), updatedAt: Date.now() })
    const products = await db.products.where('category').equals(current.name).toArray()
    for (const product of products) {
      if (product.id) await db.products.update(product.id, { category: clean, updatedAt: Date.now(), syncStatus: 'pending' })
    }
    return id
  }
  return db.categories.add({ name: clean, image: await toStoredImage(image?.value), updatedAt: Date.now() })
}

export async function setCategoryImage(id: number, image?: StoredImage): Promise<void> {
  assertPermission('categoryEdit')
  await db.categories.update(id, { image: await toStoredImage(image), updatedAt: Date.now() })
}

export async function deleteCategory(id: number): Promise<void> {
  assertPermission('categoryDelete')
  const current = await db.categories.get(id)
  if (!current) return
  if (current.name === 'General') throw new Error('La categoría General no se puede eliminar.')
  await ensureCategory('General')
  const products = await db.products.where('category').equals(current.name).toArray()
  for (const product of products) {
    if (product.id) await db.products.update(product.id, { category: 'General', updatedAt: Date.now(), syncStatus: 'pending' })
  }
  await db.categories.delete(id)
}

export async function saveWarehouse(input: { id?: number; name: string; address?: string; active: boolean }): Promise<number> {
  assertPermission('warehouses')
  const name = input.name.trim()
  if (!name) throw new Error('El nombre del almacén es obligatorio.')
  const duplicate = await db.warehouses.where('name').equals(name).first()
  if (duplicate && duplicate.id !== input.id) throw new Error('Ese almacén ya existe.')
  const record = { name, address: input.address?.trim() || undefined, active: input.active, updatedAt: Date.now() }
  if (input.id) {
    const current = await db.warehouses.get(input.id)
    if (!current) throw new Error('El almacén ya no existe.')
    await db.warehouses.update(input.id, record)
    if (current.name !== name) {
      const products = await db.products.where('warehouse').equals(current.name).toArray()
      for (const product of products) {
        if (product.id) await db.products.update(product.id, { warehouse: name, updatedAt: Date.now() })
      }
    }
    return input.id
  }
  return db.warehouses.add(record)
}

export async function transferStock(productId: number, fromName: string, toName: string, qty: number): Promise<void> {
  assertPermission('warehouses')
  if (await pooledStock()) throw new Error('Activa Múltiples Almacenes / Sucursales para trasladar stock.')
  if (qty <= 0) throw new Error('La cantidad debe ser mayor a cero.')
  if (fromName === toName) throw new Error('Elige dos almacenes distintos.')
  await applyWarehouseDelta(productId, fromName, -qty)
  await applyWarehouseDelta(productId, toName, qty)
  const product = await db.products.get(productId)
  await db.stockMoves.add({
    productId,
    productName: product?.name ?? 'Producto',
    type: 'out',
    qty,
    reason: `Traslado de ${fromName} a ${toName}`,
    createdAt: Date.now(),
  })
}

export function lineBaseQty(item: { qty: number; saleUnit?: string; packSize?: number; baseQty?: number }): number {
  if (item.saleUnit === 'pack') return roundMoney(item.qty * (item.packSize || 1))
  return item.qty
}

export function lineCost(item: { qty: number; purchasePrice: number; saleUnit?: string; packSize?: number; baseQty?: number }): number {
  return roundMoney(item.purchasePrice * lineBaseQty(item))
}

export function packAvailable(product: Product): boolean {
  return (product.packSize ?? 0) > 1 && (product.packPrice ?? 0) > 0
}

export type { Category }
