import { COD_ALERT, codLabel } from '../lib/sales'
import { folioLine, saleFolio } from '../lib/folio'
import { saleSecondary } from '../lib/currency'
import { formatDate, formatDateTime } from '../lib/dates'
import { formatMoney } from '../lib/money'
import { creditTermsLabel, downPaymentLabel } from '../lib/credit'
import { creditSaleTicketSummary } from '../lib/creditTicket'
import { storePhoneLabel } from '../lib/premiumPdf'
import { pointsValidity } from '../lib/tax'
import { DEFAULT_TICKET, PAYMENT_LABELS, type AppSettings, type Sale, type TicketWidth } from '../types'
import { BarcodeView } from './BarcodeView'
import { StoreLogo } from './StoreLogo'

export function TicketHeader({ settings, title }: { settings: AppSettings; title?: string }) {
  const design = { ...DEFAULT_TICKET, ...settings.ticket }
  return (
    <header className="text-center">
      {design.showLogo && (settings.ticketLogo || settings.logo) ? (
        <div className="mb-1 flex justify-center">
          <StoreLogo logo={settings.ticketLogo || settings.logo} name={settings.storeName} className="h-16 w-16" thermal />
        </div>
      ) : null}
      <p className="text-base font-bold tracking-wide">{settings.storeName}</p>
      {design.showTagline && settings.storeTagline ? <p className="text-[11px]">{settings.storeTagline}</p> : null}
      {design.showAddress && settings.storeAddress ? <p className="text-[11px]">{settings.storeAddress}</p> : null}
      {design.showPhone ? <p className="text-[11px] font-semibold">{storePhoneLabel(settings)}</p> : null}
      {settings.taxId ? <p className="text-[11px]">RUC / NIT / RFC: {settings.taxId}</p> : null}
      {title ? <p className="mt-1 text-[12px] font-semibold">{title}</p> : null}
    </header>
  )
}

export function CodTicketAlert({ amount, width }: { amount: string; width: TicketWidth }) {
  return (
    <div data-alert="cod" className="my-2 border-2 border-black px-1.5 py-1.5 text-center font-bold uppercase text-black">
      <p className={`font-bold leading-tight ${width === 58 ? 'text-[11px]' : 'text-[13px]'}`}>{COD_ALERT}</p>
      <p className={`mt-1 font-bold ${width === 58 ? 'text-[12px]' : 'text-sm'}`}>MONTO A COBRAR: {amount}</p>
    </div>
  )
}

function Row({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? 'text-sm font-bold' : ''}`}>
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}

export function TicketPaper({ sale, settings, width, id }: { sale: Sale; settings: AppSettings; width: TicketWidth; id?: string }) {
  const design = { ...DEFAULT_TICKET, ...settings.ticket }
  const ticketId = saleFolio(sale.id, settings)
  const money = (value: number) => formatMoney(value, settings.locale, settings.currency)
  const showPoints = design.showPoints && settings.modules?.loyalty !== false && sale.customerName && (sale.pointsBalance != null || (sale.pointsEarned ?? 0) > 0)
  const validity = (sale.pointsBalance ?? 0) > 0 ? pointsValidity(sale.pointsValidDays, sale.pointsExpireAt, settings.locale) : ''
  const reference = String(settings.ticketReference ?? '').trim()
  const showReference = reference !== '' && (design.showPoints || !/punto/i.test(reference))
  const hideTax = !design.showTax && (sale.taxAmount ?? 0) > 0
  const shownSubtotal = hideTax && sale.taxMode !== 'included' ? sale.subtotal + (sale.taxAmount ?? 0) : sale.subtotal
  const secondary = saleSecondary(sale, settings)
  const warranties = settings.modules?.returns ? sale.items.filter((item) => item.warrantyDays) : []
  const creditSummary = sale.creditPlan ? creditSaleTicketSummary(sale.creditPlan, settings) : null

  return (
    <article id={id} aria-label="Ticket térmico" data-width={width} className={`ticket-paper mx-auto bg-white py-4 text-black shadow-xl ${width === 58 ? 'px-2' : 'px-3'}`} style={{ width: `${width}mm`, maxWidth: '100%' }}>
      <TicketHeader settings={settings} />
      <div className="my-2 border-t border-dashed border-black/40" />
      <p className="text-[11px]">{formatDateTime(sale.createdAt, settings.locale)}</p>
      <p className="text-[11px]">{folioLine(ticketId, settings)}</p>
      <p className="text-[11px]">Pago: {PAYMENT_LABELS[sale.paymentMethod]}</p>
      {sale.cod?.status === 'pending' ? <CodTicketAlert amount={money(sale.total)} width={width} /> : sale.cod ? <p className="text-[11px] font-semibold">{codLabel(sale.cod)}</p> : null}
      {sale.creditPlan?.downPayment ? <p className="text-[11px]">{downPaymentLabel(sale, (value) => formatMoney(value, settings.locale, settings.currency))}</p> : null}
      {sale.creditPlan ? (
        <div className="text-[11px]">
          <p>{creditTermsLabel(sale.creditPlan)} · {sale.creditPlan.installments} × {formatMoney(sale.creditPlan.schedule[0].amount, settings.locale, settings.currency)} · Total crédito {formatMoney(sale.creditPlan.total, settings.locale, settings.currency)}</p>
          {creditSummary?.next ? <p className="ticket-cuota font-bold" style={{ fontWeight: 700 }}>{creditSummary.next}</p> : null}
          {creditSummary ? <p>{creditSummary.remain}</p> : null}
        </div>
      ) : null}
      {design.showSeller && sale.cashierName ? <p className="text-[11px]">Vendedor: {sale.cashierName}</p> : null}
      {design.showCustomer && sale.customerName ? <p className="text-[11px]">Cliente: {sale.customerName}</p> : null}
      {design.showCustomer && sale.customerTaxId ? <p className="text-[11px]">RUC / NIT / RFC cliente: {sale.customerTaxId}</p> : null}
      {sale.partialDelivery ? <p className="text-[11px]">Entrega de material por partes</p> : sale.deliveryMode === 'delivery' ? (
        <p className="text-[11px]">Envío a domicilio{sale.deliveryAt ? `: ${formatDateTime(sale.deliveryAt, settings.locale)}` : ''}</p>
      ) : sale.deliveryMode === 'pickup' ? <p className="text-[11px]">Recogido en tienda</p> : null}
      <div className="my-2 border-t border-dashed border-black/40" />
      <ul className="space-y-1">
        {sale.items.map((item) => (
          <li key={`${item.productId}-${item.barcode}-${item.saleUnit ?? 'unit'}`} className="text-[11px]">
            <div className="flex justify-between gap-2">
              <span>{item.qty} x {item.name}{item.unitLabel ? ` (${item.unitLabel})` : ''}</span>
              <span>{money(item.unitPrice * item.qty)}</span>
            </div>
            <div className="text-[10px] text-neutral-600">{money(item.unitPrice)} c/u</div>
          </li>
        ))}
      </ul>
      <div className="my-2 border-t border-dashed border-black/40" />
      <div className="space-y-0.5 text-[11px]">
        <Row label="Subtotal" value={money(shownSubtotal)} />
        {sale.discountAmount > 0 ? <Row label={sale.couponCode ? `Cupón ${sale.couponCode}` : 'Descuento'} value={`-${money(sale.discountAmount)}`} /> : null}
        {(sale.pointsDiscount ?? 0) > 0 ? <Row label={`Puntos (${sale.pointsRedeemed})`} value={`-${money(sale.pointsDiscount ?? 0)}`} /> : null}
        {design.showTax && (sale.taxAmount ?? 0) > 0 ? <Row label={`Impuesto ${sale.taxRate ?? 0}% ${sale.taxMode === 'included' ? 'incluido' : ''}`} value={money(sale.taxAmount ?? 0)} /> : null}
        {sale.deliveryMode === 'delivery' ? <Row label="Flete" value={money(sale.deliveryFee ?? 0)} /> : null}
        {(sale.storeCreditUsed ?? 0) > 0 ? <Row label="Saldo a favor" value={`-${money(sale.storeCreditUsed ?? 0)}`} /> : null}
        <Row label="Total" value={money(sale.total)} strong />
        {secondary ? <Row label={secondary[0]} value={secondary[1]} /> : null}
        {sale.cod?.status === 'pending' ? <Row label="Por cobrar" value={money(sale.total)} /> : <>
        <Row label="Recibido" value={money(sale.amountPaid)} />
        <Row label="Cambio" value={money(sale.change)} />
        </>}
      </div>
      <footer className="mt-3 flex flex-col items-center gap-1 border-t border-dashed border-black/40 pt-2 text-center text-[10px]">
        {design.showBarcode ? <BarcodeView value={ticketId} height={36} className="max-w-full" /> : null}
        {showPoints ? (
          <div>
            <p className="font-semibold">Puntos ganados: +{sale.pointsEarned ?? 0} · Saldo total: {sale.pointsBalance ?? 0} pts</p>
            {validity ? <p>{validity}</p> : null}
          </div>
        ) : null}
        {showReference ? <p className="text-[11px]" data-ticket-reference>{reference}</p> : null}
        {warranties.map((item) => (
          <p key={`${item.productId}-${item.saleUnit ?? 'unit'}`}>Garantía {item.name}: hasta {formatDate(sale.createdAt + (item.warrantyDays ?? 0) * 86_400_000, settings.locale)}</p>
        ))}
        <p>{settings.ticketFooter || 'Gracias por su compra'}</p>
      </footer>
    </article>
  )
}
