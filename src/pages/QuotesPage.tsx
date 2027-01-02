import { productLabel } from '../lib/sizes'
import { PendingBadge } from '../components/PendingBadge'
import { saleFolio } from '../lib/folio'
import { useLiveQuery } from 'dexie-react-hooks'
import { useShowMore } from '../components/ShowMore'
import { BadgePercent, Minus, Plus, Search, Store, Trash2, Truck, UserPlus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { FreightCalculator, useFreight } from '../components/FreightCalculator'
import { measureUnits } from '../lib/logistics'
import { PdfActions } from '../components/PdfActions'
import { PosDialog, QuickCustomerDialog } from '../components/PosTools'
import { ProductThumb } from '../components/ProductThumb'
import { QuoteModal } from '../components/QuoteModal'
import { Switch } from '../components/Switch'
import { TicketModal } from '../components/TicketModal'
import { ReceiptAskDialog } from '../components/ReceiptAskDialog'
import { SaleAskTicket } from '../components/ReceiptTickets'
import { saleReceiptDocument, saleTicketText } from '../lib/receiptDocs'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import { opensDrawer } from '../lib/printer'
import { saveTicketWidth, searchPosProducts } from '../db/operations'
import { playPosSound } from '../lib/soundEffects'
import { quoteDocument } from '../lib/premiumPdf'
import { quoteCode, quoteDeliveryLabel } from '../lib/quoteShare'
import { applyTax, effectiveTaxRate } from '../lib/tax'
import { useSession } from '../context/SessionContext'
import { db, getOpenShift, getSettings } from '../db/database'
import { convertQuote, saveQuote, setQuotePdfTax } from '../db/admin'
import { formatDateTime } from '../lib/dates'
import { formatMoney, roundMoney } from '../lib/money'
import { defaultQuoteUnit, hasBoxPrice, priceQuoteLine, quoteUnitOptions, wholesaleAvailable } from '../lib/pricing'
import { creditLimitError, creditLimitOf, creditRules, customerCreditTerms, previewCreditPlan } from '../lib/credit'
import { PAYMENT_LABELS, PRICE_LABELS, type AppSettings, type DeliveryMode, type PaymentMethod, type PriceMode, type Product, type Quote, type Sale } from '../types'

interface QuoteLine {
  key: number
  productId: number
  qty: string
  unit: string
  priceMode: PriceMode
  manual: boolean
}

const DELIVERY_CHOICES: [DeliveryMode | '', string][] = [['pickup', 'Recogida'], ['delivery', 'Envío a domicilio'], ['', 'Vacío']]

function qtyOf(value: string): number {
  const parsed = Number.parseFloat(value.replace(',', '.'))
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0
}

function localDateTime(date = new Date()): string {
  const copy = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return copy.toISOString().slice(0, 16)
}

export function QuotesPage() {
  const session = useSession()
  const settings = useLiveQuery(() => getSettings())
  const quotes = useLiveQuery(() => db.quotes.orderBy('createdAt').reverse().toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const [customerId, setCustomerId] = useState('')
  const [customerOpen, setCustomerOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [priceMode, setPriceMode] = useState<PriceMode>('public')
  const [priceManual, setPriceManual] = useState(false)
  const [notice, setNotice] = useState<{ key?: number; text: string } | null>(null)
  const [note, setNote] = useState('')
  const [cod, setCod] = useState(false)
  const [lines, setLines] = useState<QuoteLine[]>([])
  const [deliveryMode, setDeliveryMode] = useState<DeliveryMode | ''>('')
  const [showTax, setShowTax] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [printId, setPrintId] = useState<number | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [ticket, setTicket] = useState<Sale | null>(null)
  const [ticketAsk, setTicketAsk] = useState<Sale | null>(null)
  const [ticketAuto, setTicketAuto] = useState(false)
  const [converting, setConverting] = useState<Quote | null>(null)
  const [convertMode, setConvertMode] = useState<DeliveryMode | ''>('')
  const [convertAt, setConvertAt] = useState('')
  const [busy, setBusy] = useState(false)
  const [convertError, setConvertError] = useState('')
  const canConvert = Boolean(settings?.modules.quoteConversion) && session.can('quoteConvert') && session.can('pos')
  const canDeliver = session.can('posDelivery') && settings?.modules.posAdvanced !== false && settings?.modules.posDelivery !== false
  const rules = creditRules(settings)
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'
  const money = (value: number) => formatMoney(value, locale, currency)
  const codOn = Boolean(settings?.modules.cod)
  const label = (product: Product) => (settings?.modules.sizes !== false ? productLabel(product) : product.name)
  const selectedCustomer = (customers ?? []).find((customer) => String(customer.id) === customerId)
  const byId = useMemo(() => new Map((products ?? []).map((product) => [product.id!, product])), [products])
  const matches = useMemo(() => searchPosProducts(products ?? [], search).slice(0, 8), [products, search])

  const priced = lines.flatMap((line) => {
    const product = byId.get(line.productId)
    if (!product) return []
    const qty = qtyOf(line.qty)
    const unit = line.unit === 'Caja' && !hasBoxPrice(product) ? defaultQuoteUnit(product) : line.unit
    const price = priceQuoteLine(product, qty, unit, line.priceMode, line.manual)
    return [{ line, product, qty, unit, price }]
  })
  const subtotal = roundMoney(priced.reduce((sum, item) => sum + item.price.unitPrice * item.qty, 0))
  const taxRate = effectiveTaxRate(settings, selectedCustomer?.taxId)
  const taxed = applyTax(subtotal, taxRate, settings?.taxMode ?? 'additional')
  const freight = useFreight(settings, priced.map(({ line, qty, price }) => ({ productId: line.productId, qty, saleUnit: price.saleUnit, packSize: price.packSize })), products ?? [])
  const convertFreightState = useFreight(settings, converting?.items ?? [], products ?? [])
  const deliveryFee = deliveryMode === 'delivery' ? freight.fee : 0
  const unitNames = measureUnits(settings).filter((unit) => unit.active).map((unit) => unit.name)
  const total = roundMoney(taxed.total + (lines.length ? deliveryFee : 0))

  function checkWholesale(line: QuoteLine, before: number) {
    const product = byId.get(line.productId)
    if (!product || line.unit === 'Caja' || !wholesaleAvailable(product)) return
    const after = qtyOf(line.qty)
    if (before >= product.wholesaleMinQty || after < product.wholesaleMinQty) return
    const applied = priceQuoteLine(product, after, line.unit, line.priceMode, line.manual).priceMode === 'wholesale'
    setNotice({
      key: line.key,
      text: `${product.name} alcanzó la cantidad mínima de mayoreo (${product.wholesaleMinQty}). ${applied ? `Se aplicó el precio por mayor de ${money(product.wholesalePrice)}.` : `Puedes aplicar el precio por mayor de ${money(product.wholesalePrice)}.`}`,
    })
  }

  function choosePriceMode(mode: PriceMode) {
    setPriceMode(mode)
    setPriceManual(true)
    setLines((current) => current.map((item) => ({ ...item, priceMode: mode, manual: true })))
    if (mode === 'wholesale') {
      const missing = priced.filter(({ product, unit }) => unit !== 'Caja' && product.wholesalePrice <= 0).length
      setNotice(missing > 0 ? { text: `Precio por mayor aplicado. ${missing} ${missing === 1 ? 'producto no tiene' : 'productos no tienen'} precio de mayoreo y conserva${missing === 1 ? '' : 'n'} su precio público.` } : null)
    } else {
      setNotice(null)
    }
  }

  function addProduct(product: Product) {
    if (!product.id) return
    setError('')
    const existing = lines.find((item) => item.productId === product.id && item.unit !== 'Caja')
    if (existing) {
      updateLine(existing.key, { qty: String(qtyOf(existing.qty) + 1) })
    } else {
      const line: QuoteLine = { key: Date.now() + Math.random(), productId: product.id, qty: '1', unit: defaultQuoteUnit(product), priceMode, manual: priceManual }
      setLines((current) => [...current, line])
      checkWholesale(line, 0)
    }
    setSearch('')
  }

  function updateLine(key: number, patch: Partial<QuoteLine>) {
    const line = lines.find((item) => item.key === key)
    if (!line) return
    const next = { ...line, ...patch }
    if (lines.some((item) => item.key !== key && item.productId === next.productId && (item.unit === 'Caja') === (next.unit === 'Caja'))) {
      setError('Ese producto ya está en la cotización con una unidad equivalente. Ajusta su cantidad.')
      return
    }
    setError('')
    setLines((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)))
    if (patch.qty !== undefined || patch.unit !== undefined) checkWholesale(next, line.unit === 'Caja' ? 0 : qtyOf(line.qty))
  }

  async function handleSave() {
    setError('')
    setSaving(true)
    try {
      const quote = await saveQuote({
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name || 'Cliente mostrador',
        items: priced.map(({ line, qty, unit }) => ({ productId: line.productId, qty, unit, priceMode: line.priceMode, manual: line.manual })),
        note,
        cod: codOn && cod,
        deliveryMode: deliveryMode || undefined,
        deliveryFee,
        freight: deliveryMode === 'delivery' ? freight.info : undefined,
        showTaxInPdf: showTax,
      })
      playPosSound('quote')
      setLines([])
      setPriceMode('public')
      setPriceManual(false)
      setNotice(null)
      setNote('')
      setCod(false)
      setCustomerId('')
      setDeliveryMode('')
      freight.reset()
      setShowTax(true)
      setPrintId(quote.id ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la cotización.')
    } finally {
      setSaving(false)
    }
  }

  function askConvert(quote: Quote) {
    setConvertError('')
    setConvertMode(quote.deliveryMode === 'delivery' && !canDeliver ? '' : quote.deliveryMode ?? '')
    if (quote.deliveryFee !== undefined) convertFreightState.load(quote.freight, quote.deliveryFee, true)
    else convertFreightState.reset()
    setConvertAt(localDateTime())
    if (quote.cod && codOn) setMethod('cod')
    else if ((method === 'credit' && !rules.enabled) || method === 'cod') setMethod('cash')
    setConverting(quote)
  }

  async function handleConvert() {
    if (!converting?.id || !convertMode) return
    setConvertError('')
    setBusy(true)
    try {
      const saleId = await convertQuote(converting.id, method, { id: session.user?.id, name: session.user?.name }, {
        mode: convertMode,
        fee: convertFreightState.fee,
        freight: convertFreightState.info,
        at: convertAt ? new Date(convertAt).getTime() : Date.now(),
      })
      setConverting(null)
      const sale = (await db.sales.get(saleId)) ?? null
      if (!sale || !settings) setTicket(sale)
      else {
        const mode = printMode(settings, 'sale')
        if (mode === 'off') {
          if (opensDrawer(sale, settings)) void pulseCashDrawer(settings)
        } else if (mode === 'ask') setTicketAsk(sale)
        else {
          setTicketAuto(true)
          setTicket(sale)
        }
      }
    } catch (err) {
      setConvertError(err instanceof Error ? err.message : 'No se pudo convertir la cotización.')
    } finally {
      setBusy(false)
    }
  }

  const printQuote = (quotes ?? []).find((quote) => quote.id === printId)
  const printPhone = printQuote?.customerId
    ? (customers ?? []).find((customer) => customer.id === printQuote.customerId)?.phone
    : undefined
  const convertGoods = converting ? roundMoney(converting.total - (converting.deliveryMode === 'delivery' ? converting.deliveryFee ?? 0 : 0)) : 0
  const convertFreight = convertMode === 'delivery' ? convertFreightState.fee : 0
  const quotesPage = useShowMore(quotes ?? [], 8)
  const convertCustomer = converting ? (customers ?? []).find((customer) => customer.id === converting.customerId) ?? (customers ?? []).find((customer) => customer.name === converting.customerName) : undefined
  const convertTotal = roundMoney(convertGoods + convertFreight)
  const convertPlan = converting && method === 'credit' ? previewCreditPlan(convertTotal, customerCreditTerms(rules, convertCustomer)) : null
  const convertCreditBlock = converting && method === 'credit'
    ? rules.requireRegistered && !converting.customerId ? 'Esta cotización no tiene un cliente registrado para vender a crédito.'
      : creditLimitError(creditLimitOf(rules, convertCustomer), (credits ?? []).find((item) => item.customerName === (convertCustomer?.name ?? converting.customerName))?.balance ?? 0, convertPlan?.total ?? convertTotal, money)
    : ''
  const noticeLine = notice?.key != null ? priced.find(({ line }) => line.key === notice.key) : undefined
  const showNotice = notice && (notice.key == null || (noticeLine && noticeLine.unit !== 'Caja' && noticeLine.qty >= noticeLine.product.wholesaleMinQty))

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs uppercase tracking-[0.24em] text-cyan-300">Ventas</p>
        <h2 className="mt-1 text-3xl font-semibold">Cotizaciones</h2>
        <p className="mt-1 text-sm text-slate-400">Agrega varios productos con su unidad, compártela e imprímela. El stock baja solo al convertirla en venta.</p>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section className="glass min-w-0 rounded-3xl p-5">
          <h3 className="text-lg font-semibold">Productos</h3>
          <div className="mt-3 flex flex-wrap gap-2">
            {(['public', 'wholesale'] as PriceMode[]).map((mode) => (
              <button key={mode} type="button" aria-pressed={priceMode === mode} onClick={() => choosePriceMode(mode)} className={`rounded-full px-3 py-2 text-sm ${priceMode === mode ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}>
                {mode === 'public' ? 'Precio por unidad' : 'Precio por mayor'}
              </button>
            ))}
          </div>
          {showNotice ? (
            <div role="status" className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-amber-400/15 px-3 py-2.5 text-sm text-orange-300 ring-1 ring-amber-400/40">
              <BadgePercent className="h-5 w-5 shrink-0" />
              <p className="min-w-0 flex-1">{notice.text}</p>
              {noticeLine && noticeLine.price.priceMode !== 'wholesale' ? (
                <button type="button" onClick={() => { updateLine(noticeLine.line.key, { priceMode: 'wholesale', manual: true }); setNotice({ key: noticeLine.line.key, text: `Se aplicó el precio por mayor de ${money(noticeLine.product.wholesalePrice)} a ${noticeLine.product.name}.` }) }} className="rounded-xl bg-orange-500 px-3 py-1.5 text-xs font-semibold text-white">Aplicar mayoreo</button>
              ) : null}
              <button type="button" aria-label="Cerrar aviso" onClick={() => setNotice(null)} className="rounded-lg p-1 hover:bg-white/10"><X className="h-4 w-4" /></button>
            </div>
          ) : null}
          <form className="relative mt-3" onSubmit={(event) => { event.preventDefault(); if (search.trim() && matches[0]) addProduct(matches[0]) }}>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar producto o código para agregar" aria-label="Buscar producto para cotizar" className="field field-search" autoComplete="off" />
          </form>
          <ul aria-label="Productos disponibles" className="mt-2 grid max-h-56 gap-2 overflow-y-auto sm:grid-cols-2">
            {matches.map((product) => (
              <li key={product.id}>
                <button type="button" onClick={() => addProduct(product)} aria-label={`Agregar ${product.name}`} className="flex w-full items-center gap-2 rounded-2xl bg-white/5 p-2 text-left hover:bg-white/10">
                  <ProductThumb photo={product.photo} name={product.name} className="h-9 w-9 shrink-0" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm">{label(product)}</span>
                    <span className="block truncate text-xs text-slate-400">{priceMode === 'wholesale' && product.wholesalePrice > 0 ? `Mayor ${money(product.wholesalePrice)} · Público ${money(product.salePrice)}` : `${money(product.salePrice)}${product.wholesalePrice > 0 ? ` · Mayor ${money(product.wholesalePrice)}${product.wholesaleMinQty > 0 ? ` desde ${product.wholesaleMinQty}` : ''}` : ''}`}</span>
                  </span>
                  <Plus className="h-4 w-4 shrink-0 text-cyan-300" />
                </button>
              </li>
            ))}
            {matches.length === 0 ? <li className="text-sm text-slate-400">No hay productos que coincidan.</li> : null}
          </ul>

          {priced.length === 0 ? <p className="mt-4 rounded-2xl border border-dashed border-white/10 px-4 py-8 text-center text-sm text-slate-400">Todavía no hay productos en esta cotización.</p> : (
            <ul aria-label="Productos cotizados" className="mt-4 space-y-2">
              {priced.map(({ line, product, qty, unit, price }) => (
                <li key={line.key} className="grid gap-2 rounded-2xl bg-white/5 p-3 text-sm md:grid-cols-[minmax(0,1fr)_auto_8.5rem_7rem_auto] md:items-center">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{label(product)}</p>
                    <p className={`text-xs ${price.priceMode === 'wholesale' ? 'text-cyan-300' : 'text-slate-400'}`}>{money(price.unitPrice)} · {PRICE_LABELS[price.priceMode]}</p>
                    {unit !== 'Caja' && wholesaleAvailable(product) && qty < product.wholesaleMinQty && price.priceMode !== 'wholesale' ? (
                      <p className="text-[11px] text-slate-500">Mayoreo desde {product.wholesaleMinQty} · {money(product.wholesalePrice)}</p>
                    ) : null}
                    {unit !== 'Caja' && product.wholesalePrice > 0 ? (
                      <button type="button" onClick={() => { updateLine(line.key, { priceMode: price.priceMode === 'wholesale' ? 'public' : 'wholesale', manual: true }); if (notice?.key === line.key) setNotice(null) }} className="mt-1 rounded-full bg-white/10 px-2.5 py-0.5 text-xs">
                        Usar precio {price.priceMode === 'wholesale' ? 'público' : 'mayor'}
                      </button>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1">
                    <button type="button" aria-label={`Restar ${product.name}`} onClick={() => qty > 1 && updateLine(line.key, { qty: String(qty - 1) })} className="grid h-9 w-9 place-items-center rounded-xl bg-white/10"><Minus className="h-4 w-4" /></button>
                    <input value={line.qty} onChange={(event) => updateLine(line.key, { qty: event.target.value })} inputMode="decimal" aria-label={`Cantidad de ${product.name}`} className="h-9 w-16 rounded-xl bg-black/20 text-center outline-none ring-1 ring-white/10 focus:ring-cyan-400/60" />
                    <button type="button" aria-label={`Sumar ${product.name}`} onClick={() => updateLine(line.key, { qty: String(qty + 1) })} className="grid h-9 w-9 place-items-center rounded-xl bg-white/10"><Plus className="h-4 w-4" /></button>
                  </div>
                  <select value={unit} onChange={(event) => updateLine(line.key, { unit: event.target.value })} aria-label={`Unidad de ${product.name}`} className="h-9 rounded-xl px-2 text-sm outline-none ring-1 ring-white/10">
                    {quoteUnitOptions(product, unitNames).map((option) => (
                      <option key={option} value={option} disabled={option === 'Caja' && !hasBoxPrice(product)}>
                        {option === 'Caja' && !hasBoxPrice(product) ? 'Caja (sin precio)' : option}
                      </option>
                    ))}
                  </select>
                  <p className="font-semibold md:text-right">{money(price.unitPrice * qty)}</p>
                  <button type="button" aria-label={`Quitar ${product.name}`} onClick={() => setLines((current) => current.filter((item) => item.key !== line.key))} className="justify-self-start rounded-lg p-2 text-slate-400 hover:bg-white/10"><Trash2 className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="glass h-fit space-y-4 rounded-3xl p-5">
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">Cliente</h3>
              <button type="button" onClick={() => setCustomerOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-xs"><UserPlus className="h-4 w-4 text-cyan-300" />Nuevo cliente</button>
            </div>
            <select aria-label="Cliente de la cotización" value={customerId} onChange={(event) => setCustomerId(event.target.value)} className="field">
              <option value="">Cliente mostrador</option>
              {(customers ?? []).map((customer) => <option key={customer.id} value={customer.id}>{customer.name}</option>)}
            </select>
            {selectedCustomer && (selectedCustomer.phone || selectedCustomer.address) ? <p className="mt-1 text-xs text-slate-400">{[selectedCustomer.phone, selectedCustomer.address].filter(Boolean).join(' · ')}</p> : null}
          </div>

          <div>
            <p className="mb-2 text-sm text-slate-400">Entrega</p>
            <div role="group" aria-label="Entrega de la cotización" className="grid grid-cols-3 gap-1 rounded-2xl bg-white/5 p-1 text-xs">
              {DELIVERY_CHOICES.map(([mode, label]) => (
                <button key={label} type="button" aria-pressed={deliveryMode === mode} onClick={() => setDeliveryMode(mode)} className={`rounded-xl px-2 py-2 ${deliveryMode === mode ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>{label}</button>
              ))}
            </div>
            {deliveryMode === 'delivery' ? (
              <div className="mt-3"><FreightCalculator freight={freight} /></div>
            ) : null}
          </div>

          <input value={note} onChange={(event) => setNote(event.target.value)} className="field" placeholder="Nota para el cliente" />
          {codOn ? <Switch label="Pago contra entrega" help="Al convertirse en venta, el pedido quedará pendiente de cobro al entregar." checked={cod} onChange={setCod} /> : null}
          <Switch label="Mostrar impuesto en el PDF" help={showTax ? (taxRate > 0 ? `El PDF desglosa la base y el impuesto de ${taxRate}%.` : 'El PDF desglosa el impuesto en 0%. Configura la tasa en Configuración o elige un cliente con RUC/NIT/RFC.') : 'El PDF incluye el impuesto dentro de los precios y conserva el total.'} checked={showTax} onChange={setShowTax} />

          <div className="space-y-1 border-t border-white/10 pt-3 text-sm">
            <div className="flex justify-between text-slate-400"><span>{settings?.taxMode === 'included' && taxed.taxAmount > 0 ? 'Base gravable' : 'Subtotal'}</span><span>{money(settings?.taxMode === 'included' ? subtotal - taxed.taxAmount : subtotal)}</span></div>
            <div className="flex justify-between text-slate-400"><span>{taxRate > 0 ? `Impuesto ${taxRate}%${settings?.taxMode === 'included' ? ' incluido' : ''}` : 'Sin impuesto'}</span><span>{money(taxed.taxAmount)}</span></div>
            {deliveryMode === 'delivery' ? <div className="flex justify-between text-slate-400"><span>Flete</span><span>{money(lines.length ? deliveryFee : 0)}</span></div> : null}
            <div className="flex justify-between text-lg font-semibold"><span>Total</span><span>{money(total)}</span></div>
          </div>
          {error ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}
          <button type="button" disabled={saving || priced.length === 0} onClick={() => void handleSave()} className="w-full rounded-2xl bg-cyan-400 px-4 py-3 text-sm font-semibold text-slate-950 disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar cotización'}</button>
        </section>
      </div>

      <section className="glass rounded-3xl p-5">
        <h3 className="mb-4 text-lg font-semibold">Cotizaciones guardadas</h3>
        {canConvert && !shift ? <p className="mb-3 text-sm text-orange-300">Abre la caja para convertir una cotización en venta.</p> : null}
        {(quotes ?? []).length === 0 ? <p className="text-sm text-slate-400">No hay cotizaciones todavía.</p> : (
          <>
          <ul className="space-y-2">
            {quotesPage.page.map((quote) => (
              <li key={quote.id} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-white/5 px-3 py-3 text-sm">
                <div>
                  <p className="font-medium">{quoteCode(quote)} · {quote.customerName}</p>
                  {quote.cod ? <div className="mt-1"><PendingBadge kind="cod" amount={money(quote.total)} /></div> : null}
                  <p className="text-xs text-slate-400">{formatDateTime(quote.createdAt, locale)} · {money(quote.total)} · {quote.items.length} {quote.items.length === 1 ? 'producto' : 'productos'}{quote.deliveryMode ? ` · ${quoteDeliveryLabel(quote)}` : ''} · {quote.status === 'open' ? 'Abierta' : `Convertida${quote.saleId ? ` en ${saleFolio(quote.saleId)}` : ''}`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setPrintId(quote.id ?? null)} className="rounded-xl bg-white/10 px-3 py-2 text-xs">Ver y compartir</button>
                  {settings ? <PdfActions compact build={() => quoteDocument(quote, settings)} settings={settings} /> : null}
                  {quote.status === 'open' && canConvert ? (
                    <>
                      <Link to={`/caja?cotizacion=${quote.id}`} className="rounded-xl bg-cyan-400/15 px-3 py-2 text-xs text-cyan-200">Abrir en POS</Link>
                      <button type="button" disabled={!shift} onClick={() => askConvert(quote)} className="rounded-xl bg-orange-500 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">Convertir en venta</button>
                    </>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {quotesPage.more}
          </>
        )}
      </section>

      {converting ? (
        <PosDialog title="Convertir en venta" onClose={() => setConverting(null)}>
          <p className="text-sm text-slate-400">{quoteCode(converting)} · {converting.customerName}</p>
          <p className="mt-3 text-sm font-medium">¿Es recogida o envío?</p>
          <div className="mt-2 grid grid-cols-2 gap-2" role="group" aria-label="Entrega de la venta">
            <button type="button" aria-pressed={convertMode === 'pickup'} onClick={() => setConvertMode('pickup')} className={`flex items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-semibold ${convertMode === 'pickup' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}><Store className="h-4 w-4" />Recogida</button>
            <button type="button" disabled={!canDeliver} aria-pressed={convertMode === 'delivery'} onClick={() => setConvertMode('delivery')} className={`flex items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-semibold disabled:opacity-40 ${convertMode === 'delivery' ? 'bg-cyan-400 text-slate-950' : 'bg-white/10'}`}><Truck className="h-4 w-4" />Envío</button>
          </div>
          {convertMode === 'delivery' ? (
            <div className="mt-3 grid gap-2">
              <FreightCalculator freight={convertFreightState} />
              <label className="text-xs text-slate-400">Fecha y hora de entrega<input type="datetime-local" value={convertAt} onChange={(event) => setConvertAt(event.target.value)} className="field mt-1" /></label>
            </div>
          ) : null}
          <label className="mt-3 block text-xs text-slate-400">
            Forma de pago
            <select value={method} onChange={(event) => setMethod(event.target.value as PaymentMethod)} className="field mt-1">
              {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).filter((item) => (item !== 'credit' || (session.can('posCredit') && rules.enabled)) && (item !== 'cod' || codOn)).map((item) => <option key={item} value={item}>{PAYMENT_LABELS[item]}</option>)}
            </select>
          </label>
          <div className="mt-3 space-y-1 rounded-2xl bg-white/5 p-3 text-sm">
            <div className="flex justify-between text-slate-400"><span>Productos</span><span>{money(convertGoods)}</span></div>
            {convertMode === 'delivery' ? <div className="flex justify-between text-slate-400"><span>Flete</span><span>{money(convertFreight)}</span></div> : null}
            <div className="flex justify-between font-semibold"><span>Total</span><span>{money(convertGoods + convertFreight)}</span></div>
          </div>
          {method === 'cod' ? <p className="mt-3 rounded-xl status-low px-3 py-2 text-sm">El pedido quedará pendiente de cobro al entregar.</p> : null}
          {convertCreditBlock ? <p role="alert" className="mt-3 rounded-xl status-out px-3 py-2 text-sm">Venta a crédito bloqueada. {convertCreditBlock}</p> : null}
          {convertError ? <p role="alert" className="mt-3 text-sm text-orange-300">{convertError}</p> : null}
          <button type="button" disabled={!convertMode || busy || Boolean(convertCreditBlock)} onClick={() => void handleConvert()} className="mt-4 w-full rounded-2xl bg-orange-500 py-3 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Convirtiendo…' : 'Confirmar venta'}</button>
        </PosDialog>
      ) : null}

      {customerOpen ? <QuickCustomerDialog submitLabel="Guardar y usar en esta cotización" onClose={() => setCustomerOpen(false)} onCreated={(id) => setCustomerId(String(id))} /> : null}
      {ticketAsk && settings ? (
        <ReceiptAskDialog
          settings={settings}
          title={`Venta de ${ticketAsk.customerName || 'mostrador'}`}
          renderTicket={(width) => <SaleAskTicket sale={ticketAsk} settings={settings} width={width} />}
          ticketText={saleTicketText(ticketAsk, settings)}
          document={saleReceiptDocument(ticketAsk, settings)}
          phone={ticketAsk.customerPhone}
          email={(customers ?? []).find((customer) => customer.id === ticketAsk.customerId)?.email}
          drawer={opensDrawer(ticketAsk, settings)}
          onClose={() => setTicketAsk(null)}
          onWidthChange={(width) => void saveTicketWidth(width)}
        />
      ) : null}
      {ticket && settings ? <TicketModal justSold autoPrint={ticketAuto} sale={ticket} settings={settings} onClose={() => { setTicket(null); setTicketAuto(false) }} onWidthChange={(width) => void saveTicketWidth(width)} /> : null}
      {printQuote && settings ? (
        <QuoteModal
          quote={printQuote}
          settings={settings as AppSettings}
          phone={printPhone}
          onClose={() => setPrintId(null)}
          onTogglePdfTax={(show) => printQuote.id && void setQuotePdfTax(printQuote.id, show)}
        />
      ) : null}
    </div>
  )
}
