export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function formatMoney(value: number, locale = 'es-MX', currency = 'MXN'): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(value)
}

export function parseMoney(raw: string): number {
  const normalized = raw.replace(/[^\d.,-]/g, '').replace(',', '.')
  const parsed = Number.parseFloat(normalized)
  return Number.isFinite(parsed) ? parsed : 0
}

export function calcDiscount(subtotal: number, mode: 'amount' | 'percent', value: number): number {
  if (value <= 0 || subtotal <= 0) return 0
  if (mode === 'percent') {
    const pct = Math.min(100, value)
    return roundMoney(subtotal * (pct / 100))
  }
  return roundMoney(Math.min(subtotal, value))
}
