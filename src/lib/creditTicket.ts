import { customerSchedule, type ScheduledInstallment } from './credit'
import { formatMoney } from './money'
import type { AppSettings, CreditPayment, CreditPlan, Sale, SaleReturn } from '../types'

export function ticketDay(timestamp: number): string {
  const date = new Date(timestamp)
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getFullYear()}`
}

export function creditSaleTicketSummary(plan: CreditPlan, settings: Pick<AppSettings, 'locale' | 'currency'>): { next: string; remain: string } {
  const first = plan.schedule[0]
  const last = plan.schedule[plan.schedule.length - 1]
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  return {
    next: first ? `Próximo pago: ${first.number}.ª cuota ${ticketDay(first.dueAt)} · ${money(first.amount)}` : '',
    remain: `Quedan ${plan.installments} de ${plan.installments} cuotas (Finaliza: ${last ? ticketDay(last.dueAt) : ''})`,
  }
}

function installmentKey(item: Pick<ScheduledInstallment, 'saleId' | 'number' | 'dueAt'>): string {
  return `${item.saleId}-${item.number}-${item.dueAt}`
}

export function creditPaymentTicketSummary(
  sales: Sale[],
  returns: SaleReturn[],
  payment: CreditPayment,
  settings: Pick<AppSettings, 'locale' | 'currency'>,
): { paid: string[]; next?: string; remain?: string; settled: boolean } {
  const beforeBalance = payment.balanceBefore ?? Math.max(0, (payment.balanceAfter ?? 0) + payment.amount)
  const afterBalance = payment.balanceAfter ?? 0
  const before = customerSchedule(sales, returns, beforeBalance)
  const after = customerSchedule(sales, returns, afterBalance)
  const paidBefore = new Set(before.filter((item) => item.status === 'paid').map(installmentKey))
  const justPaid = after.filter((item) => item.status === 'paid' && !paidBefore.has(installmentKey(item)))
  const pending = after.filter((item) => item.status !== 'paid')
  const total = after.length || before.length
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const paid = justPaid.map((item) => `${item.number}.ª cuota — PAGADA`)
  if (afterBalance <= 0 || pending.length === 0) {
    return { paid, settled: true }
  }
  const next = pending[0]
  const last = pending[pending.length - 1]
  return {
    paid,
    next: `Próximo pago: ${next.number}.ª cuota ${ticketDay(next.dueAt)} · ${money(Math.max(0, next.amount - next.paid))}`,
    remain: `Quedan ${pending.length} de ${total} cuotas (Finaliza: ${ticketDay(last.dueAt)})`,
    settled: false,
  }
}
