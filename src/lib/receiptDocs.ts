import { saleFolio } from './folio'
import { formatDateTime } from './dates'
import { formatMoney } from './money'
import { currencyLocale, dualCurrencyOn, toSecondary } from './currency'
import { PAYMENT_LABELS, SUPPLIER_PAY_LABELS, type AppSettings, type CashMovement, type CashShift, type CreditPayment, type Purchase, type Sale, type Supplier, type SupplierPayment } from '../types'
import type { PremiumDocument } from './premiumPdf'
import { purchaseDocument, saleDocument } from './premiumPdf'

function money(settings: AppSettings, value: number) {
  return formatMoney(value, settings.locale, settings.currency)
}

function secondary(total: number, settings: AppSettings): [string, string] | undefined {
  if (!dualCurrencyOn(settings)) return undefined
  return [`Total ${settings.secondaryCurrency}`, formatMoney(toSecondary(total, settings.exchangeRate), currencyLocale(settings.secondaryCurrency), settings.secondaryCurrency)]
}

function simpleDoc(settings: AppSettings, input: {
  type: PremiumDocument['type']
  kind: string
  code: string
  date: number
  partyLabel: string
  party: string[]
  seller?: string
  details: [string, string][]
  rows: PremiumDocument['rows']
  total: number
  notes?: string[]
}): PremiumDocument {
  return {
    type: input.type,
    kind: input.kind,
    code: input.code,
    date: input.date,
    partyLabel: input.partyLabel,
    party: input.party.filter(Boolean),
    seller: input.seller,
    details: input.details,
    rows: input.rows,
    totals: [['Total', input.total]],
    total: input.total,
    secondary: secondary(input.total, settings),
    notes: input.notes ?? [],
    footerNotes: [],
  }
}

export function saleReceiptDocument(sale: Sale, settings: AppSettings) {
  return saleDocument(sale, settings)
}

export function purchaseReceiptDocument(purchase: Purchase, settings: AppSettings, supplier?: Supplier) {
  return purchaseDocument(purchase, settings, supplier)
}

export function creditPaymentDocument(payment: CreditPayment, settings: AppSettings): PremiumDocument {
  return simpleDoc(settings, {
    type: 'sale',
    kind: 'Abono',
    code: `AB-${String(payment.id ?? 0).padStart(5, '0')}`,
    date: payment.createdAt,
    partyLabel: 'Cliente',
    party: [payment.customerName],
    seller: payment.cashierName,
    details: [['Método', PAYMENT_LABELS[payment.paymentMethod ?? 'cash']]],
    rows: [{ qty: 1, name: 'Abono a crédito', price: payment.amount }],
    total: payment.amount,
    notes: [
      payment.balanceBefore != null ? `Saldo anterior: ${money(settings, payment.balanceBefore)}` : '',
      payment.balanceAfter != null ? `Saldo pendiente: ${money(settings, payment.balanceAfter)}` : '',
      payment.note ? `Nota: ${payment.note}` : '',
    ].filter(Boolean),
  })
}

export function supplierPaymentDocument(payment: SupplierPayment, settings: AppSettings): PremiumDocument {
  return simpleDoc(settings, {
    type: 'purchase',
    kind: 'Abono a proveedor',
    code: `AP-${String(payment.id ?? 0).padStart(5, '0')}`,
    date: payment.createdAt,
    partyLabel: 'Proveedor',
    party: [payment.supplierName],
    seller: payment.paidBy,
    details: payment.paymentMethod ? [['Método', SUPPLIER_PAY_LABELS[payment.paymentMethod]]] : [],
    rows: [{ qty: 1, name: 'Abono a proveedor', price: payment.amount }],
    total: payment.amount,
    notes: [`Saldo restante: ${money(settings, payment.balanceAfter)}`, payment.note ? `Nota: ${payment.note}` : ''].filter(Boolean),
  })
}

export function cashMoveDocument(kind: 'in' | 'out', amount: number, concept: string, settings: AppSettings, at = Date.now()): PremiumDocument {
  return simpleDoc(settings, {
    type: 'purchase',
    kind: kind === 'in' ? 'Entrada de caja' : 'Salida de caja',
    code: `${kind === 'in' ? 'EN' : 'SA'}-${String(at).slice(-6)}`,
    date: at,
    partyLabel: 'Caja',
    party: [settings.storeName],
    details: [['Concepto', concept]],
    rows: [{ qty: 1, name: concept, price: amount }],
    total: amount,
  })
}

export function expenseDocument(move: CashMovement, settings: AppSettings): PremiumDocument {
  return cashMoveDocument('out', move.amount, move.concept, settings, move.createdAt)
}

export function shiftCloseDocument(shift: CashShift, settings: AppSettings): PremiumDocument {
  const total = shift.countedCash ?? shift.expectedCash ?? 0
  return simpleDoc(settings, {
    type: 'purchase',
    kind: 'Cierre de turno',
    code: `CT-${String(shift.id ?? 0).padStart(6, '0')}`,
    date: shift.closedAt ?? Date.now(),
    partyLabel: 'Caja',
    party: [settings.storeName, shift.closedBy || shift.cashier],
    details: [
      ['Efectivo esperado', money(settings, shift.expectedCash ?? 0)],
      ['Efectivo contado', money(settings, shift.countedCash ?? 0)],
      ['Diferencia', money(settings, shift.difference ?? 0)],
    ],
    rows: [
      { qty: 1, name: 'Ventas en efectivo', price: shift.cashSales ?? 0 },
      { qty: 1, name: 'Transferencia', price: shift.transferSales ?? 0 },
      { qty: 1, name: 'Tarjeta', price: shift.cardSales ?? 0 },
      { qty: 1, name: 'Abonos de clientes', price: shift.customerPayments ?? 0 },
    ],
    total,
    notes: shift.note ? [`Nota: ${shift.note}`] : [],
  })
}

export function saleTicketText(sale: Sale, settings: AppSettings): string {
  const lines = [
    settings.storeName,
    `Ticket ${saleFolio(sale.id, settings)}`,
    formatDateTime(sale.createdAt, settings.locale),
    sale.customerName ? `Cliente: ${sale.customerName}` : '',
    ...sale.items.map((item) => `${item.qty} × ${item.name}  ${money(settings, item.qty * item.unitPrice)}`),
    `Total: ${money(settings, sale.total)}`,
    `Pago: ${PAYMENT_LABELS[sale.paymentMethod]}`,
  ]
  return lines.filter(Boolean).join('\n')
}

export function linesTicketText(title: string, lines: string[], settings: AppSettings): string {
  return [settings.storeName, title, ...lines].join('\n')
}

export function shiftTicketText(shift: CashShift, settings: AppSettings): string {
  return linesTicketText('Cierre de caja', [
    `Cerró: ${shift.closedBy || shift.cashier}`,
    `Efectivo esperado: ${money(settings, shift.expectedCash ?? 0)}`,
    `Efectivo contado: ${money(settings, shift.countedCash ?? 0)}`,
    `Diferencia: ${money(settings, shift.difference ?? 0)}`,
    shift.note ? `Nota: ${shift.note}` : '',
  ].filter(Boolean), settings)
}

export function whatsappTicketUrl(text: string, phone?: string): string {
  const digits = phone?.replace(/\D/g, '')
  const encoded = encodeURIComponent(text)
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`
}

export function mailTicketUrl(text: string, subject: string, email?: string): string {
  return `mailto:${email ?? ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(text)}`
}
