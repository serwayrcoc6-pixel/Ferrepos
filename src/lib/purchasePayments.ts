import { PURCHASE_PAY_LABELS, type Purchase, type PurchaseSplit } from '../types'
import { roundMoney } from './money'

export function splitTotal(parts: { amount: number }[]): number {
  return roundMoney(parts.reduce((sum, part) => sum + part.amount, 0))
}

export function cleanSplits(parts: PurchaseSplit[]): PurchaseSplit[] {
  const merged = new Map<PurchaseSplit['method'], number>()
  for (const part of parts) {
    if (!PURCHASE_PAY_LABELS[part.method]) throw new Error('Elige un método de pago válido.')
    if (!(part.amount > 0)) throw new Error('Cada forma de pago debe tener un monto mayor a cero.')
    merged.set(part.method, roundMoney((merged.get(part.method) ?? 0) + part.amount))
  }
  return [...merged].map(([method, amount]) => ({ method, amount }))
}

export function purchaseMethodLabel(purchase: Pick<Purchase, 'payments' | 'paymentMethod'>): string {
  if ((purchase.payments?.length ?? 0) > 1) return `Mixto (${purchase.payments!.map((part) => PURCHASE_PAY_LABELS[part.method]).join(' + ')})`
  const method = purchase.payments?.[0]?.method ?? purchase.paymentMethod
  return method ? PURCHASE_PAY_LABELS[method] : ''
}

export function purchasePaymentLines(purchase: Purchase, money: (value: number) => string): string[] {
  const lines: string[] = []
  if (purchase.initialPayment) lines.push(`Abono inicial: ${money(purchase.initialPayment)}`)
  if ((purchase.payments?.length ?? 0) > 1) {
    lines.push(purchase.payments!.map((part) => `${PURCHASE_PAY_LABELS[part.method]} ${money(part.amount)}`).join(' + '))
  }
  return lines
}
