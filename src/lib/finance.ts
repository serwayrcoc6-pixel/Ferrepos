import { lineCost } from '../db/catalog'
import type { CashMovement, PayrollPayment, Product, Sale, SaleLine, SaleReturn } from '../types'
import { roundMoney } from './money'

export function isExpense(item: CashMovement): boolean {
  return item.kind !== 'in' && !item.supplierPaymentId && !item.purchaseId && !item.payrollId
}

export function employeePayroll(payments: PayrollPayment[]): PayrollPayment[] {
  return payments.filter((item) => item.kind === 'employee')
}

export function marginPercent(profit: number, revenue: number): number {
  return revenue > 0 ? (profit / revenue) * 100 : 0
}

export function saleRevenue(sale: Sale): number {
  return roundMoney(sale.total - (sale.taxAmount ?? 0))
}

export function returnTax(entry: SaleReturn, sale: Sale | undefined): number {
  if (!sale?.taxAmount) return 0
  const gross = sale.items.reduce((total, item) => total + item.unitPrice * item.qty, 0)
  const back = entry.items.reduce((total, item) => total + item.unitPrice * item.qty, 0)
  return gross > 0 ? sale.taxAmount * (back / gross) : 0
}

export function saleProfit(sale: Sale): { profit: number; margin: number } {
  const revenue = saleRevenue(sale)
  const profit = roundMoney(revenue - linesCost(sale.items))
  return { profit, margin: marginPercent(profit, revenue) }
}

export function linesCost(items: SaleLine[]): number {
  return items.reduce((sum, item) => sum + lineCost(item), 0)
}

export function stockFinance(products: Product[]) {
  const invested = roundMoney(products.reduce((sum, item) => sum + item.purchasePrice * Math.max(0, item.stock), 0))
  const saleValue = roundMoney(products.reduce((sum, item) => sum + item.salePrice * Math.max(0, item.stock), 0))
  const potential = roundMoney(saleValue - invested)
  const margin = saleValue > 0 ? (potential / saleValue) * 100 : 0
  return { invested, saleValue, potential, margin }
}

export function returnedCost(entry: SaleReturn): number {
  return entry.destination === 'waste' ? 0 : linesCost(entry.items)
}

export function taxSummary(sales: Sale[], returns: SaleReturn[], lookup: Sale[] = sales) {
  const byId = new Map(lookup.map((sale) => [sale.id, sale]))
  const charged = roundMoney(sales.reduce((sum, sale) => sum + (sale.taxAmount ?? 0), 0))
  const refunded = roundMoney(returns.reduce((sum, entry) => sum + returnTax(entry, byId.get(entry.saleId)), 0))
  return { charged, refunded, net: roundMoney(charged - refunded) }
}

export function profitSummary(sales: Sale[], returns: SaleReturn[], movements: CashMovement[], payments: PayrollPayment[], lookup: Sale[] = sales) {
  const salesTotal = roundMoney(sales.reduce((sum, sale) => sum + sale.total, 0))
  const returnsTotal = roundMoney(returns.reduce((sum, item) => sum + item.total, 0))
  const billed = roundMoney(salesTotal - returnsTotal)
  const tax = taxSummary(sales, returns, lookup)
  const revenue = roundMoney(billed - tax.net)
  const cost = roundMoney(
    sales.reduce((sum, sale) => sum + linesCost(sale.items), 0) - returns.reduce((sum, item) => sum + returnedCost(item), 0),
  )
  const gross = roundMoney(revenue - cost)
  const expenses = roundMoney(movements.filter(isExpense).reduce((sum, item) => sum + item.amount, 0))
  const operating = roundMoney(gross - expenses)
  const payroll = roundMoney(employeePayroll(payments).reduce((sum, item) => sum + item.total, 0))
  const net = roundMoney(operating - payroll)
  return { salesTotal, returnsTotal, billed, revenue, cost, gross, expenses, operating, payroll, net, tax: tax.net, taxCharged: tax.charged, taxRefunded: tax.refunded }
}

export type ProfitSummary = ReturnType<typeof profitSummary>

export interface MonthlyClose {
  key: string
  start: number
  end: number
  closed: boolean
  summary: ProfitSummary
}

export function monthlyCloses(data: { sales: Sale[]; returns: SaleReturn[]; movements: CashMovement[]; payments: PayrollPayment[]; lookup?: Sale[] }, months = 6, now = new Date()): MonthlyClose[] {
  const payments = employeePayroll(data.payments)
  const movements = data.movements.filter(isExpense)
  return Array.from({ length: months }, (_, index) => {
    const first = new Date(now.getFullYear(), now.getMonth() - index, 1)
    const start = first.getTime()
    const end = new Date(first.getFullYear(), first.getMonth() + 1, 0, 23, 59, 59, 999).getTime()
    const within = <T extends { createdAt: number }>(list: T[]) => list.filter((item) => item.createdAt >= start && item.createdAt <= end)
    return {
      key: `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}`,
      start,
      end,
      closed: index > 0,
      summary: profitSummary(within(data.sales), within(data.returns), within(movements), within(payments), data.lookup ?? data.sales),
    }
  })
}
