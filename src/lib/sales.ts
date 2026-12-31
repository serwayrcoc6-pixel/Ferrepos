import { PAYMENT_LABELS, type CodInfo, type Purchase, type Sale, type SalePayStatus } from '../types'

export const COD_ALERT = 'PAGO CONTRA ENTREGA — PENDIENTE DE COBRO AL ENTREGAR'

export function purchaseCodAmount(purchase: Pick<Purchase, 'cod' | 'total'>): number {
  return purchase.cod?.amount ?? purchase.total
}

export function deliveryPending(sale: Sale, now = Date.now()): boolean {
  if (sale.deliveryMode !== 'delivery' || sale.partialDelivery) return false
  if (sale.deliveryStatus) return sale.deliveryStatus === 'pending'
  return (sale.deliveryAt ?? 0) > now
}

export function codLabel(cod: CodInfo): string {
  return cod.status === 'pending' ? 'Pendiente de cobro al entregar' : `Cobrado al entregar · ${PAYMENT_LABELS[cod.method ?? 'cash']}`
}

export function salePayStatus(sale: Sale): SalePayStatus {
  return sale.paymentMethod === 'credit' || sale.cod?.status === 'pending' ? 'debt' : 'paid'
}

export function salePayLabel(sale: Sale): string {
  if (sale.cod) return codLabel(sale.cod)
  return salePayStatus(sale) === 'debt' ? 'Deuda / Crédito' : 'Pagado'
}

export function saleEmployee(sale: Sale): string {
  return sale.cashierName?.trim() || 'Sin registro'
}
