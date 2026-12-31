import { formatMoney } from './money'

export const CURRENCIES: { code: string; locale: string; label: string }[] = [
  { code: 'MXN', locale: 'es-MX', label: 'Peso mexicano (MXN)' },
  { code: 'USD', locale: 'en-US', label: 'Dólar (USD)' },
  { code: 'PEN', locale: 'es-PE', label: 'Sol peruano (PEN)' },
  { code: 'COP', locale: 'es-CO', label: 'Peso colombiano (COP)' },
  { code: 'CLP', locale: 'es-CL', label: 'Peso chileno (CLP)' },
  { code: 'ARS', locale: 'es-AR', label: 'Peso argentino (ARS)' },
  { code: 'GTQ', locale: 'es-GT', label: 'Quetzal (GTQ)' },
  { code: 'CRC', locale: 'es-CR', label: 'Colón (CRC)' },
  { code: 'BOB', locale: 'es-BO', label: 'Boliviano (BOB)' },
  { code: 'EUR', locale: 'es-ES', label: 'Euro (EUR)' },
]

export function currencyLocale(code: string): string {
  return CURRENCIES.find((item) => item.code === code)?.locale ?? 'es-MX'
}

export function toSecondary(amount: number, rate: number): number {
  if (rate <= 0) return 0
  return Math.round((amount / rate + Number.EPSILON) * 100) / 100
}

export function secondaryMoney(amount: number, settings: { secondaryCurrency: string; exchangeRate: number }): string {
  return formatMoney(toSecondary(amount, settings.exchangeRate), currencyLocale(settings.secondaryCurrency), settings.secondaryCurrency)
}

export function saleSecondary(sale: { total: number; secondaryTotal?: number; secondaryCurrency?: string }, settings: { dualCurrency?: boolean; modules?: { dualCurrency?: boolean }; exchangeRate: number; secondaryCurrency: string }): [string, string] | undefined {
  if (!dualCurrencyOn(settings)) return undefined
  if (sale.secondaryTotal != null && sale.secondaryCurrency === settings.secondaryCurrency) {
    return [`Total ${sale.secondaryCurrency}`, formatMoney(sale.secondaryTotal, currencyLocale(sale.secondaryCurrency), sale.secondaryCurrency)]
  }
  return [`Total ${settings.secondaryCurrency}`, secondaryMoney(sale.total, settings)]
}

export function dualCurrencyOn(settings?: { dualCurrency?: boolean; modules?: { dualCurrency?: boolean }; exchangeRate?: number }): boolean {
  return Boolean(settings?.dualCurrency && settings.modules?.dualCurrency !== false && (settings.exchangeRate ?? 0) > 0)
}
