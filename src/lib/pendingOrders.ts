import { deliveryBalances } from '../db/afterSales'
import type { DeliveryPickup, Sale, SaleReturn } from '../types'
import { deliveryPending } from './sales'

export function pendingDeliveryIds(sales: Sale[], pickups: DeliveryPickup[], returns: SaleReturn[]): Set<number> {
  const ids = new Set<number>()
  const now = Date.now()
  for (const sale of sales) {
    if (!sale.id) continue
    const pending = sale.partialDelivery
      ? deliveryBalances(sale, pickups, returns).some((item) => item.pending > 0)
      : deliveryPending(sale, now)
    if (pending) ids.add(sale.id)
  }
  return ids
}
