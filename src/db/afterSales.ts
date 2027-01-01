import { assertPermission } from '../lib/access'
import { roundMoney } from '../lib/money'
import type { DeliveryPickup, Sale, SaleReturn, Warranty, WarrantyStatus } from '../types'
import { applyWarehouseDelta, lineBaseQty } from './catalog'
import { db, enqueueSync, getSettings } from './database'

const DAY = 86_400_000

export function warrantyExpiry(sale: Sale, productId: number): number | null {
  const line = sale.items.find((item) => item.productId === productId)
  if (!line?.warrantyDays) return null
  return sale.createdAt + line.warrantyDays * DAY
}

export async function createWarranty(input: { saleId: number; productId: number; qty: number; issue: string }): Promise<number> {
  const actor = assertPermission('salesWarranties')
  if (!(await getSettings()).modules.returns) throw new Error('El módulo de devoluciones y garantías está desactivado.')
  const sale = await db.sales.get(input.saleId)
  if (!sale?.id) throw new Error('La venta ya no existe.')
  const line = sale.items.find((item) => item.productId === input.productId)
  if (!line) throw new Error('Ese producto no está en la venta.')
  const expiresAt = warrantyExpiry(sale, input.productId)
  if (!expiresAt) throw new Error('Este producto se vendió sin garantía.')
  if (expiresAt < Date.now()) throw new Error('La garantía de este producto ya venció.')
  if (input.qty <= 0 || input.qty > line.qty) throw new Error(`Indica una cantidad entre 1 y ${line.qty}.`)
  const issue = input.issue.trim()
  if (!issue) throw new Error('Describe la falla del producto.')
  const now = Date.now()
  const record: Warranty = {
    saleId: sale.id,
    productId: line.productId,
    productName: line.name,
    customerName: sale.customerName,
    qty: input.qty,
    issue,
    expiresAt,
    status: 'open',
    createdBy: actor.name,
    createdAt: now,
    updatedAt: now,
  }
  return db.warranties.add(record)
}

export async function updateWarranty(id: number, status: WarrantyStatus, resolution?: string): Promise<void> {
  assertPermission('salesWarranties')
  await db.transaction('rw', [db.warranties, db.sales, db.products, db.warehouses, db.warehouseStocks, db.stockMoves, db.syncQueue, db.settings, db.meta], async () => {
    const warranty = await db.warranties.get(id)
    if (!warranty) throw new Error('La garantía ya no existe.')
    if (warranty.status === 'replaced' || warranty.status === 'rejected') throw new Error('Esta garantía ya está cerrada.')
    if (status === 'replaced') {
      const sale = await db.sales.get(warranty.saleId)
      const product = await db.products.get(warranty.productId)
      if (!product?.id) throw new Error('El producto ya no está en inventario.')
      const line = sale?.items.find((item) => item.productId === warranty.productId)
      const qty = line?.saleUnit === 'pack' ? roundMoney(warranty.qty * (line.packSize || 1)) : warranty.qty
      const warehouse = sale?.warehouseName || product.warehouse || 'Principal'
      await applyWarehouseDelta(product.id, warehouse, -qty)
      await db.stockMoves.add({ productId: product.id, productName: product.name, type: 'out', qty, reason: `Reemplazo por garantía #${id}`, createdAt: Date.now() })
      await enqueueSync('products', product.id, 'upsert')
    }
    await db.warranties.update(id, { status, resolution: resolution?.trim() || warranty.resolution, updatedAt: Date.now() })
  })
}

export interface DeliveryBalance {
  productId: number
  name: string
  unit: string
  sold: number
  delivered: number
  pending: number
}

export function deliveryBalances(sale: Sale, pickups: DeliveryPickup[], returns: SaleReturn[]): DeliveryBalance[] {
  const map = new Map<number, DeliveryBalance>()
  const mixed = new Set(sale.items.filter((item) => sale.items.some((other) => other.productId === item.productId && (other.saleUnit ?? 'unit') !== (item.saleUnit ?? 'unit'))).map((item) => item.productId))
  const amount = (item: Sale['items'][number]) => (mixed.has(item.productId) ? lineBaseQty(item) : item.qty)
  for (const item of sale.items) {
    const unit = mixed.has(item.productId) ? sale.items.find((other) => other.productId === item.productId && other.saleUnit !== 'pack')?.unitLabel : item.unitLabel
    const current = map.get(item.productId) ?? { productId: item.productId, name: item.name, unit: unit ?? 'Unidad', sold: 0, delivered: 0, pending: 0 }
    current.sold = roundMoney(current.sold + amount(item))
    map.set(item.productId, current)
  }
  for (const entry of returns.filter((item) => item.saleId === sale.id)) {
    for (const item of entry.items) {
      const current = map.get(item.productId)
      if (current) current.sold = roundMoney(Math.max(0, current.sold - amount(item)))
    }
  }
  for (const pickup of pickups.filter((item) => item.saleId === sale.id)) {
    const current = map.get(pickup.productId)
    if (current) current.delivered = roundMoney(current.delivered + pickup.qty)
  }
  return [...map.values()].map((item) => ({ ...item, pending: roundMoney(Math.max(0, item.sold - item.delivered)) }))
}

export async function recordPickup(input: { saleId: number; items: { productId: number; qty: number }[]; receivedBy?: string }): Promise<void> {
  const actor = assertPermission('salesDeliveries')
  if (!(await getSettings()).modules.partialDelivery) throw new Error('El módulo de entrega por partes está desactivado.')
  const items = input.items.filter((item) => item.qty > 0)
  if (items.length === 0) throw new Error('Indica cuánto material se entrega.')
  await db.transaction('rw', [db.sales, db.deliveryPickups, db.returns], async () => {
    const sale = await db.sales.get(input.saleId)
    if (!sale?.id || !sale.partialDelivery) throw new Error('Esta venta no tiene entrega por partes.')
    const pickups = await db.deliveryPickups.where('saleId').equals(sale.id).toArray()
    const returns = await db.returns.where('saleId').equals(sale.id).toArray()
    const balances = deliveryBalances(sale, pickups, returns)
    const now = Date.now()
    for (const item of items) {
      const balance = balances.find((entry) => entry.productId === item.productId)
      if (!balance) throw new Error('Ese producto no está en la venta.')
      if (item.qty > balance.pending) throw new Error(`Solo quedan ${balance.pending} de ${balance.name} por entregar.`)
      balance.pending = roundMoney(balance.pending - item.qty)
      await db.deliveryPickups.add({
        saleId: sale.id,
        productId: item.productId,
        productName: balance.name,
        qty: roundMoney(item.qty),
        receivedBy: input.receivedBy?.trim() || sale.customerName,
        deliveredBy: actor.name,
        createdAt: now,
      })
    }
  })
}
