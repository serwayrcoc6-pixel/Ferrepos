import { dualCurrencyOn, secondaryMoney } from './currency'
import { downloadDocumentPdf } from './reportPdf'
import { formatDateTime } from './dates'
import { formatMoney } from './money'
import { COD_ALERT, codLabel, purchaseCodAmount } from './sales'
import { purchaseMethodLabel, purchasePaymentLines } from './purchasePayments'
import { SUPPLIER_PAY_LABELS, type AppSettings, type Purchase, type SupplierPayment } from '../types'

function money(settings: AppSettings, value: number) {
  return formatMoney(value, settings.locale, settings.currency)
}

function esc(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}

function openPrint(title: string, body: string) {
  const popup = window.open('', '_blank', 'width=480,height=720')
  if (!popup) {
    window.alert('El navegador bloqueó la ventana de impresión.')
    return
  }
  popup.opener = null
  popup.document.write(`<!doctype html><html><head><title>${esc(title)}</title><style>
    body{font-family:Segoe UI,sans-serif;padding:24px;color:#111}
    h1{font-size:20px;margin:0 0 8px}
    p,li{font-size:13px}
    table{width:100%;border-collapse:collapse;margin-top:12px}
    td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left;font-size:12px}
  </style></head><body>${body}</body></html>`)
  popup.document.close()
  popup.focus()
  popup.print()
}

function storeHeader(settings: AppSettings): string {
  const design = settings.ticket
  return [
    `<h1>${esc(settings.storeName)}</h1>`,
    design?.showTagline !== false && settings.storeTagline ? `<p>${esc(settings.storeTagline)}</p>` : '',
    design?.showAddress !== false && settings.storeAddress ? `<p>${esc(settings.storeAddress)}</p>` : '',
    design?.showPhone !== false && settings.storePhone?.trim() ? `<p>Tel. ${esc(settings.storePhone)}</p>` : '',
  ].join('')
}

function secondaryLine(value: number, settings: AppSettings): string {
  return dualCurrencyOn(settings) ? `<p>Total ${esc(settings.secondaryCurrency)}: ${esc(secondaryMoney(value, settings))}</p>` : ''
}

function requester(purchase: Purchase): string {
  if (!purchase.requesterName) return ''
  return `${purchase.requesterType === 'customer' ? 'Cliente por encargo' : 'Empleado solicitante'}: ${purchase.requesterName}`
}

export function purchaseReceiptHtml(purchase: Purchase, settings: AppSettings): string {
  const rows = purchase.items
    .map((item) => `<tr><td>${item.qty}</td><td>${esc(item.name)}</td><td>${money(settings, item.unitCost)}</td><td>${money(settings, item.unitCost * item.qty)}</td></tr>`)
    .join('')
  return `${storeHeader(settings)}
    <p>Comprobante de compra #${String(purchase.id ?? 0).padStart(5, '0')}</p>
    <p>${formatDateTime(purchase.createdAt, settings.locale)}</p>
    <p>Proveedor: ${esc(purchase.supplierName)}</p>
    ${purchase.requesterName ? `<p>${esc(requester(purchase))}</p>` : ''}
    <p>Estado: ${purchase.paymentStatus === 'paid' ? 'Pagado' : 'Deuda / crédito'}</p>${purchase.paymentMethod ? `<p>Método de pago: ${esc(purchaseMethodLabel(purchase))}</p>` : ''}
    ${purchase.cod?.status === 'pending' ? `<div style="border:3px solid #000;padding:10px;margin:12px 0;text-align:center;font-weight:700;text-transform:uppercase"><p style="margin:0;font-size:15px">${COD_ALERT}</p><p style="margin:6px 0 0;font-size:17px">MONTO A COBRAR: ${money(settings, purchaseCodAmount(purchase))}</p></div>` : purchase.cod ? `<p>Pago contra entrega: ${esc(codLabel(purchase.cod))}</p>` : ''}
    <table><thead><tr><th>Cant.</th><th>Producto</th><th>Costo</th><th>Importe</th></tr></thead><tbody>${rows}</tbody></table>
    ${purchase.freight ? `<p>Subtotal: ${money(settings, purchase.subtotal ?? purchase.total - purchase.freight)} · Flete: ${money(settings, purchase.freight)}</p>` : ''}
    <p><strong>Total: ${money(settings, purchase.total)}</strong></p>${secondaryLine(purchase.total, settings)}
    ${purchasePaymentLines(purchase, (value) => money(settings, value)).map((line) => `<p>${esc(line)}</p>`).join('')}
    ${purchase.balance > 0 ? `<p>Saldo pendiente: ${money(settings, purchase.balance)}</p>` : ''}`
}

export function paymentReceiptHtml(payment: SupplierPayment, settings: AppSettings): string {
  return `${storeHeader(settings)}
    <p>Comprobante de abono #${String(payment.id ?? 0).padStart(5, '0')}</p>
    <p>${formatDateTime(payment.createdAt, settings.locale)}</p>
    <p>Proveedor: ${esc(payment.supplierName)}</p>
    <p><strong>Abono: ${money(settings, payment.amount)}</strong></p>${secondaryLine(payment.amount, settings)}
    <p>Saldo después del abono: ${money(settings, payment.balanceAfter)}</p>
    ${payment.paymentMethod ? `<p>Método: ${SUPPLIER_PAY_LABELS[payment.paymentMethod]}</p>` : ''}
    ${payment.paidBy ? `<p>Pagó: ${esc(payment.paidBy)}</p>` : ''}
    ${payment.note ? `<p>Nota: ${esc(payment.note)}</p>` : ''}`
}

export function printPurchase(purchase: Purchase, settings: AppSettings) {
  openPrint('Compra', purchaseReceiptHtml(purchase, settings))
}

export function printSupplierPayment(payment: SupplierPayment, settings: AppSettings) {
  openPrint('Abono', paymentReceiptHtml(payment, settings))
}

export function downloadSupplierPaymentPdf(payment: SupplierPayment, settings: AppSettings) {
  downloadDocumentPdf({
    title: `Abono #${String(payment.id ?? 0).padStart(5, '0')}`,
    subtitle: [payment.supplierName, formatDateTime(payment.createdAt, settings.locale), payment.paymentMethod ? SUPPLIER_PAY_LABELS[payment.paymentMethod] : '', payment.paidBy ? `Pagó ${payment.paidBy}` : '', payment.note ?? ''].filter(Boolean).join(' · '),
    summary: [
      { label: 'Abono', value: money(settings, payment.amount) },
      { label: 'Saldo restante', value: money(settings, payment.balanceAfter) },
    ],
    columns: [{ label: 'Proveedor', weight: 2 }, { label: 'Abono', align: 'right' }, { label: 'Saldo restante', align: 'right' }],
    rows: [[payment.supplierName, money(settings, payment.amount), money(settings, payment.balanceAfter)]],
  }, settings, `abono-${payment.id ?? 'nuevo'}.pdf`)
}
