import type { AppSettings } from '../types'
import { dualCurrencyOn, secondaryMoney } from './currency'
import type { ProfitSummary } from './finance'
import { formatMoney } from './money'

export function taxCurrencyRows(summary: ProfitSummary, settings: AppSettings | undefined, showNet: boolean): { label: string; value: string; hint: string; kind: 'tax' | 'currency' }[] {
  if (!settings) return []
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const rows: { label: string; value: string; hint: string; kind: 'tax' | 'currency' }[] = []
  if (settings.taxEnabled !== false || summary.taxCharged > 0) {
    rows.push({ kind: 'tax', label: 'Impuestos cobrados', value: money(summary.tax), hint: summary.taxRefunded ? `Cobrado ${money(summary.taxCharged)} · devuelto ${money(summary.taxRefunded)}` : `Tasa configurada ${settings.taxEnabled === false ? 0 : settings.taxRate}% ${settings.taxMode === 'included' ? 'incluida' : 'adicional'}` })
  }
  if (dualCurrencyOn(settings)) {
    rows.push({ kind: 'currency', label: `Ventas en ${settings.secondaryCurrency}`, value: secondaryMoney(summary.salesTotal, settings), hint: `Tipo de cambio ${settings.exchangeRate}` })
    if (showNet) rows.push({ kind: 'currency', label: `Utilidad neta en ${settings.secondaryCurrency}`, value: secondaryMoney(summary.net, settings), hint: money(summary.net) })
  }
  return rows
}
