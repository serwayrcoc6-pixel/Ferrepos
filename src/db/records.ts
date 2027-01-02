import { assertAnyPermission, assertPermission } from '../lib/access'
import { DOWN_PAYMENT_METHODS } from '../lib/credit'
import { saleFolio } from '../lib/folio'
import { roundMoney } from '../lib/money'
import type { CodInfo, DownPaymentMethod } from '../types'
import { applyWarehouseDelta, lineBaseQty } from './catalog'
import { db, enqueueSync } from './database'

export async function updateSaleDetails(id: number, input: { customerPhone?: string; deliveryAt?: number }): Promise<void> {
  assertPermission('salesEdit')
  const sale = await db.sales.get(id)
  if (!sale) throw new Error('La venta ya no existe.')
  if (input.deliveryAt !== undefined && !Number.isFinite(input.deliveryAt)) throw new Error('Indica una fecha de entrega válida.')
  await db.sales.update(id, {
    customerPhone: input.customerPhone?.trim() || undefined,
    deliveryAt: sale.deliveryMode === 'delivery' && input.deliveryAt ? input.deliveryAt : sale.deliveryAt,
    syncStatus: 'pending',
  })
  await enqueueSync('sales', id, 'upsert')
}

export async function deleteSale(id: number): Promise<void> {
  assertPermission('salesDelete')
  await db.transaction('rw', [db.sales, db.products, db.returns, db.warranties, db.deliveryPickups, db.credits, db.customers, db.shifts, db.quotes, db.stockMoves, db.syncQueue, db.warehouses, db.warehouseStocks, db.settings, db.meta], async () => {
    const sale = await db.sales.get(id)
    if (!sale) throw new Error('La venta ya no existe.')
    if (await db.returns.where('saleId').equals(id).count()) throw new Error('Esta venta tiene devoluciones y no se puede eliminar.')
    if (await db.warranties.where('saleId').equals(id).count()) throw new Error('Esta venta tiene garantías registradas y no se puede eliminar.')
    if (await db.deliveryPickups.where('saleId').equals(id).count()) throw new Error('Esta venta tiene entregas registradas y no se puede eliminar.')
    for (const shiftId of [sale.shiftId, sale.cod?.shiftId]) {
      if (shiftId && (await db.shifts.get(shiftId))?.status === 'closed') throw new Error('Solo se pueden eliminar ventas del turno abierto.')
    }
    if (sale.paymentMethod === 'credit' && sale.customerName) {
      const owed = sale.creditPlan?.total ?? sale.total
      const credit = await db.credits.where('customerName').equals(sale.customerName).first()
      if (!credit?.id || credit.balance < owed) throw new Error('El cliente ya abonó parte de este crédito. Usa una devolución.')
      await db.credits.update(credit.id, { balance: roundMoney(credit.balance - owed), updatedAt: Date.now(), syncStatus: 'pending' })
      await enqueueSync('credits', credit.id, 'upsert')
    }
    const restore = async (productId: number, qty: number) => {
      const product = await db.products.get(productId)
      if (!product?.id) return
      await applyWarehouseDelta(product.id, sale.warehouseName || product.warehouse || 'Principal', qty)
      await db.stockMoves.add({ productId: product.id, productName: product.name, type: 'in', qty, reason: `Venta anulada ${saleFolio(id)}`, createdAt: Date.now() })
      await enqueueSync('products', product.id, 'upsert')
    }
    for (const item of sale.items) {
      if (item.components?.length) {
        for (const part of item.components) await restore(part.productId, roundMoney(part.qty * item.qty))
      } else await restore(item.productId, lineBaseQty(item))
    }
    const customer = sale.customerId ? await db.customers.get(sale.customerId) : undefined
    if (customer?.id) {
      await db.customers.update(customer.id, {
        points: Math.max(0, customer.points - (sale.pointsEarned ?? 0) + (sale.pointsRedeemed ?? 0)),
        storeCredit: sale.storeCreditUsed ? roundMoney((customer.storeCredit ?? 0) + sale.storeCreditUsed) : customer.storeCredit,
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
      await enqueueSync('customers', customer.id, 'upsert')
    }
    if (sale.quoteId && await db.quotes.get(sale.quoteId)) {
      await db.quotes.update(sale.quoteId, { status: 'open', saleId: undefined, syncStatus: 'pending' })
      await enqueueSync('quotes', sale.quoteId, 'upsert')
    }
    const deleted = Number((await db.meta.get('last-deleted-sale'))?.value ?? 0)
    await db.meta.put({ key: 'last-deleted-sale', value: String(Math.max(id, deleted)) })
    await db.sales.delete(id)
    await enqueueSync('sales', id, 'delete')
  })
}

export async function collectCod(kind: 'sale' | 'purchase', id: number, method: DownPaymentMethod): Promise<void> {
  const actor = kind === 'sale' ? assertPermission('salesPay') : assertAnyPermission('supplierPayments', 'purchaseCreate')
  if (!DOWN_PAYMENT_METHODS.includes(method)) throw new Error('Elige cómo se cobró el pedido.')
  const { getOpenShift } = await import('./database')
  const shift = await getOpenShift()
  if (kind === 'sale' && !shift?.id) throw new Error('Abre tu caja para registrar el cobro.')
  const cod: CodInfo = { status: 'collected', method, collectedAt: Date.now(), collectedBy: actor.name, shiftId: shift?.id }
  if (kind === 'sale') {
    const sale = await db.sales.get(id)
    if (sale?.cod?.status !== 'pending') throw new Error('Este pedido ya no está pendiente de cobro.')
    await db.sales.update(id, { cod, ...(sale.deliveryMode === 'delivery' && !sale.partialDelivery ? { deliveryStatus: 'delivered' as const, deliveredAt: Date.now() } : {}), syncStatus: 'pending' })
    await enqueueSync('sales', id, 'upsert')
  } else {
    const purchase = await db.purchases.get(id)
    if (purchase?.cod?.status !== 'pending') throw new Error('Este pedido ya no está pendiente de cobro.')
    await db.purchases.update(id, { cod: { ...cod, amount: purchase.cod.amount }, syncStatus: 'pending' })
    await enqueueSync('purchases', id, 'upsert')
  }
}

export async function markDelivered(id: number): Promise<void> {
  assertAnyPermission('salesEdit', 'salesPay', 'salesDeliveries', 'freight')
  const sale = await db.sales.get(id)
  if (sale?.deliveryMode !== 'delivery') throw new Error('Esta venta no tiene envío a domicilio.')
  if (sale.cod?.status === 'pending') throw new Error('Registra el cobro contra entrega para marcar este pedido como entregado.')
  await db.sales.update(id, { deliveryStatus: 'delivered', deliveredAt: Date.now(), syncStatus: 'pending' })
  await enqueueSync('sales', id, 'upsert')
}

async function editableMovement(id: number) {
  const movement = await db.cashMovements.get(id)
  if (!movement) throw new Error('El movimiento ya no existe.')
  if (movement.payrollId) throw new Error('Este gasto pertenece a un pago de nómina. Anúlalo desde Nómina.')
  if (movement.purchaseId || movement.supplierPaymentId) throw new Error('Este movimiento pertenece a una compra o a un abono de proveedor.')
  if (movement.shiftId && (await db.shifts.get(movement.shiftId))?.status === 'closed') throw new Error('No se pueden modificar movimientos de un turno cerrado.')
  return movement
}

export async function deleteCashMovement(id: number): Promise<void> {
  assertPermission('cashDelete')
  await editableMovement(id)
  await db.cashMovements.delete(id)
}

export async function updateExpense(id: number, input: { concept: string; amount: number }): Promise<void> {
  assertPermission('reportEdit')
  await editableMovement(id)
  if (!input.concept.trim()) throw new Error('Describe el gasto.')
  if (!(input.amount > 0)) throw new Error('El monto debe ser mayor a cero.')
  await db.cashMovements.update(id, { concept: input.concept.trim(), amount: roundMoney(input.amount), syncStatus: 'pending' })
}

export async function deleteExpense(id: number): Promise<void> {
  assertPermission('reportDelete')
  await editableMovement(id)
  await db.cashMovements.delete(id)
}

export async function deletePurchase(id: number): Promise<void> {
  assertPermission('purchaseDelete')
  await db.transaction('rw', [db.purchases, db.products, db.suppliers, db.stockMoves, db.syncQueue, db.warehouses, db.warehouseStocks, db.settings, db.shifts, db.cashMovements, db.meta], async () => {
    const purchase = await db.purchases.get(id)
    if (!purchase) throw new Error('La compra ya no existe.')
    if (purchase.shiftId && (await db.shifts.get(purchase.shiftId))?.status === 'closed') throw new Error('Esta compra se pagó con efectivo de un turno cerrado.')
    const original = roundMoney(purchase.total - (purchase.initialPayment ?? 0))
    const wasCredit = purchase.paymentStatus === 'credit' || Boolean(purchase.onCredit || purchase.initialPayment)
    if (wasCredit && purchase.balance < original) throw new Error('Esta compra ya tiene abonos y no se puede eliminar.')
    for (const item of purchase.items) {
      const product = await db.products.get(item.productId)
      if (!product?.id) continue
      await applyWarehouseDelta(product.id, purchase.warehouseName || product.warehouse || 'Principal', -item.qty)
      await db.stockMoves.add({ productId: product.id, productName: product.name, type: 'out', qty: item.qty, reason: `Compra anulada a ${purchase.supplierName}`, createdAt: Date.now() })
      await enqueueSync('products', product.id, 'upsert')
    }
    if (purchase.balance > 0) {
      const supplier = await db.suppliers.get(purchase.supplierId)
      if (supplier?.id) {
        await db.suppliers.update(supplier.id, { balance: roundMoney(Math.max(0, supplier.balance - purchase.balance)), updatedAt: Date.now(), syncStatus: 'pending' })
        await enqueueSync('suppliers', supplier.id, 'upsert')
      }
    }
    await db.cashMovements.filter((item) => item.purchaseId === id).delete()
    await db.purchases.delete(id)
    await enqueueSync('purchases', id, 'delete')
  })
}

export async function deleteCustomer(id: number): Promise<void> {
  assertPermission('clientDelete')
  const customer = await db.customers.get(id)
  if (!customer) return
  const credit = await db.credits.where('customerName').equals(customer.name).first()
  if ((credit?.balance ?? 0) > 0) throw new Error('Este cliente tiene deuda pendiente y no se puede eliminar.')
  if ((customer.storeCredit ?? 0) > 0) throw new Error('Este cliente tiene saldo a favor y no se puede eliminar.')
  await db.customers.delete(id)
  await enqueueSync('customers', id, 'delete')
}
