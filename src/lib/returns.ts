import { REFUND_LABELS, type AppSettings, type Sale, type SaleLine, type SaleReturn } from '../types'
import { roundMoney } from './money'

export function returnLineKey(item: Pick<SaleLine, 'productId' | 'saleUnit'>): string {
  return `${item.productId}-${item.saleUnit ?? 'unit'}`
}

export function refundTotal(sale: Sale, lines: { unitPrice: number; qty: number }[]): number {
  const gross = sale.items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
  const returnedGross = lines.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
  const goodsTotal = Math.max(0, sale.total - (sale.deliveryFee ?? 0))
  return roundMoney(gross > 0 ? goodsTotal * (returnedGross / gross) : 0)
}

export function pointsRefundAvailable(settings: Pick<AppSettings, 'modules' | 'loyaltyPointValue'>): boolean {
  return settings.modules?.loyalty !== false && settings.loyaltyPointValue > 0
}

export function refundPoints(total: number, pointValue: number): number {
  return pointValue > 0 ? Math.ceil(roundMoney(total / pointValue)) : 0
}

export function refundLabel(entry: SaleReturn): string {
  if (entry.refundMethod === 'cod') return 'Pago contra entrega'
  if (entry.refundMethod !== 'credit') return REFUND_LABELS[entry.refundMethod]
  if (entry.creditKind === 'points') return `Saldo a favor · ${entry.refundPoints ?? 0} puntos`
  if (entry.creditKind === 'credit') return 'Saldo a favor en crédito'
  return 'Abono a crédito'
}

export function returnDestinationLabel(entry: SaleReturn): string {
  if (!entry.condition) return ''
  if (entry.condition === 'intact') return 'Intacto · regresó a stock'
  return entry.destination === 'waste' ? 'Dañado/abierto · enviado a merma' : 'Dañado/abierto · regresó a stock'
}
