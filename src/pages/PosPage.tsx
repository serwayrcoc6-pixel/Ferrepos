import { productLabel } from '../lib/sizes'
import { useLiveQuery } from 'dexie-react-hooks'
import { Calculator, Camera, LayoutPanelLeft, Gift, History, Minus, PackageCheck, PauseCircle, Plus, Search, ShoppingBag, Store, Trash2, Truck, Volume2, VolumeX, Zap } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { BarcodeScanner } from '../components/BarcodeScanner'
import { PosDialog, QuickCalculator, QuickCustomerDialog } from '../components/PosTools'
import { BestSellers, CategoryBar, PromoBadge } from '../components/PosCatalogBars'
import { FreightCalculator, useFreight } from '../components/FreightCalculator'
import { PosKeypad, type KeypadMode } from '../components/PosKeypad'
import { PreviousSalesModal } from '../components/PreviousSalesModal'
import { ProductThumb } from '../components/ProductThumb'
import { TicketModal } from '../components/TicketModal'
import { ReceiptAskDialog } from '../components/ReceiptAskDialog'
import { SaleAskTicket } from '../components/ReceiptTickets'
import { saleReceiptDocument, saleTicketText } from '../lib/receiptDocs'
import { printMode, pulseCashDrawer } from '../lib/printRules'
import { opensDrawer } from '../lib/printer'
import { CashDrawerButton } from '../components/CashDrawerButton'
import { couponError, couponLabel, normalizeCoupon } from '../lib/campaigns'
import { Link, useSearchParams } from 'react-router-dom'
import { useSession } from '../context/SessionContext'
import { setPosActivity } from '../db/autoBackup'
import { db, getOpenShift, getSettings } from '../db/database'
import { COMMAND_EVENT, COMMANDS, describeStep, macroSettings, shortcutFor, takeQueuedCommand } from '../lib/macros'
import { isCoarsePointer, useHidScanner } from '../lib/hidScanner'
import { isDeviceSoundsMuted, playPosSound, setDeviceSoundsMuted } from '../lib/soundEffects'
import { lineBaseQty, packAvailable } from '../db/catalog'
import { checkout, comboLineId, comboStatus, holdCart, lastClosedShift, openShift, removeHeldCart, savePosStyle, saveTicketWidth, searchPosProducts } from '../db/operations'
import { formatDateTime } from '../lib/dates'
import { resolveLinePrice } from '../lib/pricing'
import { comboRegularPrice, promoLabel, promoPrice } from '../lib/promotions'
import { creditFrequencies, creditTermsProblem, DOWN_PAYMENT_METHODS, creditLimitError, creditLimitOf, creditRules, customerCreditTerms, customerPunctuality, customerSchedule, moraDays, previewCreditPlan, resolveCreditTerms } from '../lib/credit'
import { CreditPayDialog } from '../components/RecordDialogs'
import { CreditUnlockDialog } from '../components/CreditUnlockDialog'
import { CreditTermsEditor } from '../components/CreditTermsEditor'
import { currencyLocale, dualCurrencyOn, toSecondary } from '../lib/currency'
import { calcDiscount, formatMoney, parseMoney, roundMoney } from '../lib/money'
import { applyTax, effectiveTaxRate, loyaltyEarned, pointsStillValid, pointsValidity } from '../lib/tax'
import { quoteCode } from '../lib/quoteShare'
import {
  baseUnit,
  PAYMENT_LABELS,
  POS_STYLES,
  type PosStyle,
  type Combo,
  type CommandId,
  type Macro,
  type CreditTerms,
  type PriceMode,
  type ComboItem,
  type AppSettings,
  type DeliveryMode,
  type HeldCart,
  type DiscountMode,
  type PaymentMethod,
  type Product,
  type Sale,
  type SaleLine,
  type SaleUnit,
  type TicketWidth,
} from '../types'
import { PRICE_LABELS, type DownPaymentMethod } from '../types'

const EMPTY_PRODUCTS: Product[] = []
const CASH_PRESETS = [50, 100, 200, 500, 1000]

export function PosPage() {
  const session = useSession()
  const products = useLiveQuery(() => db.products.orderBy('name').toArray(), [], [])
  const warehouses = useLiveQuery(() => db.warehouses.orderBy('name').toArray(), [], [])
  const stocks = useLiveQuery(() => db.warehouseStocks.toArray(), [], [])
  const customers = useLiveQuery(() => db.customers.orderBy('name').toArray(), [], [])
  const settings = useLiveQuery(() => getSettings())
  const shift = useLiveQuery(() => getOpenShift(session.user?.id), [session.user?.id])
  const heldCarts = useLiveQuery(() => db.heldCarts.orderBy('createdAt').reverse().toArray(), [], [])
  const combos = useLiveQuery(() => db.combos.toArray(), [], [])
  const credits = useLiveQuery(() => db.credits.toArray(), [], [])
  const creditSales = useLiveQuery(() => db.sales.where('paymentMethod').equals('credit').toArray(), [], [])
  const creditReturns = useLiveQuery(() => db.returns.toArray(), [], [])
  const creditPayments = useLiveQuery(() => db.creditPayments.toArray(), [], [])
  const searchRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<SaleLine[]>([])
  const [discountMode, setDiscountMode] = useState<DiscountMode>('amount')
  const [discountValue, setDiscountValue] = useState('')
  const campaigns = useLiveQuery(() => db.campaigns.filter((item) => Boolean(item.couponCode)).toArray(), [], [])
  const [couponInput, setCouponInput] = useState('')
  const [couponCode, setCouponCode] = useState('')
  const [couponNotice, setCouponNotice] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [amountPaid, setAmountPaid] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [pointsToRedeem, setPointsToRedeem] = useState('')
  const [creditFor, setCreditFor] = useState('')
  const [pick, setPick] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [ticket, setTicket] = useState<Sale | null>(null)
  const [ticketAsk, setTicketAsk] = useState<Sale | null>(null)
  const [ticketAuto, setTicketAuto] = useState(false)
  const [drawerNotice, setDrawerNotice] = useState('')
  const [cartOpen, setCartOpen] = useState(false)
  const [previousOpen, setPreviousOpen] = useState(false)
  const [scannerOpen, setScannerOpen] = useState(false)
  const [deviceMuted, setDeviceMuted] = useState(() => isDeviceSoundsMuted())
  const [warehouseName, setWarehouseName] = useState('Principal')
  const [chosenDelivery, setDeliveryMode] = useState<DeliveryMode>('pickup')
  const [deliveryAt, setDeliveryAt] = useState('')
  const [heldOpen, setHeldOpen] = useState(false)
  const [heldLabel, setHeldLabel] = useState('')
  const [heldError, setHeldError] = useState('')
  const [calculatorOpen, setCalculatorOpen] = useState(false)
  const [creditPayOpen, setCreditPayOpen] = useState(false)
  const [creditOverridePin, setCreditOverridePin] = useState('')
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [customerOpen, setCustomerOpen] = useState(false)
  const [partialDelivery, setPartialDelivery] = useState(false)
  const [quoteId, setQuoteId] = useState<number | undefined>()
  const [creditDraft, setCreditDraft] = useState<{ customer: string; terms: CreditTerms } | null>(null)
  const [withDown, setWithDown] = useState(false)
  const [downInput, setDownInput] = useState('')
  const [downMethod, setDownMethod] = useState<DownPaymentMethod>('cash')
  const [category, setCategory] = useState('')
  const [quoteDeliveryAsk, setQuoteDeliveryAsk] = useState(false)
  const [keypadMode, setKeypadMode] = useState<KeypadMode>('qty')
  const [keypadValue, setKeypadValue] = useState('')
  const [activeLine, setActiveLine] = useState('')
  const [discountOpen, setDiscountOpen] = useState(false)
  const [commandNotice, setCommandNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const [macroFinish, setMacroFinish] = useState<{ kind: 'checkout' | 'hold'; exact: boolean } | null>(null)
  const [openingCash, setOpeningCash] = useState(false)
  const holding = useRef(false)
  const [params, setParams] = useSearchParams()
  const quoteParam = Number(params.get('cotizacion')) || 0

  const locale = settings?.locale ?? 'es-MX'
  const currency = settings?.currency ?? 'MXN'

  const posStyle: PosStyle = settings?.posStyle ?? 'classic'
  const split = posStyle === 'split'
  const compact = posStyle === 'compact'
  const counter = posStyle === 'counter'
  const touch = posStyle === 'touch'
  const keyboard = posStyle === 'keyboard'
  const listCards = compact || counter
  const categoriesOn = settings?.modules.posCategories !== false
  const advancedOn = settings?.modules.posAdvanced !== false
  const bestSellersOn = advancedOn && settings?.modules.posBestSellers !== false
  const calculatorOn = advancedOn && settings?.modules.posCalculator !== false
  const heldOn = advancedOn && settings?.modules.posHeldCarts !== false
  const deliveryOn = advancedOn && settings?.modules.posDelivery !== false && session.can('posDelivery')
  const deliveryMode: DeliveryMode = deliveryOn ? chosenDelivery : 'pickup'
  const rules = creditRules(settings)
  const activeCategory = categoriesOn && !keyboard && !counter ? category : ''
  const multiWarehouse = settings?.modules.multiWarehouse !== false
  const where = multiWarehouse ? ` en ${warehouseName}` : ''

  const multiplier = keyboard ? /^\s*(\d+(?:[.,]\d+)?)\s*\*(.*)$/.exec(query) : null
  const searchQty = multiplier ? Number(multiplier[1].replace(',', '.')) || 1 : 1
  const searchTerm = multiplier ? multiplier[2] : query
  const filtered = useMemo(() => {
    const found = searchPosProducts(products ?? [], searchTerm)
    return activeCategory ? found.filter((product) => (product.category || 'General') === activeCategory) : found
  }, [products, searchTerm, activeCategory])

  const productMap = useMemo(() => new Map((products ?? []).map((item) => [item.id, item])), [products])
  const comboPrice = (combo: Combo) => promoPrice(combo, comboRegularPrice(combo, productMap))

  const promos = useMemo(() => {
    const map = new Map<number, Combo>()
    for (const combo of combos ?? []) {
      if (comboStatus(combo) !== 'active') continue
      for (const part of combo.items) {
        const current = map.get(part.productId)
        if (!current) map.set(part.productId, combo)
        else if (combo.kind === 'product') {
          const regular = productMap.get(part.productId)?.salePrice ?? 0
          if (current.kind !== 'product' || promoPrice(combo, regular) < promoPrice(current, regular)) map.set(part.productId, combo)
        }
      }
    }
    return map
  }, [combos, productMap])
  const promoIds = useMemo(() => new Set(promos.keys()), [promos])

  const activeCombos = useMemo(() => {
    const q = searchTerm.trim().toLowerCase()
    return (combos ?? []).filter((combo) => comboStatus(combo) === 'active' && (!q || combo.name.toLowerCase().includes(q) || combo.items.some((item) => item.name.toLowerCase().includes(q))))
  }, [combos, searchTerm])

  const subtotal = useMemo(
    () => roundMoney(cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)),
    [cart],
  )
  const canDiscount = session.can('posDiscount')
  const couponsOn = Boolean(settings?.modules.campaigns) && (campaigns ?? []).length > 0
  const coupon = couponCode ? (campaigns ?? []).find((item) => item.couponCode === couponCode) : undefined
  const couponProblem = couponCode && settings ? couponError(coupon, settings) : ''
  const activeCoupon = coupon && !couponProblem ? coupon : undefined
  const discountAmount = activeCoupon ? calcDiscount(subtotal, activeCoupon.discountMode, activeCoupon.discountValue) : canDiscount ? calcDiscount(subtotal, discountMode, parseMoney(discountValue)) : 0
  const selectedCustomer = (customers ?? []).find((customer) => String(customer.id) === customerId)
  const customerPoints = selectedCustomer ? pointsStillValid(selectedCustomer.points, selectedCustomer.pointsExpireAt) : 0
  const loyaltyOn = settings?.modules?.loyalty !== false
  const redeemPoints = loyaltyOn ? Math.max(0, Math.floor(Number.parseFloat(pointsToRedeem) || 0)) : 0
  const pointsDiscount = roundMoney(
    Math.min(Math.max(0, subtotal - discountAmount), redeemPoints * (settings?.loyaltyPointValue ?? 0)),
  )
  const taxRate = effectiveTaxRate(settings, selectedCustomer?.taxId)
  const taxed = applyTax(subtotal - discountAmount - pointsDiscount, taxRate, settings?.taxMode ?? 'additional')
  const taxSkipped = Boolean(settings?.taxEnabled && settings.taxOnlyWithTaxId && settings.taxRate > 0 && taxRate === 0 && cart.length > 0)
  const earnedPreview = loyaltyOn && selectedCustomer && settings ? loyaltyEarned(taxed.total, settings.loyaltySpendStep, settings.loyaltyPointsPerStep, settings.loyaltyMinPurchase ?? 0) : 0
  const nextPoints = Math.max(0, customerPoints - redeemPoints) + earnedPreview
  const validityPreview = loyaltyOn && selectedCustomer && nextPoints > 0
    ? pointsValidity(settings?.loyaltyExpireDays, selectedCustomer.pointsExpireAt, locale)
    : ''
  const partialOn = Boolean(settings?.modules.partialDelivery)
  const codOn = Boolean(settings?.modules.cod)
  const label = (product: Product) => (settings?.modules.sizes !== false ? productLabel(product) : product.name)
  const freight = useFreight(settings, cart, products ?? EMPTY_PRODUCTS, 'zone')
  const deliveryFee = deliveryMode === 'delivery' ? freight.fee : 0
  const storeCredit = selectedCustomer?.storeCredit ?? 0
  const useStoreCredit = storeCredit > 0 && creditFor === customerId
  const storeCreditUsed = useStoreCredit ? roundMoney(Math.min(storeCredit, taxed.total)) : 0
  const total = roundMoney(taxed.total - storeCreditUsed + (cart.length > 0 ? deliveryFee : 0))
  const paid = paymentMethod === 'cash' ? parseMoney(amountPaid) : total
  const change = paymentMethod === 'cash' ? roundMoney(Math.max(0, paid - total)) : 0
  const money = (value: number) => formatMoney(value, locale, currency)
  const creditName = selectedCustomer?.name || customerName.trim()
  const creditHolder = selectedCustomer ?? (customers ?? []).find((customer) => customer.name === creditName)
  const creditKey = String(creditHolder?.id ?? '')
  const creditTerms = resolveCreditTerms(rules, rules.allowPosOverride && creditDraft?.customer === creditKey ? creditDraft.terms : customerCreditTerms(rules, creditHolder))
  const downActive = paymentMethod === 'credit' && withDown
  const downValue = downActive ? roundMoney(parseMoney(downInput)) : 0
  const downError = !downActive ? '' : !(downValue > 0) ? 'Escribe el monto del pago inicial.' : downValue >= total ? 'El pago inicial debe ser menor que el total de la venta.' : ''
  const financed = downActive && !downError ? roundMoney(total - downValue) : total
  const creditPreview = paymentMethod === 'credit' && cart.length > 0 ? previewCreditPlan(financed, creditTerms) : null
  const creditLimit = creditLimitOf(rules, creditHolder)
  const creditBalance = (credits ?? []).find((item) => item.customerName === creditName)?.balance ?? 0
  const customerCreditSales = (creditSales ?? []).filter((sale) => sale.customerId === selectedCustomer?.id || sale.customerName === creditName)
  const customerCreditPayments = (creditPayments ?? []).filter((payment) => payment.customerId === selectedCustomer?.id || payment.customerName === creditName)
  const customerCreditSchedule = creditName && creditBalance > 0 ? customerSchedule(customerCreditSales, creditReturns ?? [], creditBalance) : []
  const customerMoraDays = moraDays(customerCreditSchedule, rules.graceDays ?? 0)
  const paymentHabit = selectedCustomer ? customerPunctuality(customerCreditSales, creditReturns ?? [], customerCreditPayments, rules.graceDays ?? 0) : null
  const canPayCredit = session.can('pos') || session.can('creditPayments') || session.can('salesPay') || session.can('adminPay')
  const creditAvailable = creditLimit != null ? roundMoney(Math.max(0, creditLimit - Math.max(0, creditBalance))) : undefined
  const limitError = creditName ? creditLimitError(creditLimit, creditBalance, creditPreview?.total ?? financed, money) : ''
  let neededDown = 0
  if (limitError && creditAvailable != null && creditAvailable > 0) {
    neededDown = Math.ceil((total - creditAvailable / (1 + (creditTerms.interestRate || 0) / 100)) * 100) / 100
    while (neededDown < total && (previewCreditPlan(roundMoney(total - neededDown), creditTerms)?.total ?? 0) > creditAvailable) neededDown = roundMoney(neededDown + 0.01)
  }
  const creditBlock = paymentMethod !== 'credit' || cart.length === 0 ? ''
    : !rules.enabled ? 'Las ventas a crédito están desactivadas.'
    : rules.requireRegistered && !selectedCustomer ? 'Selecciona un cliente registrado para vender a crédito.'
    : customerMoraDays > 0 && !creditOverridePin ? `Este cliente tiene una cuota vencida en mora (${customerMoraDays} ${customerMoraDays === 1 ? 'día' : 'días'}). Registra un abono o desbloquea con autorización.`
    : creditTermsProblem(rules, creditTerms) || downError || limitError

  const blurSearch = () => {
    searchRef.current?.blur()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
  }
  const keepSearchReady = () => {
    if (isCoarsePointer()) {
      blurSearch()
      return
    }
    searchRef.current?.focus()
  }

  useEffect(() => {
    if (!isCoarsePointer()) searchRef.current?.focus()
  }, [])

  useEffect(() => {
    const names = (warehouses ?? []).filter((item) => item.active).map((item) => item.name)
    if (names.length > 0 && !names.includes(warehouseName)) setWarehouseName(names[0])
  }, [warehouses, warehouseName])

  const { load: loadFreight, reset: resetFreight } = freight
  useEffect(() => {
    if (!quoteParam || !settings || !(products ?? []).length) return
    let cancelled = false
    void db.quotes.get(quoteParam).then((quote) => {
      if (cancelled) return
      setParams({}, { replace: true })
      if (!quote?.id || quote.status !== 'open' || !settings.modules.quoteConversion || !session.can('quoteConvert')) {
        setError('La cotización ya no está disponible.')
        return
      }
      const lines: SaleLine[] = []
      for (const item of quote.items) {
        const product = (products ?? []).find((entry) => entry.id === item.productId)
        if (!product) continue
        if (item.saleUnit === 'pack') {
          if (!packAvailable(product)) continue
          lines.push({ ...item, name: settings.modules.sizes ? productLabel(product) : product.name, unitPrice: product.packPrice ?? 0, priceMode: 'pack', purchasePrice: product.purchasePrice, packSize: product.packSize, baseQty: lineBaseQty({ qty: item.qty, saleUnit: 'pack', packSize: product.packSize }), unitLabel: item.unitLabel || 'Caja' })
          continue
        }
        const priced = resolveLinePrice(product, item.qty, item.priceMode, item.priceManual)
        lines.push({ ...item, name: settings.modules.sizes ? productLabel(product) : product.name, unitPrice: priced.unitPrice, priceMode: priced.priceMode, purchasePrice: product.purchasePrice, saleUnit: 'unit', baseQty: item.qty, unitLabel: item.unitLabel || baseUnit(product.unit) })
      }
      setCart(lines)
      setDeliveryMode('pickup')
      setPartialDelivery(false)
      if (quote.deliveryFee !== undefined) loadFreight(quote.freight, quote.deliveryFee, true)
      else resetFreight()
      setQuoteDeliveryAsk(session.can('posDelivery') && settings.modules.posAdvanced !== false && settings.modules.posDelivery !== false)
      setQuoteId(quote.id)
      if (quote.cod && settings.modules.cod) setPaymentMethod('cod')
      setCustomerId(quote.customerId ? String(quote.customerId) : '')
      setCustomerName(!quote.customerId && quote.customerName !== 'Cliente mostrador' ? quote.customerName : '')
      setError(lines.length < quote.items.length ? 'Algunos productos de la cotización ya no están en inventario.' : '')
    })
    return () => { cancelled = true }
  }, [quoteParam, settings, products, session, setParams, loadFreight, resetFreight])

  function priceLine(product: Product, qty: number, mode?: PriceMode, manual = false) {
    const priced = resolveLinePrice(product, qty, mode, manual)
    const promo = quoteId ? undefined : promos.get(product.id ?? 0)
    if (promo?.kind === 'product') {
      const special = promoPrice(promo, product.salePrice)
      if (special < priced.unitPrice) return { unitPrice: special, priceMode: priced.priceMode, promoId: promo.id, regularPrice: product.salePrice }
    }
    return { ...priced, promoId: undefined, regularPrice: undefined }
  }

  function available(product: Product) {
    if (!multiWarehouse) return product.stock
    const warehouse = (warehouses ?? []).find((item) => item.name === warehouseName)
    if (!product.id || !warehouse?.id) return product.stock
    return (stocks ?? []).find((item) => item.productId === product.id && item.warehouseId === warehouse.id)?.qty ?? 0
  }

  function reserved(productId: number, saleUnit: SaleUnit, cartNow: SaleLine[]) {
    return cartNow.reduce((sum, item) => {
      if (item.components) {
        const part = item.components.find((entry) => entry.productId === productId)
        return sum + (part ? part.qty * item.qty : 0)
      }
      if (item.productId === productId && (item.saleUnit ?? 'unit') !== saleUnit) return sum + lineBaseQty(item)
      return sum
    }, 0)
  }

  function comboShortage(components: ComboItem[], qty: number, cartNow: SaleLine[], lineId: number): string {
    for (const part of components) {
      const product = (products ?? []).find((item) => item.id === part.productId)
      if (!product) return `${part.name} ya no está en inventario.`
      const others = cartNow.filter((item) => item.productId !== lineId).reduce((sum, item) => {
        if (item.components) return sum + (item.components.find((entry) => entry.productId === part.productId)?.qty ?? 0) * item.qty
        return item.productId === part.productId ? sum + lineBaseQty(item) : sum
      }, 0)
      const stock = available(product)
      if (others + part.qty * qty > stock) return `Stock insuficiente de ${product.name}${where}. Quedan ${stock}.`
    }
    return ''
  }

  function addCombo(combo: Combo) {
    if (!combo.id) return
    if (combo.kind === 'product') {
      const product = productMap.get(combo.items[0]?.productId)
      if (product) addProduct(product)
      else setError('El producto de esta promoción ya no está en inventario.')
      return
    }
    const lineId = comboLineId(combo.id)
    const existing = cart.find((item) => item.productId === lineId)
    const nextQty = (existing?.qty ?? 0) + 1
    const shortage = comboShortage(combo.items, nextQty, cart, lineId)
    if (shortage) {
      setError(shortage)
      return
    }
    setError('')
    const line: SaleLine = {
      productId: lineId,
      comboId: combo.id,
      components: combo.items,
      barcode: `COMBO-${combo.id}`,
      name: combo.name,
      qty: nextQty,
      unitPrice: comboPrice(combo),
      purchasePrice: roundMoney(combo.items.reduce((sum, part) => sum + ((products ?? []).find((item) => item.id === part.productId)?.purchasePrice ?? 0) * part.qty, 0)),
      priceMode: 'public',
      saleUnit: 'unit',
      baseQty: nextQty,
      unitLabel: 'Combo',
    }
    setCart((current) => (existing ? current.map((item) => (item.productId === lineId ? line : item)) : [...current, line]))
    setActiveLine(`${lineId}-unit`)
    setQuery('')
    keepSearchReady()
  }

  function addProduct(product: Product, saleUnit: SaleUnit = 'unit', count = 1) {
    if (!product.id) return
    const stock = available(product)
    if (stock <= 0) {
      setError(`${product.name} no tiene stock${where}.`)
      return
    }
    if (saleUnit === 'pack' && !packAvailable(product)) {
      setError(`${product.name} no tiene precio por caja.`)
      return
    }
    setError('')
    setActiveLine(`${product.id}-${saleUnit}`)
    setCart((current) => {
      const existing = current.find((item) => item.productId === product.id && (item.saleUnit ?? 'unit') === saleUnit)
      const nextQty = (existing?.qty ?? 0) + count
      const needed = lineBaseQty({ qty: nextQty, saleUnit, packSize: product.packSize }) + reserved(product.id!, saleUnit, current)
      if (needed > stock) {
        setError(`Solo quedan ${stock} ${baseUnit(product.unit)} de ${product.name}${where}.`)
        return current
      }
      if (existing) {
        return current.map((item) => {
          if (item.productId !== product.id || (item.saleUnit ?? 'unit') !== saleUnit) return item
          if (saleUnit === 'pack') {
            return { ...item, qty: nextQty, unitPrice: product.packPrice ?? 0, priceMode: 'pack', baseQty: needed - reserved(product.id!, saleUnit, current) }
          }
          const priced = priceLine(product, nextQty, item.priceManual ? item.priceMode : undefined, item.priceManual)
          return { ...item, ...priced, qty: nextQty, priceManual: item.priceManual, baseQty: nextQty }
        })
      }
      const priced = saleUnit === 'pack'
        ? { unitPrice: product.packPrice ?? 0, priceMode: 'pack' as const }
        : priceLine(product, count)
      return [
        ...current,
        {
          productId: product.id!,
          barcode: product.barcode,
          name: label(product),
          qty: count,
          ...priced,
          purchasePrice: product.purchasePrice,
          saleUnit,
          packSize: saleUnit === 'pack' ? product.packSize : undefined,
          baseQty: saleUnit === 'pack' ? product.packSize : count,
          unitLabel: saleUnit === 'pack' ? product.packLabel || 'Caja' : baseUnit(product.unit),
        },
      ]
    })
    setQuery('')
    setPick(0)
    keepSearchReady()
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault()
    const term = searchTerm.trim().toLowerCase()
    const exact = (products ?? []).find((product) => product.barcode.toLowerCase() === term)
    if (keyboard) {
      if (!term) return
      const chosen = exact ?? filtered[Math.min(pick, filtered.length - 1)]
      if (chosen) {
        if (exact) playPosSound('scanOk')
        addProduct(chosen, 'unit', searchQty)
      } else if (activeCombos.length) addCombo(activeCombos[0])
      else {
        playPosSound('scanMiss')
        setError(`No se encontró "${searchTerm.trim()}".`)
      }
      return
    }
    if (exact) {
      playPosSound('scanOk')
      addProduct(exact)
      return
    }
    if (filtered.length === 1) addProduct(filtered[0])
    else if (term) {
      playPosSound('scanMiss')
      setError(`No se encontró "${searchTerm.trim()}".`)
    }
  }

  const lineKey = (item: SaleLine) => `${item.productId}-${item.saleUnit ?? 'unit'}`
  const keypadLine = cart.find((item) => lineKey(item) === activeLine) ?? cart[cart.length - 1]
  const padMode: KeypadMode = keypadMode === 'cash' && paymentMethod !== 'cash' ? 'qty' : keypadMode

  function changeKeypad(value: string) {
    setKeypadValue(value)
    if (padMode === 'cash') setAmountPaid(value)
    if (padMode === 'code') setQuery(value)
  }

  function applyKeypad() {
    if (!keypadValue) return
    if (padMode === 'code') {
      const exact = (products ?? []).find((product) => product.barcode.toLowerCase() === keypadValue.toLowerCase())
      const found = exact ?? (filtered.length === 1 ? filtered[0] : undefined)
      if (!found) {
        playPosSound('scanMiss')
        setError(`No se encontró el código ${keypadValue}.`)
        return
      }
      playPosSound('scanOk')
      addProduct(found)
      setKeypadValue('')
      return
    }
    const amount = Number.parseFloat(keypadValue)
    if (!Number.isFinite(amount)) return
    if (padMode === 'cash') {
      setAmountPaid(String(amount))
      setKeypadValue('')
      return
    }
    if (!keypadLine) {
      setError('Agrega un producto antes de cambiar la cantidad.')
      return
    }
    if (amount <= 0) {
      setError('Escribe una cantidad mayor a cero.')
      return
    }
    updateQty(keypadLine.productId, keypadLine.saleUnit ?? 'unit', amount)
    setKeypadValue('')
  }

  function updateQty(productId: number, saleUnit: SaleUnit, nextQty: number) {
    const comboLine = cart.find((item) => item.productId === productId && item.comboId)
    if (comboLine) {
      if (nextQty <= 0) {
        setCart((current) => current.filter((item) => item.productId !== productId))
        return
      }
      const shortage = comboShortage(comboLine.components ?? [], nextQty, cart, productId)
      if (shortage) {
        setError(shortage)
        return
      }
      setError('')
      setCart((current) => current.map((item) => (item.productId === productId ? { ...item, qty: nextQty, baseQty: nextQty } : item)))
      return
    }
    const product = (products ?? []).find((item) => item.id === productId)
    if (!product) return
    if (nextQty <= 0) {
      setCart((current) => current.filter((item) => !(item.productId === productId && (item.saleUnit ?? 'unit') === saleUnit)))
      return
    }
    const needed = lineBaseQty({ qty: nextQty, saleUnit, packSize: product.packSize }) + reserved(productId, saleUnit, cart)
    if (needed > available(product)) {
      setError(`Solo quedan ${available(product)} de ${product.name}${where}.`)
      return
    }
    setError('')
    setCart((current) =>
      current.map((item) => {
        if (item.productId !== productId || (item.saleUnit ?? 'unit') !== saleUnit) return item
        if (saleUnit === 'pack') {
          return { ...item, qty: nextQty, baseQty: lineBaseQty({ qty: nextQty, saleUnit, packSize: product.packSize }) }
        }
        const priced = priceLine(product, nextQty, item.priceManual ? item.priceMode : undefined, item.priceManual)
        return { ...item, ...priced, qty: nextQty, priceManual: item.priceManual, baseQty: nextQty }
      }),
    )
  }

  function togglePrice(productId: number, saleUnit: SaleUnit) {
    const product = (products ?? []).find((item) => item.id === productId)
    if (!product || product.wholesalePrice <= 0 || saleUnit === 'pack') return
    setCart((current) =>
      current.map((item) => {
        if (item.productId !== productId || (item.saleUnit ?? 'unit') !== saleUnit) return item
        const nextMode = item.priceMode === 'wholesale' ? 'public' : 'wholesale'
        const priced = priceLine(product, item.qty, nextMode, true)
        return { ...item, ...priced, priceManual: true }
      }),
    )
  }

  async function handleCheckout(exactCash = false) {
    if (busy) return
    if (creditBlock || couponProblem) {
      setError(creditBlock || couponProblem)
      return
    }
    setBusy(true)
    setError('')
    try {
      const sale = await checkout({
        items: cart,
        discountMode,
        discountValue: canDiscount && !activeCoupon ? parseMoney(discountValue) : 0,
        couponCode: activeCoupon?.couponCode,
        paymentMethod,
        amountPaid: exactCash && paymentMethod === 'cash' ? total : paid,
        customerId: selectedCustomer?.id,
        customerName: selectedCustomer?.name || customerName,
        customerPhone: selectedCustomer?.phone || customerPhone,
        pointsToRedeem: redeemPoints,
        useStoreCredit,
        cashierId: session.user?.id,
        cashierName: session.user?.name,
        warehouseName,
        deliveryMode,
        deliveryAt: deliveryMode === 'delivery' && deliveryAt ? new Date(deliveryAt).getTime() : undefined,
        deliveryFee,
        freight: deliveryMode === 'delivery' ? freight.info : undefined,
        partialDelivery: partialOn && partialDelivery,
        quoteId,
        creditTerms: paymentMethod === 'credit' ? creditTerms : undefined,
        downPayment: downActive ? { amount: downValue, method: downMethod } : undefined,
        creditOverridePin: creditOverridePin || undefined,
      })
      playPosSound('sale')
      resetSale()
      setCartOpen(false)
      if (!settings) return
      try {
        const mode = printMode(settings, 'sale')
        if (mode === 'off') {
          if (opensDrawer(sale, settings as AppSettings)) setDrawerNotice(await pulseCashDrawer(settings as AppSettings))
        } else if (mode === 'ask') setTicketAsk(sale)
        else {
          setTicketAuto(true)
          setTicket(sale)
        }
      } catch (printErr) {
        setDrawerNotice(printErr instanceof Error ? printErr.message : 'La venta se guardó. No se pudo imprimir el ticket.')
        setTicket(sale)
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) : 'No se pudo registrar la venta.'
      setError(/object store was not found/i.test(message) ? 'No se pudo guardar la venta en este dispositivo. Recarga FerrePOS e inténtalo de nuevo.' : message)
    } finally {
      setBusy(false)
    }
  }

  async function quickOpenCash() {
    if (openingCash || shift) return
    if (!session.can('cashCreate')) {
      warn('Tu usuario no tiene permiso para abrir la caja.')
      return
    }
    setOpeningCash(true)
    setError('')
    try {
      const expected = (await lastClosedShift(session.user?.id))?.leftForNext ?? 0
      await openShift(expected, session.user?.name ?? 'Cajero')
      playPosSound('cashOpen')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo abrir la caja.')
    } finally {
      setOpeningCash(false)
    }
  }

  function clearCoupon() {
    setCouponCode('')
    setCouponInput('')
    setCouponNotice('')
  }

  function applyCoupon(raw: string) {
    const code = normalizeCoupon(raw)
    if (!code || !settings) return
    const found = (campaigns ?? []).find((item) => item.couponCode === code)
    const problem = couponError(found, settings)
    if (problem) {
      setCouponNotice(problem)
      return
    }
    setCouponCode(code)
    setCouponInput('')
    setCouponNotice('')
  }

  function resetDown() {
    setWithDown(false)
    setDownInput('')
    setDownMethod('cash')
  }

  function resetSale() {
    setCart([])
    setDiscountMode('amount')
    setDiscountValue('')
    clearCoupon()
    setAmountPaid('')
    setCustomerId('')
    setCustomerName('')
    setCustomerPhone('')
    setPointsToRedeem('')
    setCreditFor('')
    setPaymentMethod('cash')
    setDeliveryMode('pickup')
    setDeliveryAt('')
    freight.reset()
    setPartialDelivery(false)
    setQuoteId(undefined)
    setCreditDraft(null)
    setCreditOverridePin('')
    setUnlockOpen(false)
    resetDown()
    setKeypadValue('')
    setKeypadMode('qty')
  }

  function snapshot(label: string): Omit<HeldCart, 'id' | 'createdAt'> {
    return {
      label,
      items: cart,
      warehouseName,
      discountMode,
      discountValue,
      paymentMethod,
      customerId,
      customerName,
      customerPhone,
      pointsToRedeem,
      deliveryMode,
      deliveryAt,
      deliveryFee: String(freight.fee),
      freight: freight.info,
      partialDelivery,
      quoteId,
      couponCode: couponCode || undefined,
    }
  }

  function openHeld() {
    setHeldError('')
    setHeldLabel(selectedCustomer?.name || customerName)
    setHeldOpen(true)
  }

  async function pauseCart() {
    setHeldError('')
    try {
      await holdCart(snapshot(heldLabel))
      resetSale()
      setHeldLabel('')
      setHeldOpen(false)
    } catch (err) {
      setHeldError(err instanceof Error ? err.message : 'No se pudo pausar el carrito.')
    }
  }

  async function resumeCart(held: HeldCart) {
    if (!held.id) return
    setHeldError('')
    try {
      if (cart.length > 0) {
        await holdCart(snapshot(selectedCustomer?.name || customerName.trim() || 'Carrito anterior'))
      }
      await removeHeldCart(held.id)
      setCart(held.items)
      setWarehouseName(held.warehouseName)
      setDiscountMode(held.discountMode)
      setDiscountValue(held.discountValue)
      clearCoupon()
      setCouponCode(held.couponCode ?? '')
      setPaymentMethod((held.paymentMethod === 'credit' && !rules.enabled) || (held.paymentMethod === 'cod' && !codOn) ? 'cash' : held.paymentMethod)
      setAmountPaid('')
      setCustomerId(held.customerId)
      setCustomerName(held.customerName)
      setCustomerPhone(held.customerPhone)
      setPointsToRedeem(held.pointsToRedeem)
      setDeliveryMode(deliveryOn ? held.deliveryMode : 'pickup')
      setDeliveryAt(held.deliveryAt)
      freight.load(held.freight, parseMoney(held.deliveryFee))
      setPartialDelivery(Boolean(held.partialDelivery))
      setQuoteId(held.quoteId)
      setCreditDraft(null)
      resetDown()
      setError('')
      setHeldOpen(false)
    } catch (err) {
      setHeldError(err instanceof Error ? err.message : 'No se pudo recuperar el carrito.')
    }
  }

  const macrosOn = settings?.modules.macros !== false
  const macroConfig = useMemo(() => macroSettings({ macros: settings?.macros }), [settings?.macros])
  const keyFor = (id: CommandId) => (macrosOn ? shortcutFor(macroConfig, id) : '')
  const hint = (id: CommandId) => (keyFor(id) ? ` (${keyFor(id)})` : '')
  const creditAllowed = session.can('posCredit') && rules.enabled
  const macros = macrosOn ? macroConfig.items.filter((macro) => macro.active && macro.steps.every((step) =>
    (step.kind !== 'discount' || canDiscount) &&
    (step.kind !== 'wholesale' || session.can('posWholesale')) &&
    (step.kind !== 'delivery' || step.mode === 'pickup' || deliveryOn) &&
    (step.kind !== 'payment' || step.method !== 'credit' || creditAllowed) &&
    (step.kind !== 'payment' || step.method !== 'cod' || codOn) &&
    (step.kind !== 'hold' || heldOn))) : []
  const macroNames = {
    product: (id: number) => productMap.get(id)?.name ?? 'producto eliminado',
    customer: (id: number) => (customers ?? []).find((item) => item.id === id)?.name ?? 'cliente eliminado',
  }

  const cartActive = cart.length > 0
  useEffect(() => {
    setPosActivity({ cartOpen: cartActive, checkingOut: busy })
    return () => setPosActivity({ cartOpen: false, checkingOut: false })
  }, [cartActive, busy])

  useEffect(() => {
    if (!commandNotice) return
    const timer = window.setTimeout(() => setCommandNotice(null), 3500)
    return () => window.clearTimeout(timer)
  }, [commandNotice])

  const warn = (text: string) => setCommandNotice({ ok: false, text })
  const inform = (text: string) => setCommandNotice({ ok: true, text })
  const focusSearch = () => window.setTimeout(() => {
    if (isCoarsePointer()) {
      blurSearch()
      return
    }
    searchRef.current?.focus()
    searchRef.current?.select()
  }, 0)

  useHidScanner((code) => {
    const exact = (products ?? []).find((product) => product.barcode.toLowerCase() === code.trim().toLowerCase())
    if (exact) {
      playPosSound('scanOk')
      addProduct(exact)
    } else {
      playPosSound('scanMiss')
      setError(`No se encontró el código ${code.trim()}.`)
    }
  }, !scannerOpen && !ticket && !ticketAsk)

  async function quickHold() {
    if (!heldOn) return warn('Los carritos en espera están desactivados.')
    if (cart.length === 0) return openHeld()
    if (holding.current) return
    holding.current = true
    const label = selectedCustomer?.name || customerName.trim() || `Carrito ${(heldCarts ?? []).length + 1} · ${new Date().toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`
    try {
      await holdCart(snapshot(label))
      resetSale()
      setError('')
      setCartOpen(false)
      inform(`${label} quedó en espera.`)
      focusSearch()
    } catch (err) {
      warn(err instanceof Error ? err.message : 'No se pudo pausar el carrito.')
    } finally {
      holding.current = false
    }
  }

  function quickCheckout(forceExact = false) {
    if (busy) return
    if (cart.length === 0) return warn('Agrega productos antes de cobrar.')
    if (!shift) return warn('Tu caja está cerrada. Abre tu turno para cobrar.')
    if (creditBlock) {
      setCartOpen(true)
      return warn(creditBlock)
    }
    if (deliveryMode === 'delivery' && !deliveryAt) return warn('Indica la fecha y hora de entrega antes de cobrar.')
    setCommandNotice(null)
    void handleCheckout(paymentMethod === 'cash' && (forceExact || !amountPaid.trim()))
  }

  function runCommand(id: CommandId) {
    if (busy) return
    if (ticket) {
      if (id !== 'newSale' && id !== 'search') return
      setTicket(null)
      focusSearch()
      return
    }
    if (customerOpen || previousOpen || heldOpen || quoteDeliveryAsk) return
    if (discountOpen && id !== 'discount') setDiscountOpen(false)
    switch (id) {
      case 'newSale':
        if (cart.length > 0) {
          if (heldOn) { void quickHold(); return }
          if (!window.confirm('¿Vaciar el carrito actual e iniciar una venta nueva?')) return
        }
        resetSale()
        setQuery('')
        setError('')
        setCartOpen(false)
        inform('Venta nueva lista.')
        focusSearch()
        return
      case 'search':
        setCartOpen(false)
        focusSearch()
        return
      case 'discount':
        if (!canDiscount) return warn('Tu usuario no puede aplicar descuentos.')
        if (activeCoupon) return warn('Quita el cupón para aplicar otro descuento.')
        if (cart.length === 0) return warn('Agrega productos antes de aplicar un descuento.')
        setDiscountOpen((open) => !open)
        return
      case 'calculator':
        if (!calculatorOn) return warn('La calculadora está desactivada.')
        setCalculatorOpen((open) => !open)
        return
      case 'hold':
        void quickHold()
        return
      case 'checkout':
        quickCheckout()
        return
      case 'newCustomer':
        setCustomerOpen(true)
        return
      case 'delivery':
        if (!deliveryOn) return warn('Los envíos no están disponibles.')
        setPartialDelivery(false)
        setDeliveryMode(deliveryMode === 'delivery' ? 'pickup' : 'delivery')
        if (deliveryMode !== 'delivery') freight.reset()
        return
    }
  }

  function runMacro(macro: Macro) {
    if (busy || macroFinish) return
    const addsProduct = macro.steps.some((step) => step.kind === 'product')
    const needsCart = macro.steps.some((step) => ['discount', 'wholesale', 'checkout', 'hold'].includes(step.kind))
    if (needsCart && !addsProduct && cart.length === 0) return warn(`Agrega productos para usar ${macro.name}.`)
    const extra = new Map<number, number>()
    for (const step of macro.steps) {
      if (step.kind === 'customer' && !(customers ?? []).some((item) => item.id === step.customerId)) return warn('El cliente de esta macro ya no existe.')
      if (step.kind !== 'product') continue
      const product = productMap.get(step.productId)
      if (!product) return warn('Un producto de esta macro ya no existe.')
      const inCart = cart.find((item) => item.productId === step.productId && (item.saleUnit ?? 'unit') === 'unit')?.qty ?? 0
      const next = (extra.get(step.productId) ?? inCart) + step.qty
      if (next + reserved(step.productId, 'unit', cart) > available(product)) return warn(`No hay suficiente stock de ${product.name}${where}.`)
      extra.set(step.productId, next)
    }
    if (macro.steps.some((step) => step.kind === 'wholesale') && !addsProduct && !cart.some((item) => !item.comboId && item.saleUnit !== 'pack' && (productMap.get(item.productId)?.wholesalePrice ?? 0) > 0)) {
      return warn('Ningún producto del carrito tiene precio de mayoreo.')
    }
    setError('')
    let exact = false
    for (const step of macro.steps) {
      switch (step.kind) {
        case 'product': addProduct(productMap.get(step.productId)!, 'unit', step.qty); break
        case 'customer': setCustomerId(String(step.customerId)); break
        case 'discount': setDiscountMode(step.mode); setDiscountValue(String(step.value)); break
        case 'delivery': setPartialDelivery(false); setDeliveryMode(step.mode); if (step.mode === 'delivery') freight.reset(); break
        case 'payment':
          setPaymentMethod(step.method)
          if (step.method === 'cash') { setAmountPaid(''); exact = true }
          break
        case 'wholesale':
          setCart((current) => current.map((item) => {
            const product = productMap.get(item.productId)
            if (!product || item.comboId || item.saleUnit === 'pack' || product.wholesalePrice <= 0) return item
            return { ...item, ...priceLine(product, item.qty, 'wholesale', true), priceManual: true }
          }))
          break
        case 'checkout':
        case 'hold':
          setMacroFinish({ kind: step.kind, exact })
          return
      }
    }
    inform(`${macro.name} aplicado.`)
  }

  const onCommand = useEffectEvent((id: CommandId) => runCommand(id))
  const finishMacro = useEffectEvent((finish: { kind: 'checkout' | 'hold'; exact: boolean }) => {
    if (finish.kind === 'checkout') quickCheckout(finish.exact)
    else void quickHold()
  })

  useEffect(() => {
    const listener = (event: Event) => onCommand((event as CustomEvent<CommandId>).detail)
    window.addEventListener(COMMAND_EVENT, listener)
    return () => window.removeEventListener(COMMAND_EVENT, listener)
  }, [])

  const settingsReady = Boolean(settings)
  useEffect(() => {
    if (!settingsReady) return
    const timer = window.setTimeout(() => {
      const queued = takeQueuedCommand()
      if (queued) onCommand(queued)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [settingsReady])

  useEffect(() => {
    if (!macroFinish) return
    const timer = window.setTimeout(() => {
      setMacroFinish(null)
      finishMacro(macroFinish)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [macroFinish])

  async function saveWidth(width: TicketWidth) {
    await saveTicketWidth(width)
  }

  const cartHeader = (
    <div className="shrink-0">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-lg font-semibold">Carrito</h3>
        <span className="text-xs text-slate-400">{cart.length} líneas</span>
      </div>
      {quoteId ? (
        <div className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-cyan-400/10 px-3 py-2 text-xs text-cyan-200">
          <span>Convirtiendo cotización {quoteCode({ id: quoteId })} en venta</span>
          <button type="button" onClick={resetSale} className="underline">Cancelar</button>
        </div>
      ) : null}

    </div>
  )

  const cartLines = (
    <>
      {cart.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-sm text-slate-400">
          Escanea un código o toca un producto para empezar el ticket.
        </div>
      ) : (
        <ul className="space-y-2 pr-1">
          {cart.map((item) => (
            <li key={lineKey(item)} onClick={compact ? () => { if (lineKey(item) !== activeLine) setKeypadValue(''); setActiveLine(lineKey(item)); setKeypadMode('qty') } : undefined} className={`rounded-2xl bg-white/5 p-3 ${split ? 'lg:flex lg:items-center lg:gap-3 xl:block 2xl:flex' : ''} ${compact ? `cursor-pointer ${keypadLine && lineKey(keypadLine) === lineKey(item) ? 'ring-2 ring-cyan-400/70' : ''}` : ''}`}>
              <div className="flex min-w-0 flex-1 items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{item.name}</p>
                  <p className="text-xs text-slate-400">
                    {formatMoney(item.unitPrice, locale, currency)} · {item.promoId ? 'Promoción' : PRICE_LABELS[item.priceMode]} · {item.unitLabel ?? 'Unidad'} · {item.barcode}
                  </p>
                  {item.components ? <p className="mt-1 text-xs text-slate-400">{item.components.map((part) => `${part.qty} × ${part.name}`).join(' + ')}</p> : null}
                  {item.saleUnit === 'pack' || item.comboId || !session.can('posWholesale') ? null : (
                  <button
                    type="button"
                    onClick={() => togglePrice(item.productId, item.saleUnit ?? 'unit')}
                    className="mt-2 rounded-full bg-white/10 px-3 py-1 text-xs"
                  >
                    Usar precio {item.priceMode === 'wholesale' ? 'público' : 'mayor'}
                  </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => updateQty(item.productId, item.saleUnit ?? 'unit', 0)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-white/10"
                  aria-label={`Quitar ${item.name}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className={`mt-3 flex items-center justify-between gap-3 ${split ? 'lg:mt-0 xl:mt-3 2xl:mt-0' : ''}`}>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateQty(item.productId, item.saleUnit ?? 'unit', item.qty - 1)}
                    aria-label={`Restar ${item.name}`}
                    className={`grid place-items-center rounded-xl bg-white/10 ${touch ? 'h-14 w-14' : compact ? 'h-12 w-12' : 'h-10 w-10'}`}
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    value={String(item.qty)}
                    onFocus={() => setActiveLine(lineKey(item))}
                    onChange={(event) => {
                      const next = Number.parseFloat(event.target.value)
                      if (!Number.isFinite(next)) return
                      updateQty(item.productId, item.saleUnit ?? 'unit', next)
                    }}
                    inputMode="decimal"
                    aria-label={`Cantidad de ${item.name}`}
                    className={`h-10 text-center text-sm font-semibold outline-none ${
                      item.priceMode === 'wholesale'
                        ? 'w-20 rounded-xl bg-black/30 ring-1 ring-cyan-400/40'
                        : 'w-12 bg-transparent'
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() => updateQty(item.productId, item.saleUnit ?? 'unit', item.qty + 1)}
                    aria-label={`Sumar ${item.name}`}
                    className={`grid place-items-center rounded-xl bg-white/10 ${touch ? 'h-14 w-14' : compact ? 'h-12 w-12' : 'h-10 w-10'}`}
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <p className={`text-right text-sm font-semibold ${split ? 'min-w-24' : ''}`}>
                  {formatMoney(item.unitPrice * item.qty, locale, currency)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )

  const canTogglePrice = (item: SaleLine) => !(item.saleUnit === 'pack' || item.comboId || !session.can('posWholesale'))
  const tableLines = cart.length === 0 ? (
    <div className="rounded-2xl border border-dashed border-white/10 px-4 py-10 text-center text-sm text-slate-400">
      {keyboard ? 'Escanea o escribe un producto arriba y presiona Enter.' : 'Escanea un código o toca un producto para empezar el ticket.'}
    </div>
  ) : (
    <div className="overflow-x-auto">
      <table className="w-full text-sm" aria-label="Líneas del carrito">
        <thead className="panel-solid sticky top-0 z-[1] text-[11px] uppercase tracking-wide text-slate-400">
          <tr>
            <th className="w-full px-2 py-2 text-left">Producto</th>
            <th className="whitespace-nowrap px-2 py-2 text-center">Cantidad</th>
            <th className="hidden whitespace-nowrap px-2 py-2 text-right sm:table-cell">Precio</th>
            <th className="whitespace-nowrap px-2 py-2 text-right">Importe</th>
            <th className="w-8" />
          </tr>
        </thead>
        <tbody>
          {cart.map((item) => {
            const unit = item.saleUnit ?? 'unit'
            const key = lineKey(item)
            const current = keypadLine ? lineKey(keypadLine) === key : false
            return (
              <tr key={key} onClick={() => setActiveLine(key)} className={`border-t border-white/5 ${current ? 'bg-cyan-400/10' : ''}`}>
                <td className="max-w-0 px-2 py-1.5">
                  <p className="truncate font-medium" title={item.name}>{item.name}</p>
                  <p className="truncate text-[11px] text-slate-400">{item.unitLabel ?? 'Unidad'} · {item.barcode}</p>
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center justify-center gap-1">
                    <button type="button" aria-label={`Restar ${item.name}`} onClick={() => updateQty(item.productId, unit, item.qty - 1)} className="grid h-7 w-7 place-items-center rounded-lg bg-white/10"><Minus className="h-3.5 w-3.5" /></button>
                    <input
                      value={String(item.qty)}
                      onFocus={(event) => { setActiveLine(key); event.target.select() }}
                      onChange={(event) => {
                        const next = Number.parseFloat(event.target.value)
                        if (Number.isFinite(next)) updateQty(item.productId, unit, next)
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') { event.preventDefault(); focusSearch() }
                        if (event.key === 'ArrowUp') { event.preventDefault(); updateQty(item.productId, unit, item.qty + 1) }
                        if (event.key === 'ArrowDown' && item.qty > 1) { event.preventDefault(); updateQty(item.productId, unit, item.qty - 1) }
                      }}
                      inputMode="decimal"
                      aria-label={`Cantidad de ${item.name}`}
                      className="h-8 w-11 rounded-lg bg-black/30 sm:w-14 text-center font-semibold outline-none ring-1 ring-white/10 focus:ring-cyan-400/60"
                    />
                    <button type="button" aria-label={`Sumar ${item.name}`} onClick={() => updateQty(item.productId, unit, item.qty + 1)} className="grid h-7 w-7 place-items-center rounded-lg bg-white/10"><Plus className="h-3.5 w-3.5" /></button>
                    {counter ? [5, 10].map((step) => (
                      <button key={step} type="button" aria-label={`Sumar ${step} a ${item.name}`} onClick={() => updateQty(item.productId, unit, item.qty + step)} className="hidden h-7 rounded-lg bg-white/5 px-1.5 text-[11px] hover:bg-white/10 xl:block">+{step}</button>
                    )) : null}
                  </div>
                </td>
                <td className="hidden whitespace-nowrap px-2 py-1.5 text-right tabular-nums sm:table-cell">
                  <p>{money(item.unitPrice)}</p>
                  {canTogglePrice(item) ? (
                    <button type="button" onClick={() => togglePrice(item.productId, unit)} title={`Usar precio ${item.priceMode === 'wholesale' ? 'público' : 'mayor'}`} className={`text-[11px] underline decoration-dotted ${item.priceMode === 'wholesale' ? 'text-cyan-300' : 'text-slate-400'}`}>{item.promoId ? 'Promoción' : PRICE_LABELS[item.priceMode]}</button>
                  ) : <p className="text-[11px] text-slate-400">{item.promoId ? 'Promoción' : PRICE_LABELS[item.priceMode]}</p>}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5 text-right font-semibold tabular-nums">{money(item.unitPrice * item.qty)}<p className="text-[11px] font-normal text-slate-400 sm:hidden">{money(item.unitPrice)} c/u</p></td>
                <td className="px-1">
                  <button type="button" onClick={() => updateQty(item.productId, unit, 0)} className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10" aria-label={`Quitar ${item.name}`}><Trash2 className="h-4 w-4" /></button>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  const paymentMethods = (
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(PAYMENT_LABELS) as PaymentMethod[]).filter((method) => (method !== 'credit' || (session.can('posCredit') && rules.enabled)) && (method !== 'cod' || codOn)).map((method) => (
            <button
              key={method}
              type="button"
              aria-pressed={paymentMethod === method}
              onClick={() => { setPaymentMethod(method); setError(''); if (compact) { setKeypadMode(method === 'cash' ? 'cash' : 'qty'); setKeypadValue('') } }}
              className={`rounded-2xl px-3 py-3 text-sm ${method === 'cod' ? 'col-span-2' : ''} ${
                paymentMethod === method
                  ? 'bg-orange-500 text-white neon-ember'
                  : 'bg-white/5 text-slate-200'
              }`}
            >
              {PAYMENT_LABELS[method]}
            </button>
          ))}
        </div>
  )

  const paymentFields = (
    <>
        <div className="grid gap-2">
          <select
            aria-label="Cliente"
            value={customerId}
            onChange={(event) => { setCustomerId(event.target.value); setCreditOverridePin(''); setUnlockOpen(false) }}
            className="w-full rounded-2xl bg-white/5 px-3 py-3 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
          >
            <option value="">Cliente mostrador</option>
            {(customers ?? []).map((customer) => (
              <option key={customer.id} value={customer.id}>
                {customer.name}{loyaltyOn ? ` · ${pointsStillValid(customer.points, customer.pointsExpireAt)} pts` : ''}
              </option>
            ))}
          </select>
          {selectedCustomer && (selectedCustomer.phone || selectedCustomer.address) ? (
            <p className="text-xs text-slate-400">{[selectedCustomer.phone, selectedCustomer.address].filter(Boolean).join(' · ')}</p>
          ) : null}
          {paymentHabit === 'ontime' ? <p className="inline-flex rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">✓ Paga a tiempo</p> : null}
          {paymentHabit === 'late' ? <p className="inline-flex rounded-full bg-amber-500/20 px-2.5 py-1 text-[11px] font-semibold text-amber-200">⚠️ Paga con demora</p> : null}
          {customerMoraDays > 0 ? (
            <div role="alert" className="rounded-2xl bg-red-500/15 px-3 py-2 text-xs text-red-100 ring-1 ring-red-400/40">
              <p className="font-semibold">Cliente en mora: cuota vencida hace {customerMoraDays} {customerMoraDays === 1 ? 'día' : 'días'}.</p>
              {creditOverridePin ? <p className="mt-1 text-emerald-200">Crédito desbloqueado con autorización.</p> : (
                <button type="button" onClick={() => setUnlockOpen(true)} className="mt-2 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium">Desbloquear con autorización</button>
              )}
            </div>
          ) : null}
          {storeCredit > 0 ? (
            <label className="flex items-center justify-between gap-3 rounded-2xl bg-cyan-400/10 p-3 text-sm">
              <span>
                <span className="block font-medium">Usar saldo a favor</span>
                <span className="block text-xs text-slate-400">Disponible {money(storeCredit)}</span>
              </span>
              <input type="checkbox" aria-label="Usar saldo a favor" checked={useStoreCredit} onChange={(event) => setCreditFor(event.target.checked ? customerId : '')} className="h-5 w-5 accent-cyan-400" />
            </label>
          ) : null}
          {settings?.modules?.loyalty !== false && selectedCustomer && customerPoints > 0 ? (
            <div className="rounded-2xl bg-cyan-400/10 p-3">
              <p className="text-sm font-medium">Canjear puntos</p>
              <p className="mt-1 text-xs text-slate-400">
                {selectedCustomer.name} tiene {customerPoints} puntos. Cada punto vale {formatMoney(settings?.loyaltyPointValue ?? 0, locale, currency)}.
              </p>
              <div className="mt-2 flex gap-2">
                <input
                  value={pointsToRedeem}
                  onChange={(event) => setPointsToRedeem(event.target.value)}
                  inputMode="numeric"
                  placeholder="Puntos a usar"
                  className="w-full rounded-2xl bg-white/5 px-3 py-3 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
                />
                <button
                  type="button"
                  onClick={() => setPointsToRedeem(String(customerPoints))}
                  className="shrink-0 rounded-2xl bg-white/10 px-3 text-xs"
                >
                  Usar todos
                </button>
              </div>
              {pointsDiscount > 0 ? (
                <p className="mt-2 text-xs text-cyan-200">Se descuentan {formatMoney(pointsDiscount, locale, currency)} del total.</p>
              ) : null}
            </div>
          ) : settings?.modules?.loyalty !== false && selectedCustomer ? (
            <p className="text-xs text-slate-500">{selectedCustomer.name} todavía no tiene puntos para canjear.</p>
          ) : null}
        </div>

        {couponsOn || couponCode ? (
          <div className="space-y-1.5">
            {couponCode ? (
              <div className={`flex items-center justify-between gap-2 rounded-2xl px-3 py-2 text-sm ${activeCoupon ? 'bg-cyan-400/10' : 'bg-orange-500/10'}`}>
                <span className="min-w-0">
                  <span className="block font-mono font-semibold">{couponCode}</span>
                  <span className={`block text-xs ${activeCoupon ? 'text-slate-400' : 'text-orange-300'}`}>{activeCoupon && settings ? couponLabel(activeCoupon, settings) : couponProblem}</span>
                </span>
                <button type="button" onClick={clearCoupon} className="shrink-0 rounded-xl bg-white/10 px-2.5 py-1.5 text-xs">Quitar cupón</button>
              </div>
            ) : (
              <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); applyCoupon(couponInput) }}>
                <input aria-label="Código de cupón" value={couponInput} onChange={(event) => { setCouponInput(event.target.value.toUpperCase()); setCouponNotice('') }} placeholder="Código de cupón" autoComplete="off" className="w-full min-w-0 rounded-2xl bg-white/5 px-3 py-2 font-mono text-sm uppercase outline-none ring-1 ring-white/10 placeholder:font-sans placeholder:normal-case focus:ring-cyan-400/50" />
                <button type="submit" disabled={!couponInput.trim()} className="shrink-0 rounded-2xl bg-white/10 px-3 text-xs font-medium disabled:opacity-40">Aplicar cupón</button>
              </form>
            )}
            {couponNotice ? <p role="alert" className="text-xs text-orange-300">{couponNotice}</p> : null}
          </div>
        ) : null}

        {canDiscount && !activeCoupon ? <div className="flex gap-2">
          <div className="flex rounded-2xl bg-white/5 p-1 text-xs">
            <button
              type="button"
              onClick={() => setDiscountMode('amount')}
              className={`rounded-xl px-3 py-2 ${discountMode === 'amount' ? 'bg-cyan-400 text-slate-950' : ''}`}
            >
              $
            </button>
            <button
              type="button"
              onClick={() => setDiscountMode('percent')}
              className={`rounded-xl px-3 py-2 ${discountMode === 'percent' ? 'bg-cyan-400 text-slate-950' : ''}`}
            >
              %
            </button>
          </div>
          <input
            value={discountValue}
            onChange={(event) => setDiscountValue(event.target.value)}
            inputMode="decimal"
            placeholder={discountMode === 'percent' ? 'Descuento %' : 'Descuento $'}
            className="w-full rounded-2xl bg-white/5 px-3 py-2 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
          />
        </div> : null}

        {touch ? null : <div className={compact ? 'xl:hidden' : ''}>{paymentMethods}</div>}

        {paymentMethod === 'cash' ? (
          <div className={`space-y-2 ${compact ? 'xl:hidden' : ''}`}>
            <input
              value={amountPaid}
              onChange={(event) => setAmountPaid(event.target.value)}
              onFocus={compact ? () => { if (keypadMode !== 'cash') { setKeypadMode('cash'); setKeypadValue(amountPaid) } } : undefined}
              inputMode="decimal"
              placeholder="Efectivo recibido"
              className="w-full rounded-2xl bg-white/5 px-3 py-3 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
            />
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setAmountPaid(String(total))}
                className="rounded-full bg-cyan-400/15 px-3 py-1.5 text-xs font-semibold text-cyan-100 ring-1 ring-cyan-400/30"
              >
                Efectivo exacto
              </button>
              {CASH_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAmountPaid(String(preset))}
                  className="rounded-full bg-white/10 px-3 py-1.5 text-xs"
                >
                  {formatMoney(preset, locale, currency)}
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {((paymentMethod === 'credit' && !rules.requireRegistered) || paymentMethod === 'cod' || (partialOn && partialDelivery) || customerName) && !selectedCustomer ? (
          <div className="grid gap-2">
            <input
              value={customerName}
              onChange={(event) => setCustomerName(event.target.value)}
              placeholder="Nombre del cliente"
              className="w-full rounded-2xl bg-white/5 px-3 py-3 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
            />
            <input
              value={customerPhone}
              onChange={(event) => setCustomerPhone(event.target.value)}
              placeholder="Teléfono (opcional)"
              className="w-full rounded-2xl bg-white/5 px-3 py-3 text-sm outline-none ring-1 ring-white/10 focus:ring-cyan-400/50"
            />
          </div>
        ) : null}

        {paymentMethod === 'cod' ? <p className="rounded-2xl status-low px-3 py-2 text-xs">El pedido quedará pendiente de cobro al entregar. Registra el cobro desde el Historial de ventas cuando se entregue.</p> : null}
        {paymentMethod === 'credit' ? (
          <div className="space-y-2">
            {creditName ? (
              <div className={`rounded-2xl p-3 text-xs ring-1 ${limitError ? 'bg-orange-500/10 ring-orange-400/40' : 'bg-cyan-400/10 ring-cyan-400/30'}`} role="group" aria-label="Límite de crédito">
                <p className="text-slate-300">Límite disponible de {creditName}</p>
                {creditLimit != null && creditAvailable != null ? (
                  <>
                    <p className={`text-2xl font-semibold tabular-nums ${limitError ? 'text-orange-300' : 'text-cyan-300'}`}>{money(creditAvailable)}</p>
                    <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
                      <div className={`h-full rounded-full ${limitError ? 'bg-orange-400' : 'bg-cyan-400'}`} style={{ width: `${creditLimit > 0 ? Math.min(100, (Math.max(0, creditBalance) / creditLimit) * 100) : 100}%` }} />
                    </div>
                    <p className="mt-1.5 flex flex-wrap justify-between gap-2 text-slate-400 tabular-nums"><span>Deuda {money(creditBalance)}</span><span>Límite {money(creditLimit)}</span></p>
                    {creditPreview && !limitError && !downError ? <p className="mt-1 text-slate-300">Después de esta venta le quedarán {money(roundMoney(Math.max(0, creditAvailable - creditPreview.total)))}.</p> : null}
                  </>
                ) : (
                  <>
                    <p className="text-lg font-semibold text-cyan-300">Sin límite asignado</p>
                    <p className="mt-0.5 text-slate-400">Deuda actual {money(creditBalance)}</p>
                  </>
                )}
              </div>
            ) : <p className="rounded-2xl bg-white/5 p-3 text-xs text-slate-400">Elige un cliente para ver su límite de crédito disponible.</p>}
            <div className="grid grid-cols-2 gap-1" role="group" aria-label="Modalidad de crédito">
              <button type="button" aria-pressed={!withDown} onClick={() => setWithDown(false)} className={`rounded-xl px-2 py-2 text-xs ${!withDown ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>Crédito total</button>
              <button type="button" aria-pressed={withDown} onClick={() => setWithDown(true)} className={`rounded-xl px-2 py-2 text-xs ${withDown ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>Pago inicial + resto fiado</button>
            </div>
            {withDown ? (
              <div className="space-y-2 rounded-2xl border border-white/10 bg-white/5 p-3">
                <label className="block text-xs text-slate-400">Pago inicial
                  <input value={downInput} onChange={(event) => setDownInput(event.target.value)} className="field mt-1" inputMode="decimal" placeholder="0.00" />
                </label>
                <div className="grid grid-cols-3 gap-1" role="group" aria-label="Método del pago inicial">
                  {DOWN_PAYMENT_METHODS.map((method) => (
                    <button key={method} type="button" aria-pressed={downMethod === method} onClick={() => setDownMethod(method)} className={`rounded-xl px-1 py-2 text-xs ${downMethod === method ? 'bg-cyan-400 font-semibold text-slate-950' : 'bg-white/10'}`}>{PAYMENT_LABELS[method]}</button>
                  ))}
                </div>
                <dl className="space-y-1 text-xs tabular-nums">
                  <div className="flex justify-between"><dt className="text-slate-400">Cobra ahora</dt><dd className="font-semibold">{money(Math.max(0, downValue))}</dd></div>
                  <div className="flex justify-between"><dt className="text-slate-400">Resto fiado</dt><dd className="font-semibold text-orange-200">{money(downError ? 0 : financed)}</dd></div>
                </dl>
              </div>
            ) : null}
            {neededDown > 0 && neededDown < total ? (
              <button type="button" onClick={() => { setWithDown(true); setDownInput(String(neededDown)) }} className="w-full rounded-xl bg-white/10 px-3 py-2 text-xs">Usar pago inicial de {money(neededDown)} para respetar el límite</button>
            ) : null}
            <CreditTermsEditor key={creditKey} rules={rules} locked={!rules.allowPosOverride} frequencies={creditFrequencies(rules)} value={creditTerms} onChange={(terms) => setCreditDraft({ customer: creditKey, terms })} amount={financed} locale={locale} currency={currency} />
          </div>
        ) : null}

    </>
  )

  const cartTotals = (
    <div className="shrink-0">
      <div className="mt-2 shrink-0 space-y-2 border-t border-white/10 pt-3">
        <div className="space-y-1 text-sm">
          <div className="flex justify-between text-slate-400">
            <span>Subtotal</span>
            <span>{formatMoney(subtotal, locale, currency)}</span>
          </div>
          {canDiscount || activeCoupon ? <div className="flex justify-between text-slate-400">
            <span>{activeCoupon ? `Cupón ${activeCoupon.couponCode}` : 'Descuento'}</span>
            <span>-{formatMoney(discountAmount, locale, currency)}</span>
          </div> : null}
          {pointsDiscount > 0 ? (
            <div className="flex justify-between text-slate-400">
              <span>Puntos</span>
              <span>-{formatMoney(pointsDiscount, locale, currency)}</span>
            </div>
          ) : null}
          {taxed.taxAmount > 0 ? (
            <div className="flex justify-between text-slate-400">
              <span>Impuesto {taxRate}%</span>
              <span>{formatMoney(taxed.taxAmount, locale, currency)}</span>
            </div>
          ) : null}
          {taxSkipped ? <p className="text-xs text-slate-400">Sin impuesto: consumidor final sin RUC/NIT/RFC.</p> : null}
          {deliveryMode === 'delivery' ? (
            <div className="flex justify-between text-slate-400">
              <span>Flete</span>
              <span>{formatMoney(cart.length > 0 ? deliveryFee : 0, locale, currency)}</span>
            </div>
          ) : null}
          {storeCreditUsed > 0 ? (
            <div className="flex justify-between text-slate-400">
              <span>Saldo a favor</span>
              <span>-{money(storeCreditUsed)}</span>
            </div>
          ) : null}
          <div className={`flex justify-between font-semibold ${touch || keyboard ? 'text-2xl' : 'text-lg'}`}>
            <span>Total</span>
            <span>{formatMoney(total, locale, currency)}</span>
          </div>
          {dualCurrencyOn(settings) ? (
            <div className="flex justify-between text-sm text-cyan-200">
              <span>Total {settings?.secondaryCurrency}</span>
              <span>{formatMoney(toSecondary(total, settings?.exchangeRate ?? 0), currencyLocale(settings?.secondaryCurrency ?? 'USD'), settings?.secondaryCurrency ?? 'USD')}</span>
            </div>
          ) : null}
          {downActive && !downError && cart.length > 0 ? (
            <div className="flex justify-between gap-2 text-slate-300">
              <span>Pago inicial · {PAYMENT_LABELS[downMethod]}</span>
              <span>{money(downValue)}</span>
            </div>
          ) : null}
          {creditPreview ? (
            <div className="flex justify-between gap-2 text-cyan-300">
              <span>Crédito · {creditPreview.installments} × {formatMoney(creditPreview.schedule[0].amount, locale, currency)}</span>
              <span>{formatMoney(creditPreview.total, locale, currency)}</span>
            </div>
          ) : null}
          {paymentMethod === 'cash' ? (
            <div className="pos-change mt-1 flex items-center justify-between rounded-xl bg-cyan-400/20 px-3 py-2 text-xl font-extrabold text-cyan-50 ring-1 ring-cyan-300/50 sm:text-2xl">
              <span>Cambio</span>
              <span>{formatMoney(change, locale, currency)}</span>
            </div>
          ) : null}
          {loyaltyOn && selectedCustomer && cart.length > 0 && nextPoints > 0 ? (
            <p className="border-t border-dashed border-white/10 pt-1 text-xs text-slate-400">
              Puntos: saldo {nextPoints}{earnedPreview > 0 ? ` · ganará ${earnedPreview}` : ''}{validityPreview ? ` · ${validityPreview}` : ''}
            </p>
          ) : null}
        </div>

        {creditBlock && creditBlock === downError ? (
          <p role="status" className="rounded-xl status-low px-3 py-2 text-xs">{downError}</p>
        ) : creditBlock ? (
          <div role="alert" className="rounded-xl status-out px-3 py-2 text-xs">
            <p className="font-semibold">Venta a crédito bloqueada</p>
            <p className="mt-0.5">{creditBlock}</p>
            {customerMoraDays > 0 && !creditOverridePin ? <button type="button" onClick={() => setUnlockOpen(true)} className="mt-2 rounded-xl bg-white/10 px-3 py-2 text-xs font-medium">Desbloquear con autorización</button> : null}
            {session.admin ? <Link to="/creditos" className="mt-1 inline-block underline">Revisar límites de crédito</Link> : <p className="mt-1 opacity-80">Solo el administrador puede modificar el límite de crédito.</p>}
          </div>
        ) : null}
        {error && error !== creditBlock ? <p role="alert" className="text-sm text-orange-300">{error}</p> : null}

        {!shift ? (
          <div className="space-y-2">
            <p className="text-sm text-orange-300">
              Tu caja está cerrada. Ábrela para cobrar.
            </p>
            {session.can('cashCreate') ? (
              <button type="button" disabled={openingCash} onClick={() => void quickOpenCash()} className="w-full rounded-2xl bg-white/10 px-3 py-2 text-sm font-medium disabled:opacity-50">
                {openingCash ? 'Abriendo caja…' : 'Abrir caja rápida'}
              </button>
            ) : (
              <Link to="/turnos" className="inline-block text-sm underline">Ir a Caja</Link>
            )}
          </div>
        ) : null}
      </div>
        <button
          type="button"
          disabled={busy || cart.length === 0 || !shift || Boolean(creditBlock)}
          onClick={() => void handleCheckout()}
          className={`neon-ember mt-2 w-full shrink-0 rounded-2xl bg-orange-500 px-4 font-semibold text-white disabled:opacity-50 ${touch ? 'py-5 text-lg' : compact || keyboard ? 'py-4 text-base' : 'py-3 text-sm'}`}
        >
          {busy ? 'Registrando…' : creditBlock ? (creditBlock === downError ? 'Indica el pago inicial' : 'Crédito bloqueado') : 'Cobrar e imprimir'}
          {!busy && !creditBlock && keyFor('checkout') ? <span className="ml-1.5 hidden text-xs font-normal opacity-80 lg:inline">{keyFor('checkout')}</span> : null}
        </button>
    </div>
  )

  const keypad = (
    <PosKeypad
      mode={padMode}
      onMode={(mode) => { setKeypadMode(mode); setKeypadValue(mode === 'cash' ? amountPaid : '') }}
      value={keypadValue}
      onValue={changeKeypad}
      onApply={applyKeypad}
      cashEnabled={paymentMethod === 'cash'}
      hint={padMode === 'cash' ? `Efectivo recibido · Total ${money(total)}` : padMode === 'code' ? 'Escribe el código de barras' : keypadLine ? `${keypadLine.name} · actual ${keypadLine.qty}` : 'Agrega un producto'}
    />
  )

  const cartPanel = counter ? (
    <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="flex min-h-0 flex-col">
        {cartHeader}
        <div className="min-h-0 flex-1 overflow-auto">
          {tableLines}
          <div className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 xl:hidden">{paymentFields}</div>
        </div>
        <div className="xl:hidden">{cartTotals}</div>
      </div>
      <div className="hidden min-h-0 flex-col border-l border-white/10 pl-3 xl:flex">
        <h3 className="mb-3 text-lg font-semibold">Cobro</h3>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-0.5">{paymentFields}</div>
        {cartTotals}
      </div>
    </div>
  ) : split ? (
    <div className="grid h-full min-h-0 grid-cols-1 grid-rows-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <div className="flex min-h-0 flex-col">
        {cartHeader}
        <div className="min-h-0 flex-1 overflow-auto">
          {cartLines}
          <div className="mt-4 grid gap-3 border-t border-white/10 pt-4 sm:grid-cols-2 xl:hidden">{paymentFields}</div>
        </div>
        <div className="xl:hidden">{cartTotals}</div>
      </div>
      <div className="hidden min-h-0 flex-col border-l border-white/10 pl-3 xl:flex">
        <h3 className="mb-3 text-lg font-semibold">Cobro</h3>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto p-0.5">{paymentFields}</div>
        {cartTotals}
      </div>
    </div>
  ) : (
    <div className={`flex h-full min-h-0 flex-col ${compact ? 'pos-compact' : touch ? 'pos-touch' : ''}`}>
      {cartHeader}
      <div className="min-h-0 flex-1 overflow-auto p-0.5">
        {cartLines}
        {compact ? <div className="mt-4 xl:hidden">{keypad}</div> : null}
        <div className="mt-4 space-y-3 border-t border-white/10 pt-4">{paymentFields}</div>
      </div>
      {touch ? <div className="mt-2 shrink-0 border-t border-white/10 pt-2">{paymentMethods}</div> : null}
      {cartTotals}
    </div>
  )

  const stylePicker = (
            <label className="flex items-center gap-1.5 rounded-lg px-2 ring-1 ring-white/10">
              <LayoutPanelLeft className="h-3.5 w-3.5 text-cyan-300" />
              <select aria-label="Estilo del punto de venta" value={posStyle} onChange={(event) => void savePosStyle(event.target.value as PosStyle)} className="w-auto bg-transparent py-1 text-xs outline-none">
                {POS_STYLES.map((style) => <option key={style.id} value={style.id}>{style.label}</option>)}
              </select>
            </label>
  )

  function handleKeyboardSearch(event: KeyboardEvent<HTMLInputElement>) {
    if (searchTerm.trim()) {
      const last = Math.min(filtered.length, 30) - 1
      if (event.key === 'ArrowDown') { event.preventDefault(); setPick((value) => Math.min(last, value + 1)) }
      if (event.key === 'ArrowUp') { event.preventDefault(); setPick((value) => Math.max(0, value - 1)) }
      if (event.key === 'Escape') { event.preventDefault(); setQuery(''); setPick(0) }
      return
    }
    if (query || !keypadLine) return
    if (event.key === '+' || event.key === '-') {
      event.preventDefault()
      const next = keypadLine.qty + (event.key === '+' ? 1 : -1)
      if (next > 0) updateQty(keypadLine.productId, keypadLine.saleUnit ?? 'unit', next)
    }
  }

  const toolButton = 'inline-flex h-9 items-center justify-center gap-1.5 rounded-xl bg-white/10 px-2.5 text-xs font-medium hover:bg-white/15 sm:h-10 sm:gap-2 sm:px-3 sm:text-sm'

  return (
    <div className="pos-shell flex w-full flex-col gap-2 lg:min-h-0 lg:flex-1">
      <div className="glass flex flex-wrap items-center gap-1.5 rounded-2xl p-2" role="toolbar" aria-label="Herramientas del punto de venta">
        {heldOn ? <button type="button" onClick={openHeld} title={`Poner carrito en espera${hint('hold')}`} className={toolButton}>
          <PauseCircle className="h-4 w-4 text-cyan-300" />
          Carritos en espera
          {(heldCarts ?? []).length > 0 ? <span className="rounded-full bg-cyan-400 px-2 text-xs font-semibold text-slate-950">{heldCarts?.length}</span> : null}
        </button> : null}
        {calculatorOn ? <button type="button" onClick={() => setCalculatorOpen((open) => !open)} title={`Calculadora rápida${hint('calculator')}`} className={toolButton} aria-pressed={calculatorOpen}>
          <Calculator className="h-4 w-4 text-cyan-300" />
          Calculadora rápida
        </button> : null}
        {canPayCredit ? <button type="button" onClick={() => setCreditPayOpen(true)} title="Abonar crédito" className={toolButton}>
          💳 Abonar Crédito
        </button> : null}
        <button type="button" onClick={() => setCustomerOpen(true)} title={`Nuevo cliente${hint('newCustomer')}`} className={toolButton}>
          + Nuevo Cliente
        </button>
        {deliveryOn || partialOn ? <div className="flex w-full flex-wrap rounded-xl bg-white/5 p-1 text-xs sm:w-auto sm:text-sm" role="group" aria-label="Entrega">
          <button type="button" onClick={() => { setDeliveryMode('pickup'); setPartialDelivery(false) }} aria-pressed={deliveryMode === 'pickup' && !partialDelivery} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center sm:flex-none sm:whitespace-nowrap sm:px-3 ${deliveryMode === 'pickup' && !partialDelivery ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>
            <Store className="h-4 w-4 shrink-0" />
            Recogido en tienda
          </button>
          {deliveryOn ? (
            <button type="button" onClick={() => { setDeliveryMode('delivery'); setPartialDelivery(false); freight.reset() }} aria-pressed={deliveryMode === 'delivery'} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center sm:flex-none sm:whitespace-nowrap sm:px-3 ${deliveryMode === 'delivery' ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>
              <Truck className="h-4 w-4 shrink-0" />
              Envío a domicilio
            </button>
          ) : null}
          {partialOn ? (
            <button type="button" onClick={() => { setDeliveryMode('pickup'); setPartialDelivery(true) }} aria-pressed={partialDelivery} className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-center sm:flex-none sm:whitespace-nowrap sm:px-3 ${partialDelivery ? 'bg-cyan-400 font-semibold text-slate-950' : ''}`}>
              <PackageCheck className="h-4 w-4 shrink-0" />
              Entrega por partes
            </button>
          ) : null}
        </div> : null}
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          {multiWarehouse ? <select aria-label="Almacén" value={warehouseName} onChange={(event) => { setWarehouseName(event.target.value); if (!quoteId) setCart([]) }} className="rounded-xl px-3 py-2 text-sm outline-none ring-1 ring-white/10">
            {(warehouses ?? []).filter((item) => item.active).map((item) => (
              <option key={item.id} value={item.name}>{item.name}</option>
            ))}
          </select> : null}
          <button
            type="button"
            aria-label={deviceMuted ? 'Activar sonidos en este dispositivo' : 'Silenciar sonidos en este dispositivo'}
            title={deviceMuted ? 'Activar sonidos en este dispositivo' : 'Silenciar este dispositivo'}
            onClick={() => {
              const next = !deviceMuted
              setDeviceSoundsMuted(next)
              setDeviceMuted(next)
            }}
            className={toolButton}
          >
            {deviceMuted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
            {deviceMuted ? 'Silencio' : 'Sonidos'}
          </button>
          <CashDrawerButton className={toolButton} slot="pos-drawer-slot" />
          {session.can('sales') ? (
            <button type="button" onClick={() => setPreviousOpen(true)} className={toolButton}>
              <History className="h-4 w-4" />
              Ventas anteriores
            </button>
          ) : null}
        </div>
      </div>

      {macrosOn ? (
        <div className="flex shrink-0 items-center gap-2 overflow-x-auto px-0.5 py-0.5" role="group" aria-label="Macros rápidas">
          <Zap className="h-4 w-4 shrink-0 text-cyan-300" aria-hidden />
          {macros.map((macro) => (
            <button key={macro.id} type="button" disabled={busy} onClick={() => runMacro(macro)} title={macro.steps.map((step) => describeStep(step, macroNames)).join(' → ')} className="shrink-0 rounded-full bg-cyan-400/10 px-3 py-1.5 text-xs font-medium text-cyan-200 ring-1 ring-cyan-400/30 hover:bg-cyan-400/20 disabled:opacity-50">
              {macro.name}
            </button>
          ))}
          {commandNotice ? (
            <p role={commandNotice.ok ? 'status' : 'alert'} className={`hidden shrink-0 text-xs lg:block ${commandNotice.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{commandNotice.text}</p>
          ) : (
            <p className="ml-auto hidden shrink-0 gap-2 text-[11px] text-slate-400 2xl:flex" aria-label="Atajos de teclado activos">
              {COMMANDS.filter((command) => keyFor(command.id) && (command.id !== 'discount' || canDiscount) && (command.id !== 'calculator' || calculatorOn) && (command.id !== 'hold' || heldOn) && (command.id !== 'delivery' || deliveryOn)).map((command) => (
                <span key={command.id}><kbd className="rounded bg-white/10 px-1 font-mono text-slate-200">{keyFor(command.id)}</kbd> {command.label}</span>
              ))}
            </p>
          )}
        </div>
      ) : null}
      {macrosOn && commandNotice ? <p role={commandNotice.ok ? 'status' : 'alert'} className={`px-1 text-xs lg:hidden ${commandNotice.ok ? 'text-cyan-200' : 'text-orange-300'}`}>{commandNotice.text}</p> : null}

      {partialOn && partialDelivery ? (
        <p className="glass rounded-2xl px-3 py-2 text-xs text-slate-300">Entrega por partes: el cliente paga todo ahora y retira el material poco a poco. Elige un cliente y registra cada retiro en Entregas por partes.</p>
      ) : null}

      {deliveryMode === 'delivery' ? (
        <div className="glass max-h-[45dvh] shrink-0 overflow-auto rounded-2xl p-2">
          <div className="grid gap-2 lg:grid-cols-[13rem_minmax(0,1fr)]">
            <label className="text-xs text-slate-400">
              Fecha y hora de entrega
              <input type="datetime-local" value={deliveryAt} onChange={(event) => setDeliveryAt(event.target.value)} className="mt-1 w-full rounded-xl bg-black/30 px-3 py-2 text-sm text-slate-100 outline-none ring-1 ring-white/10 focus:ring-cyan-400/60" />
            </label>
            <FreightCalculator freight={freight} wide />
          </div>
        </div>
      ) : null}

      {keyboard ? (
        <div data-pos-style={posStyle} className="flex min-h-0 flex-1 flex-col gap-2">
          <section className="glass relative z-10 shrink-0 rounded-2xl p-3">
            <form onSubmit={handleSearchSubmit} className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-7 w-7 -translate-y-1/2 text-cyan-300" />
              <input
                ref={searchRef}
                data-pos-search="true"
                value={query}
                onChange={(event) => { setQuery(event.target.value); setPick(0) }}
                onKeyDown={handleKeyboardSearch}
                placeholder={`Escanea o busca un producto${hint('search')}`}
                aria-label="Buscar producto"
                className="w-full rounded-2xl bg-black/30 py-4 pl-14 pr-14 text-xl font-medium outline-none ring-2 ring-cyan-400/40 focus:ring-cyan-400 sm:py-5 sm:text-2xl"
                autoComplete="off"
              />
              <button type="button" aria-label="Abrir cámara para escanear" title="Escanear con la cámara" onClick={() => { blurSearch(); setScannerOpen(true) }} className="absolute right-3 top-1/2 grid h-10 w-10 -translate-y-1/2 place-items-center rounded-xl bg-white/10 text-cyan-300">
                <Camera className="h-6 w-6" />
              </button>
            </form>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-slate-400">
                {searchQty !== 1 ? <span className="mr-2 rounded bg-cyan-400/15 px-1.5 py-0.5 font-semibold text-cyan-200">Cantidad {searchQty}</span> : null}
                Enter agrega · ↑↓ eligen · 10*código agrega 10 · + y − cambian la última cantidad
              </p>
              {stylePicker}
            </div>
            {searchTerm.trim() ? (
              <ul aria-label="Productos" className="panel-solid absolute inset-x-3 top-full z-20 mt-1 max-h-[45dvh] overflow-auto rounded-2xl p-1.5 shadow-2xl ring-1 ring-white/10">
                {filtered.slice(0, 30).map((product, index) => {
                  const promo = promos.get(product.id ?? 0)
                  const price = promo?.kind === 'product' && !quoteId ? Math.min(product.salePrice, promoPrice(promo, product.salePrice)) : product.salePrice
                  const stock = available(product)
                  return (
                    <li key={product.id} className={`flex items-center gap-2 rounded-xl ${index === Math.min(pick, filtered.length - 1) ? 'bg-cyan-400/15' : ''}`}>
                      <button type="button" onClick={() => addProduct(product, 'unit', searchQty)} className="flex min-w-0 flex-1 items-center gap-3 px-2 py-2 text-left">
                        <ProductThumb photo={product.photo} name={product.name} className="h-9 w-9 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium">{label(product)}</span>
                          <span className="block truncate text-xs text-slate-400">{product.barcode} · Stock {stock}</span>
                        </span>
                        {promo ? <PromoBadge label={promo.kind === 'product' && promo.discountType === 'percent' ? promoLabel(promo) : 'Promoción'} /> : null}
                        <span className="shrink-0 text-sm font-semibold text-cyan-200">{money(price)}</span>
                      </button>
                      {packAvailable(product) ? <button type="button" onClick={() => addProduct(product, 'pack')} className="mr-2 shrink-0 rounded-lg bg-white/10 px-2 py-1.5 text-xs">{product.packLabel || 'Caja'}</button> : null}
                    </li>
                  )
                })}
                {activeCombos.map((combo) => (
                  <li key={`combo-${combo.id}`}>
                    <button type="button" onClick={() => addCombo(combo)} className="flex w-full items-center gap-3 rounded-xl px-2 py-2 text-left hover:bg-white/5">
                      <Gift className="h-5 w-5 text-orange-300" />
                      <span className="flex-1 truncate text-sm">{combo.name}</span>
                      <span className="text-sm font-semibold text-orange-300">{money(comboPrice(combo))}</span>
                    </button>
                  </li>
                ))}
                {filtered.length === 0 && activeCombos.length === 0 ? <li className="px-3 py-4 text-center text-sm text-slate-400">No hay coincidencias para "{searchTerm.trim()}".</li> : null}
              </ul>
            ) : null}
          </section>
          <section className="glass flex min-h-40 flex-1 flex-col rounded-2xl p-3">
            {cartHeader}
            <div className="min-h-0 flex-1 overflow-auto">{tableLines}</div>
          </section>
          <section className="glass grid shrink-0 gap-3 rounded-2xl p-3 md:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]" aria-label="Resumen de la venta">
            <div className="grid content-start gap-2 sm:grid-cols-2 lg:max-h-[34dvh] lg:overflow-auto lg:p-0.5">{paymentFields}</div>
            <div className="-mt-2">{cartTotals}</div>
          </section>
        </div>
      ) : (
      <div data-pos-style={posStyle} className={`grid min-h-0 flex-1 grid-cols-1 gap-2 ${split ? 'lg:grid-cols-2' : counter ? 'lg:grid-cols-[minmax(16rem,0.8fr)_minmax(0,1.2fr)] xl:grid-cols-[minmax(17rem,0.6fr)_minmax(0,1.4fr)]' : touch ? 'md:grid-cols-[minmax(0,1fr)_minmax(20rem,26rem)]' : compact ? 'lg:grid-cols-[minmax(0,1fr)_minmax(22rem,28rem)] xl:grid-cols-[minmax(0,1fr)_minmax(22rem,30rem)_minmax(17rem,21rem)]' : 'lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)]'}`}>
        <section className="glass flex min-h-0 min-w-0 flex-col rounded-2xl p-3">
          <form onSubmit={handleSearchSubmit} className="relative shrink-0">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              ref={searchRef}
              data-pos-search="true"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={`Código de barras o nombre del producto${hint('search')}`}
              aria-label="Buscar producto"
              className={`w-full rounded-xl bg-black/30 pl-10 pr-12 outline-none ring-1 ring-white/10 focus:ring-cyan-400/60 ${touch ? 'py-4 text-lg' : compact ? 'py-4 text-base' : 'py-3 text-sm'}`}
              autoComplete="off"
            />
            <button type="button" aria-label="Abrir cámara para escanear" title="Escanear con la cámara" onClick={() => { blurSearch(); setScannerOpen(true) }} className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg bg-white/10 text-cyan-300">
              <Camera className="h-5 w-5" />
            </button>
          </form>
          {categoriesOn && !counter ? <CategoryBar products={products ?? []} value={activeCategory} onChange={setCategory} /> : null}
          {bestSellersOn && !counter && !query.trim() ? <BestSellers products={products ?? []} onPick={addProduct} money={(value) => formatMoney(value, locale, currency)} promoIds={promoIds} /> : null}
          <div className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-slate-400">
              {query.trim() ? `${filtered.length} ${filtered.length === 1 ? 'resultado' : 'resultados'} para "${query.trim()}"` : `${filtered.length} productos`}
              {activeCategory ? ` en ${activeCategory}` : ''}
            </p>
            {stylePicker}
          </div>

          {activeCombos.length > 0 ? (
            <div className="no-scrollbar mt-2 flex shrink-0 gap-2 overflow-x-auto p-1" aria-label="Combos y promociones vigentes">
              {activeCombos.map((combo) => (
                <button key={combo.id} type="button" onClick={() => addCombo(combo)} className="promo-card flex shrink-0 items-center gap-2 rounded-xl bg-orange-500/15 px-3 py-2 text-left text-xs ring-1 ring-orange-400/30">
                  <Gift className="h-4 w-4 text-orange-300" />
                  <span>
                    <span className="block font-semibold">{combo.name}</span>
                    <span className="text-slate-300">{combo.kind === 'product' ? 'Producto' : 'Combo'} · {formatMoney(comboPrice(combo), locale, currency)}</span>
                  </span>
                  <PromoBadge label={combo.discountType === 'percent' ? promoLabel(combo) : 'Promoción'} />
                </button>
              ))}
            </div>
          ) : null}

          {filtered.length === 0 ? (
            activeCombos.length > 0 ? null :
            <div className="mt-4 rounded-2xl border border-dashed border-white/10 px-4 py-12 text-center">
              <p className="font-medium">No hay coincidencias</p>
              <p className="mt-2 text-sm text-slate-400">Prueba otro nombre o revisa el código en inventario.</p>
              {activeCategory ? <button type="button" onClick={() => setCategory('')} className="mt-3 rounded-xl bg-white/10 px-3 py-2 text-sm">Ver todas las categorías</button> : null}
            </div>
          ) : (
            <ul aria-label="Productos" className={`mt-2 grid min-h-0 flex-1 auto-rows-max content-start items-stretch gap-1.5 p-0.5 pb-[calc(6.5rem+env(safe-area-inset-bottom))] lg:overflow-y-auto lg:pb-1 ${compact ? 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2' : counter ? 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 2xl:grid-cols-2' : touch ? 'grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-2 md:pb-1 lg:grid-cols-[repeat(auto-fill,minmax(11rem,1fr))]' : split ? 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))]'}`}>
              {filtered.map((product) => {
                const promo = promos.get(product.id ?? 0)
                const stock = available(product)
                const productPromo = promo?.kind === 'product' && !quoteId ? promo : undefined
                const shownPrice = productPromo ? Math.min(product.salePrice, promoPrice(productPromo, product.salePrice)) : product.salePrice
                const badge = productPromo?.discountType === 'percent' ? promoLabel(productPromo) : 'Promoción'
                const strike = shownPrice < product.salePrice ? <span className="ml-1 text-[11px] font-normal text-slate-400 line-through">{formatMoney(product.salePrice, locale, currency)}</span> : null
                const stockClass = stock <= 0 ? 'status-out' : stock <= product.minStock ? 'status-low' : 'bg-white/10 text-slate-300'
                return (
                <li key={product.id} className={`flex h-full min-w-0 flex-col justify-between rounded-xl bg-white/5 ring-1 transition ${touch ? 'rounded-2xl p-3' : 'p-2'} ${promo ? 'promo-card ring-amber-400/60' : 'ring-white/10 hover:ring-cyan-400/40'}`}>
                  {listCards ? (
                    <button type="button" onClick={() => addProduct(product)} className={`flex w-full flex-1 items-center text-left active:scale-[0.98] ${counter ? 'gap-2' : 'min-h-14 gap-3'}`}>
                      <ProductThumb photo={product.photo} name={product.name} className={counter ? 'h-9 w-9 shrink-0' : 'h-12 w-12 shrink-0'} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium">{label(product)}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-400">
                          <span className={`rounded-full px-2 py-0.5 text-[11px] ${stockClass}`}>{stock}</span>
                          {promo ? <PromoBadge label={badge} /> : <span className="truncate">{product.barcode}</span>}
                        </span>
                      </span>
                      <span className={`shrink-0 text-right font-semibold text-cyan-200 ${counter ? 'text-sm' : 'text-base'}`}>
                        {formatMoney(shownPrice, locale, currency)}{strike}
                        <span className="block text-[11px] font-normal text-slate-400">/ {baseUnit(product.unit)}</span>
                      </span>
                    </button>
                  ) : (
                  <button
                    type="button"
                    onClick={() => addProduct(product)}
                    className={`flex w-full flex-1 flex-col justify-between text-left ${touch ? 'gap-2 active:scale-[0.98]' : 'gap-1.5'}`}
                  >
                    <div className="flex w-full items-start gap-2">
                      <ProductThumb photo={product.photo} name={product.name} className={touch ? 'h-14 w-14 shrink-0' : 'h-9 w-9 shrink-0'} />
                      <div className="min-w-0 flex-1">
                        <p title={label(product)} className={`line-clamp-2 font-medium leading-tight ${touch ? 'text-base' : 'text-[13px]'}`}>{label(product)}</p>
                        {promo ? <div className="mt-0.5"><PromoBadge label={badge} /></div> : <p className="mt-0.5 truncate text-[11px] text-slate-400">{product.barcode}</p>}
                      </div>
                    </div>
                    <div className="flex w-full items-end justify-between gap-1.5">
                      <p className={`min-w-0 font-semibold leading-tight text-cyan-200 ${touch ? 'text-lg' : 'text-sm'}`}>
                        {formatMoney(shownPrice, locale, currency)}{strike} <span className="text-[11px] font-normal text-slate-400">/ {baseUnit(product.unit)}</span>
                      </p>
                      <span title="Stock disponible" className={`shrink-0 rounded-full px-1.5 py-0.5 text-[11px] ${stockClass}`}>{stock}</span>
                    </div>
                  </button>
                  )}
                  {promo && promo.kind !== 'product' ? (
                    <button type="button" onClick={() => addCombo(promo)} className={`mt-1.5 w-full truncate rounded-lg bg-amber-400/15 px-2 text-xs text-orange-300 ${touch ? 'py-3' : compact ? 'py-2' : 'py-1'}`}>
                      {promo.name} · {formatMoney(comboPrice(promo), locale, currency)}
                    </button>
                  ) : null}
                  {packAvailable(product) ? (
                    <button
                      type="button"
                      onClick={() => addProduct(product, 'pack')}
                      className={`mt-1.5 w-full truncate rounded-lg bg-white/10 px-2 text-xs ${touch ? 'py-3' : compact ? 'py-2' : 'py-1'}`}
                    >
                      Vender {product.packLabel || 'caja'} · {product.packSize} {baseUnit(product.unit)} · {formatMoney(product.packPrice ?? 0, locale, currency)}
                    </button>
                  ) : null}
                </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className={`glass hidden min-h-0 min-w-0 flex-col overflow-hidden rounded-2xl p-3 ${touch ? 'md:sticky md:top-2 md:flex md:h-[max(32rem,calc(100dvh-19rem))] lg:static lg:h-auto' : 'lg:flex'}`}>{cartPanel}</section>
        {compact ? <section className="glass hidden min-h-0 flex-col overflow-auto rounded-2xl p-3 xl:flex" aria-label="Panel de teclado">
            {keypad}
            <div className="mt-4 border-t border-white/10 pt-3">
              <p className="mb-2 text-xs text-slate-400">Forma de pago</p>
              {paymentMethods}
              {paymentMethod === 'cash' ? (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => { setAmountPaid(String(total)); setKeypadValue('') }} className="rounded-full bg-white/10 px-3 py-1.5 text-xs">Exacto</button>
                  {CASH_PRESETS.map((preset) => (
                    <button key={preset} type="button" onClick={() => { setAmountPaid(String(preset)); setKeypadValue('') }} className="rounded-full bg-white/10 px-3 py-1.5 text-xs">{money(preset)}</button>
                  ))}
                </div>
              ) : null}
            </div>
          </section> : null}
      </div>
      )}

      <button
        type="button"
        onClick={() => setCartOpen(true)}
        className={`neon-ember fixed right-4 z-20 items-center gap-2 rounded-full bg-orange-500 font-semibold text-white ${keyboard ? 'hidden' : touch ? 'flex px-6 py-4 text-base md:hidden' : 'flex px-4 py-3 text-sm lg:hidden'}`}
        style={{ bottom: 'calc(1rem + env(safe-area-inset-bottom))' }}
      >
        <ShoppingBag className="h-4 w-4" />
        {cart.length} · {formatMoney(total, locale, currency)}
      </button>

      {cartOpen && !keyboard ? (
        <div className={`fixed inset-0 z-40 bg-black/70 p-2 ${touch ? 'md:hidden' : 'lg:hidden'}`}>
          <div className="panel-solid ml-auto flex h-full max-w-md flex-col overflow-hidden rounded-3xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <button
              type="button"
              onClick={() => { setCartOpen(false); focusSearch() }}
              className="mb-3 self-end rounded-full bg-white/10 px-3 py-1 text-xs"
            >
              Cerrar
            </button>
            <div className="min-h-0 flex-1">{cartPanel}</div>
          </div>
        </div>
      ) : null}

      {creditPayOpen ? <CreditPayDialog onClose={() => setCreditPayOpen(false)} onDone={() => undefined} /> : null}
      {unlockOpen ? <CreditUnlockDialog customerName={creditName || 'Este cliente'} days={customerMoraDays} onClose={() => setUnlockOpen(false)} onAuthorized={(pin) => { setCreditOverridePin(pin); setUnlockOpen(false) }} /> : null}

      {heldOpen && heldOn ? (
        <PosDialog title="Carritos en espera" onClose={() => { setHeldOpen(false); focusSearch() }}>
          {cart.length > 0 ? (
            <form className="mb-4 grid gap-2 rounded-2xl bg-white/5 p-3" onSubmit={(event) => { event.preventDefault(); void pauseCart() }}>
              <p className="text-sm font-medium">Pausar la venta actual</p>
              <input autoFocus value={heldLabel} onChange={(event) => setHeldLabel(event.target.value)} className="field" placeholder="Nombre o nota, por ejemplo Don Luis" />
              <button type="submit" className="rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950">Pausar carrito</button>
            </form>
          ) : null}
          {heldError ? <p role="alert" className="mb-3 text-sm text-orange-300">{heldError}</p> : null}
          {(heldCarts ?? []).length === 0 ? (
            <p className="text-sm text-slate-400">No hay carritos en espera.{cart.length === 0 ? ' Agrega productos a la venta para poder pausarla.' : ''}</p>
          ) : (
            <ul className="space-y-2">
              {(heldCarts ?? []).map((held) => (
                <li key={held.id} className="flex items-center gap-2">
                  <button type="button" onClick={() => void resumeCart(held)} className="min-w-0 flex-1 rounded-2xl bg-white/5 px-3 py-3 text-left hover:bg-cyan-400/10">
                    <p className="truncate font-medium">{held.label}</p>
                    <p className="text-xs text-slate-400">
                      {held.items.length} {held.items.length === 1 ? 'producto' : 'productos'} · {formatMoney(held.items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0), locale, currency)} · {formatDateTime(held.createdAt, locale)}
                    </p>
                    <p className="mt-1 text-xs text-cyan-200">Recuperar carrito</p>
                  </button>
                  <button type="button" onClick={() => held.id && void removeHeldCart(held.id)} className="rounded-xl p-2 text-slate-400 hover:bg-white/10" aria-label={`Descartar ${held.label}`}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          {cart.length > 0 && (heldCarts ?? []).length > 0 ? <p className="mt-3 text-xs text-slate-500">Si recuperas un carrito, la venta actual queda en espera.</p> : null}
        </PosDialog>
      ) : null}

      {quoteDeliveryAsk ? (
        <PosDialog title="¿Cómo se entrega esta venta?" onClose={() => { setQuoteDeliveryAsk(false); focusSearch() }}>
          <p className="mb-3 text-sm text-slate-400">Elige la forma de entrega para convertir la cotización en venta.</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" onClick={() => { setDeliveryMode('pickup'); setQuoteDeliveryAsk(false) }} className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-3 py-4 text-sm font-semibold hover:bg-white/15">
              <Store className="h-5 w-5 text-cyan-300" />Recogida
              <span className="text-xs font-normal text-slate-400">Sin costo de flete</span>
            </button>
            <button type="button" onClick={() => { setDeliveryMode('delivery'); freight.reset(); setQuoteDeliveryAsk(false) }} className="flex flex-col items-center gap-1 rounded-2xl bg-white/10 px-3 py-4 text-sm font-semibold hover:bg-white/15">
              <Truck className="h-5 w-5 text-cyan-300" />Envío
              <span className="text-xs font-normal text-slate-400">Suma {formatMoney(freight.fee, locale, currency)} de flete</span>
            </button>
          </div>
        </PosDialog>
      ) : null}

      {discountOpen && canDiscount ? (
        <PosDialog title="Aplicar descuento" onClose={() => { setDiscountOpen(false); focusSearch() }}>
          <form className="grid gap-3" onSubmit={(event) => { event.preventDefault(); setDiscountOpen(false); inform(discountAmount > 0 ? `Descuento de ${money(discountAmount)} aplicado.` : 'Descuento eliminado.') }}>
            <div className="flex gap-2">
              <div className="flex rounded-2xl bg-white/5 p-1 text-sm">
                <button type="button" aria-pressed={discountMode === 'amount'} onClick={() => setDiscountMode('amount')} className={`rounded-xl px-3 py-2 ${discountMode === 'amount' ? 'bg-cyan-400 text-slate-950' : ''}`}>$</button>
                <button type="button" aria-pressed={discountMode === 'percent'} onClick={() => setDiscountMode('percent')} className={`rounded-xl px-3 py-2 ${discountMode === 'percent' ? 'bg-cyan-400 text-slate-950' : ''}`}>%</button>
              </div>
              <input autoFocus aria-label="Valor del descuento" value={discountValue} onChange={(event) => setDiscountValue(event.target.value)} inputMode="decimal" placeholder="0" className="field min-w-0 flex-1" />
            </div>
            <div className="flex flex-wrap gap-2">
              {[5, 10, 15, 20].map((value) => (
                <button key={value} type="button" onClick={() => { setDiscountMode('percent'); setDiscountValue(String(value)) }} className="rounded-full bg-white/10 px-3 py-1.5 text-xs">{value}%</button>
              ))}
              <button type="button" onClick={() => setDiscountValue('')} className="rounded-full bg-white/10 px-3 py-1.5 text-xs">Quitar</button>
            </div>
            <p className="text-sm text-slate-400">Descuento {money(discountAmount)} · Total {money(total)}</p>
            <button type="submit" className="rounded-2xl bg-cyan-400 py-2.5 text-sm font-semibold text-slate-950">Aplicar</button>
          </form>
        </PosDialog>
      ) : null}

      {calculatorOpen && calculatorOn ? <QuickCalculator onClose={() => { setCalculatorOpen(false); focusSearch() }} /> : null}
      {customerOpen ? <QuickCustomerDialog onClose={() => { setCustomerOpen(false); focusSearch() }} onCreated={(id) => setCustomerId(String(id))} /> : null}
      {previousOpen ? <PreviousSalesModal onClose={() => { setPreviousOpen(false); focusSearch() }} /> : null}
      {scannerOpen ? <BarcodeScanner onScan={(code) => {
        setScannerOpen(false)
        const exact = (products ?? []).find((product) => product.barcode.toLowerCase() === code.trim().toLowerCase())
        if (exact) {
          playPosSound('scanOk')
          addProduct(exact)
        } else {
          playPosSound('scanMiss')
          setQuery(code.trim())
          setError(`No se encontró el código ${code.trim()}.`)
          keepSearchReady()
        }
      }} onClose={() => { setScannerOpen(false); keepSearchReady() }} /> : null}

      {drawerNotice ? <p role="status" className="text-sm text-cyan-200">{drawerNotice}</p> : null}
      {ticketAsk && settings ? (
        <ReceiptAskDialog
          settings={settings as AppSettings}
          title={`Venta de ${ticketAsk.customerName || 'mostrador'}`}
          renderTicket={(width) => <SaleAskTicket sale={ticketAsk} settings={settings as AppSettings} width={width} />}
          ticketText={saleTicketText(ticketAsk, settings as AppSettings)}
          document={saleReceiptDocument(ticketAsk, settings as AppSettings)}
          phone={ticketAsk.customerPhone}
          email={(customers ?? []).find((customer) => customer.id === ticketAsk.customerId)?.email}
          drawer={opensDrawer(ticketAsk, settings as AppSettings)}
          onClose={() => setTicketAsk(null)}
          onWidthChange={(width) => void saveWidth(width)}
        />
      ) : null}
      {ticket && settings ? (
        <TicketModal
          justSold
          autoPrint={ticketAuto}
          sale={ticket}
          settings={settings as AppSettings}
          onClose={() => { setTicket(null); setTicketAuto(false) }}
          onWidthChange={(width) => void saveWidth(width)}
        />
      ) : null}
    </div>
  )
}
