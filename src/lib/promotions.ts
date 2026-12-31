import { lineCost } from '../db/catalog'
import type { CashMovement, Combo, Product, Sale, SaleLine, SaleReturn } from '../types'
import { fromDateInput } from './dates'
import { isExpense, saleRevenue } from './finance'
import { roundMoney } from './money'

export function comboRegularPrice(combo: Pick<Combo, 'items'>, products: Map<number | undefined, Product>): number {
  return roundMoney(combo.items.reduce((sum, item) => sum + (products.get(item.productId)?.salePrice ?? 0) * item.qty, 0))
}

export function promoPrice(combo: Pick<Combo, 'price' | 'discountType' | 'discountPercent'>, regular: number): number {
  if (combo.discountType === 'percent') return roundMoney(regular * (1 - Math.min(100, Math.max(0, combo.discountPercent ?? 0)) / 100))
  return roundMoney(combo.price)
}

export function promoLabel(combo: Combo): string {
  return combo.discountType === 'percent' ? `-${combo.discountPercent ?? 0}%` : 'Precio especial'
}

function linePromo(line: SaleLine): number | undefined {
  return line.comboId ?? line.promoId
}

export interface PromoStats {
  qty: number
  tickets: number
  revenue: number
  cost: number
  gross: number
  discount: number
  expenses: number
  net: number
}

export function promoStats(combo: Combo, sales: Sale[], returns: SaleReturn[], movements: CashMovement[]): PromoStats {
  const saleMap = new Map(sales.map((sale) => [sale.id, sale]))
  let qty = 0
  let tickets = 0
  let revenue = 0
  let cost = 0
  let discount = 0
  const share = (sale: Sale | undefined) => {
    if (!sale || sale.subtotal <= 0) return 1
    return Math.max(0, sale.total - (sale.deliveryFee ?? 0) - (sale.taxAmount ?? 0)) / sale.subtotal
  }
  for (const sale of sales) {
    const lines = sale.items.filter((line) => linePromo(line) === combo.id)
    if (!lines.length) continue
    tickets += 1
    const factor = share(sale)
    for (const line of lines) {
      qty += line.qty
      revenue += line.unitPrice * line.qty * factor
      cost += lineCost(line)
      if (line.regularPrice) discount += Math.max(0, line.regularPrice - line.unitPrice) * line.qty
    }
  }
  for (const entry of returns) {
    const factor = share(saleMap.get(entry.saleId))
    for (const line of entry.items) {
      if (linePromo(line) !== combo.id) continue
      qty -= line.qty
      revenue -= line.unitPrice * line.qty * factor
      if (entry.destination !== 'waste') cost -= lineCost(line)
      if (line.regularPrice) discount -= Math.max(0, line.regularPrice - line.unitPrice) * line.qty
    }
  }
  const start = fromDateInput(combo.startsAt)
  const end = fromDateInput(combo.endsAt, true)
  const inWindow = (item: { createdAt: number }) => item.createdAt >= start && item.createdAt <= end
  const windowSales = sales.filter(inWindow).reduce((sum, sale) => sum + saleRevenue(sale), 0)
  const windowExpenses = movements.filter((item) => isExpense(item) && inWindow(item)).reduce((sum, item) => sum + item.amount, 0)
  const expenses = windowSales > 0 && revenue > 0 ? windowExpenses * Math.min(1, revenue / windowSales) : 0
  const gross = revenue - cost
  return {
    qty: roundMoney(qty),
    tickets,
    revenue: roundMoney(revenue),
    cost: roundMoney(cost),
    gross: roundMoney(gross),
    discount: roundMoney(Math.max(0, discount)),
    expenses: roundMoney(expenses),
    net: roundMoney(gross - expenses),
  }
}
