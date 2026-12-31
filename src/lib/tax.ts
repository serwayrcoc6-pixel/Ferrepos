import { roundMoney } from './money'
import type { AppSettings, TaxMode } from '../types'

export function effectiveTaxRate(settings: Pick<AppSettings, 'taxEnabled' | 'taxOnlyWithTaxId' | 'taxRate'> | undefined, customerTaxId?: string): number {
  if (!settings || settings.taxEnabled === false) return 0
  if (settings.taxOnlyWithTaxId && !customerTaxId?.trim()) return 0
  return Math.max(0, settings.taxRate || 0)
}

export function pointsValidity(days?: number, expireAt?: number, locale = 'es-MX'): string {
  if (days && days > 0) return `Válido por ${days} ${days === 1 ? 'día' : 'días'}`
  if (expireAt) return `Válido hasta el ${new Date(expireAt).toLocaleDateString(locale)}`
  return ''
}

export function applyTax(base: number, rate: number, mode: TaxMode): { taxAmount: number; total: number } {
  const safeBase = Math.max(0, base)
  const safeRate = Math.max(0, rate)
  if (safeRate === 0) return { taxAmount: 0, total: roundMoney(safeBase) }
  if (mode === 'additional') {
    const taxAmount = roundMoney(safeBase * (safeRate / 100))
    return { taxAmount, total: roundMoney(safeBase + taxAmount) }
  }
  const total = roundMoney(safeBase)
  const taxAmount = roundMoney(total - total / (1 + safeRate / 100))
  return { taxAmount, total }
}

export function loyaltyEarned(total: number, spendStep: number, pointsPerStep: number, minPurchase = 0): number {
  if (spendStep <= 0 || pointsPerStep <= 0 || total <= 0 || total < minPurchase) return 0
  return Math.floor(total / spendStep) * pointsPerStep
}

export function pointsStillValid(points: number, expireAt: number | undefined, now = Date.now()): number {
  if (points <= 0) return 0
  if (expireAt && expireAt < now) return 0
  return points
}
