import { couponError, normalizeCoupon } from '../lib/campaigns'
import { folioSettings, rememberFolio, saleFolio, withFolioStart } from '../lib/folio'
import { productLabel } from '../lib/sizes'
import { assertAdmin, assertPermission, assertSignedIn } from '../lib/access'
import { applyWarehouseDelta, ensureCategory, ensureWarehouse, lineBaseQty, packAvailable, setWarehouseQty, warehouseQty } from './catalog'
import { db, enqueueSync, getOpenShift, getSettings } from './database'
import { applyTax, effectiveTaxRate, loyaltyEarned, pointsStillValid } from '../lib/tax'
import { can } from '../lib/auth'
import { dualCurrencyOn, toSecondary } from '../lib/currency'
import { calcDiscount, formatMoney, roundMoney } from '../lib/money'
import { resolveLinePrice } from '../lib/pricing'
import { baseUnit, PURCHASE_PAY_LABELS, type FreightInfo, type PurchasePayMethod, type PurchaseSplit, type DownPaymentMethod, type Permission, type WeightUnit } from '../types'
import { toDateInput } from '../lib/dates'
import { toStoredImage } from '../lib/storedImage'
import { buildCreditPlan, creditTermsProblem, DOWN_PAYMENT_METHODS, salePayments, creditLimitError, creditLimitOf, creditRefund, creditRules, customerCreditTerms, customerSchedule, installmentInMora, resolveCreditTerms } from '../lib/credit'
import { authorizeCreditOverride } from '../lib/creditAuth'
import { promoPrice } from '../lib/promotions'
import { cleanSplits, splitTotal } from '../lib/purchasePayments'
import { pointsRefundAvailable, refundPoints, refundTotal, returnLineKey } from '../lib/returns'
import type {
  Combo,
  CreditTerms,
  ExpenseMethod,
  SupplierPayMethod,
  ComboItem,
  ExpenseCategory,
  ModuleFlags,
  MacroSettings,
  PosStyle,
  PurchaseRequester,
  CashMovement,
  CashShift,
  DeliveryMode,
  DiscountMode,
  HeldCart,
  PaymentMethod,
  PriceMode,
  AppSettings,
  Product,
  Purchase,
  PurchaseLine,
  PurchasePayment,
  MeasureUnit,
  Sale,
  SaleLine,
  StockMoveType,
  SupplierPayment,
  SaleReturn,
  ReturnCondition,
  ReturnDestination,
  RefundCreditKind,
} from '../types'

export interface ProductInput {
  barcode: string
  name: string
  category: string
  brand: string
  warehouse: string
  unit?: MeasureUnit
  size?: string
  sizeGroup?: string
  packSize?: number
  packPrice?: number
  packLabel?: string
  purchasePrice: number
  salePrice: number
  wholesalePrice: number
  wholesaleMinQty: number
  stock: number
  minStock: number
  expiresAt?: string
  warrantyDays?: number
  weight?: number
  weightUnit?: WeightUnit
  photo?: import('../lib/storedImage').StoredImage
  clearPhoto?: boolean
}

export interface CheckoutInput {
  items: SaleLine[]
  discountMode: DiscountMode
  discountValue: number
  couponCode?: string
  paymentMethod: PaymentMethod
  amountPaid: number
  customerId?: number
  customerName?: string
  customerPhone?: string
  pointsToRedeem?: number
  useStoreCredit?: boolean
  cashExact?: boolean
  cashierId?: number
  cashierName?: string
  warehouseName?: string
  deliveryMode?: DeliveryMode
  deliveryAt?: number
  deliveryFee?: number
  freight?: FreightInfo
  partialDelivery?: boolean
  quoteId?: number
  creditTerms?: CreditTerms
  downPayment?: { amount: number; method: DownPaymentMethod }
  creditOverridePin?: string
}

export async function generateInternalBarcode(): Promise<string> {
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const code = `INT${Date.now().toString().slice(-8)}${String(Math.floor(Math.random() * 90) + 10)}`
    const existing = await db.products.where('barcode').equals(code).first()
    if (!existing) return code
  }
  throw new Error('No se pudo generar un código interno. Intenta de nuevo.')
}

export async function saveProduct(input: ProductInput, id?: number): Promise<number> {
  const actor = assertPermission('inventory')
  if (!id) assertPermission('productCreate')
  else {
    const current = await db.products.get(id)
    if (!current) throw new Error('El producto ya no existe.')
    const same = (next: number | undefined, previous: number | undefined) => roundMoney(next ?? 0) === roundMoney(previous ?? 0)
    if (!same(input.purchasePrice, current.purchasePrice)) assertPermission('editCost')
    if (
      !same(input.salePrice, current.salePrice) ||
      !same(input.wholesalePrice, current.wholesalePrice) ||
      !same(input.packPrice, current.packPrice) ||
      (input.packSize ?? 0) !== (current.packSize ?? 0) ||
      (input.wholesaleMinQty ?? 0) !== (current.wholesaleMinQty ?? 0)
    ) assertPermission('editPrices')
    if (!can(actor, 'productEdit')) {
      const photoChanged = Boolean(input.clearPhoto && current.photo) || (input.photo !== undefined && input.photo !== current.photo)
      const detailsChanged = input.name.trim() !== current.name ||
        input.barcode.trim() !== current.barcode ||
        (input.category.trim() || 'General') !== current.category ||
        (input.brand.trim() || 'Genérica') !== current.brand ||
        (input.warehouse.trim() || 'Principal') !== current.warehouse ||
        (input.minStock ?? 0) !== (current.minStock ?? 0) ||
        (input.expiresAt?.trim() || undefined) !== (current.expiresAt || undefined) ||
        (Math.floor(input.warrantyDays ?? 0) || 0) !== (current.warrantyDays || 0) ||
        (input.weight !== undefined && (input.weight || 0) !== (current.weight || 0)) ||
        (input.size !== undefined && (input.size || undefined) !== current.size) ||
        (input.packLabel !== undefined && (input.packLabel.trim() || 'Caja') !== (current.packLabel || 'Caja'))
      if (photoChanged || detailsChanged) assertPermission('productEdit')
      if (!['editPrices', 'editCost', 'stockAdjust', 'stockDecrease'].some((permission) => can(actor, permission as Permission))) assertPermission('productEdit')
    }
  }
  let barcode = input.barcode.trim()
  const name = input.name.trim()
  const wantedCategory = input.category.trim() || 'General'
  if (wantedCategory !== 'General' && !can(actor, 'categoryCreate') && !(await db.categories.where('name').equals(wantedCategory).first())) {
    throw new Error(`La categoría ${wantedCategory} no existe y tu usuario no puede crear categorías.`)
  }
  const category = await ensureCategory(wantedCategory)
  const brand = input.brand.trim() || 'Genérica'
  const warehouse = (await ensureWarehouse(input.warehouse)).name
  const packSize = Math.max(0, input.packSize ?? 0)
  const packPrice = Math.max(0, input.packPrice ?? 0)

  if (!barcode) barcode = await generateInternalBarcode()
  if (!name) throw new Error('El nombre del producto es obligatorio.')
  if (input.salePrice < 0 || input.purchasePrice < 0 || input.wholesalePrice < 0 || packPrice < 0) {
    throw new Error('Los precios no pueden ser negativos.')
  }
  if (input.stock < 0 || input.minStock < 0 || input.wholesaleMinQty < 0 || packSize < 0) {
    throw new Error('Las cantidades no pueden ser negativas.')
  }
  if (input.weight !== undefined && !(input.weight >= 0)) throw new Error('El peso unitario no puede ser negativo.')
  if (packSize > 0 && packSize < 2) throw new Error('Una caja o paquete debe equivaler a 2 o más unidades.')
  if (input.unit === 'Caja' && (packSize < 2 || packPrice <= 0)) {
    throw new Error('Para vender por caja indica las unidades por caja y el precio por caja.')
  }

  const duplicate = await db.products.where('barcode').equals(barcode).first()
  if (duplicate && duplicate.id !== id) {
    throw new Error('Ya existe un producto con ese código de barras.')
  }

  const now = Date.now()
  const expiresAt = input.expiresAt?.trim() || undefined
  const fields = {
    barcode,
    name,
    category,
    brand,
    warehouse,
    unit: input.unit || 'Unidad',
    ...(input.size !== undefined ? { size: input.size.trim() || undefined, sizeGroup: input.size.trim() ? input.sizeGroup : undefined } : {}),
    packSize,
    packPrice: roundMoney(packPrice),
    packLabel: input.packLabel?.trim() || 'Caja',
    purchasePrice: roundMoney(input.purchasePrice),
    salePrice: roundMoney(input.salePrice),
    wholesalePrice: roundMoney(input.wholesalePrice),
    wholesaleMinQty: input.wholesaleMinQty,
    stock: input.stock,
    minStock: input.minStock,
    expiresAt,
    warrantyDays: input.warrantyDays && input.warrantyDays > 0 ? Math.floor(input.warrantyDays) : undefined,
    ...(input.weight !== undefined ? { weight: input.weight > 0 ? input.weight : undefined, weightUnit: input.weight > 0 ? input.weightUnit ?? 'kg' : undefined } : {}),
    updatedAt: now,
    syncStatus: 'pending' as const,
  }

  if (id) {
    const current = await db.products.get(id)
    if (!current) throw new Error('El producto ya no existe.')
    const before = await warehouseQty(id, warehouse)
    if (input.stock > before) assertPermission('stockAdjust')
    if (input.stock < before) assertPermission('stockDecrease')
    const photo = input.clearPhoto ? undefined : await toStoredImage(input.photo ?? current.photo)
    await db.products.put({ ...current, ...fields, photo })
    await setWarehouseQty(id, warehouse, input.stock)
    await enqueueSync('products', id, 'upsert')
    return id
  }

  const newId = await db.products.add({
    ...fields,
    photo: await toStoredImage(input.photo),
    createdAt: now,
  })
  await setWarehouseQty(newId, warehouse, input.stock)
  await enqueueSync('products', newId, 'upsert')
  return newId
}

export async function deleteProduct(id: number): Promise<void> {
  assertPermission('productDelete')
  const stocks = await db.warehouseStocks.where('productId').equals(id).toArray()
  await db.warehouseStocks.bulkDelete(stocks.map((item) => item.id!).filter(Boolean))
  await db.products.delete(id)
  await enqueueSync('products', id, 'delete')
}

export async function adjustStock(
  productId: number,
  type: StockMoveType,
  qty: number,
  reason: string,
  warehouseName?: string,
): Promise<void> {
  assertPermission(type === 'in' ? 'stockAdjust' : 'stockDecrease')
  if (qty <= 0) throw new Error('La cantidad debe ser mayor a cero.')
  const product = await db.products.get(productId)
  if (!product) throw new Error('El producto ya no existe.')
  const warehouse = warehouseName?.trim() || product.warehouse || 'Principal'
  await applyWarehouseDelta(productId, warehouse, type === 'in' ? qty : -qty)
  await db.stockMoves.add({
    productId,
    productName: product.name,
    type,
    qty,
    reason: reason.trim() || (type === 'in' ? `Ingreso en ${warehouse}` : `Salida de ${warehouse}`),
    createdAt: Date.now(),
  })
  await enqueueSync('products', productId, 'upsert')
}

export async function checkout(input: CheckoutInput): Promise<Sale> {
  const actor = assertPermission('pos')
  if (input.discountValue > 0 && !input.couponCode) assertPermission('posDiscount')
  if (input.paymentMethod === 'credit') assertPermission('posCredit')
  if (input.deliveryMode === 'delivery') assertPermission('posDelivery')
  if (input.quoteId) assertPermission('quoteConvert')
  if (!input.quoteId && !can(actor, 'posWholesale') && input.items.some((item) => item.priceManual && item.priceMode === 'wholesale')) {
    assertPermission('posWholesale')
  }
  if (input.items.length === 0) throw new Error('El carrito está vacío.')
  const delivery = input.deliveryMode === 'delivery'
  if (delivery && (!input.deliveryAt || !Number.isFinite(input.deliveryAt))) {
    throw new Error('Indica la fecha y hora de entrega.')
  }
  if (delivery && (input.deliveryFee ?? 0) < 0) throw new Error('El costo de flete no puede ser negativo.')
  const deliveryFee = delivery ? roundMoney(input.deliveryFee ?? 0) : 0

  return db.transaction(
    'rw',
    [db.products, db.sales, db.credits, db.shifts, db.customers, db.settings, db.syncQueue, db.warehouses, db.warehouseStocks, db.combos, db.quotes, db.returns, db.campaigns, db.meta, db.users, db.stockMoves, db.cashMovements],
    async () => {
      const shift = await getOpenShift()
      if (!shift?.id) throw new Error('Abre tu caja antes de cobrar.')

      if (input.quoteId) {
        const quote = await db.quotes.get(input.quoteId)
        if (!quote || quote.status !== 'open') throw new Error('La cotización ya no está disponible.')
      }
      const lines: SaleLine[] = []
      const sizesOn = (await getSettings()).modules.sizes
      const saleWarehouse = input.warehouseName?.trim()

      for (const item of input.items) {
        if (item.qty <= 0) throw new Error('Hay cantidades inválidas en el carrito.')
        if (item.comboId) {
          const combo = await db.combos.get(item.comboId)
          if (!combo?.id) throw new Error(`El combo ${item.name} ya no existe.`)
          if (comboStatus(combo) !== 'active') throw new Error(`El combo ${combo.name} no está vigente.`)
          let cost = 0
          let regular = 0
          for (const part of combo.items) {
            const component = await db.products.get(part.productId)
            if (!component?.id) throw new Error(`El producto ${part.name} del combo ${combo.name} ya no existe.`)
            const warehouseName = saleWarehouse || component.warehouse || 'Principal'
            const needed = roundMoney(part.qty * item.qty)
            const available = await warehouseQty(component.id, warehouseName)
            if (available < needed) throw new Error(`Stock insuficiente de ${component.name} para el combo ${combo.name}. Quedan ${available}.`)
            cost += component.purchasePrice * part.qty
            regular += component.salePrice * part.qty
            await applyWarehouseDelta(component.id, warehouseName, -needed)
            await db.stockMoves.add({
              productId: component.id,
              productName: component.name,
              type: 'out',
              qty: needed,
              reason: `Venta combo ${combo.name}`,
              createdAt: Date.now(),
            })
            await enqueueSync('products', component.id, 'upsert')
          }
          lines.push({
            productId: comboLineId(combo.id),
            comboId: combo.id,
            components: combo.items,
            barcode: `COMBO-${combo.id}`,
            name: combo.name,
            qty: item.qty,
            unitPrice: promoPrice(combo, regular),
            regularPrice: roundMoney(regular),
            purchasePrice: roundMoney(cost),
            priceMode: 'public',
            saleUnit: 'unit',
            baseQty: item.qty,
            unitLabel: 'Combo',
          })
          continue
        }
        const product = await db.products.get(item.productId)
        if (!product) throw new Error(`El producto ${item.name} ya no está en inventario.`)
        const warehouseName = saleWarehouse || product.warehouse || 'Principal'
        const pack = item.saleUnit === 'pack'
        if (pack && !packAvailable(product)) throw new Error(`${product.name} no se vende por caja.`)
        const baseQty = lineBaseQty({ qty: item.qty, saleUnit: pack ? 'pack' : 'unit', packSize: product.packSize })
        const available = await warehouseQty(product.id!, warehouseName)
        if (available < baseQty) {
          throw new Error(`Stock insuficiente de ${product.name} en ${warehouseName}. Quedan ${available}.`)
        }
        const priced = pack
          ? { unitPrice: product.packPrice ?? 0, priceMode: 'pack' as const }
          : resolveLinePrice(product, item.qty, item.priceMode === 'pack' ? 'public' : item.priceMode, item.priceManual)
        let promo: Combo | undefined
        let unitPrice = priced.unitPrice
        if (item.promoId && !pack && !input.quoteId) {
          const found = await db.combos.get(item.promoId)
          if (!found || found.kind !== 'product' || found.items[0]?.productId !== product.id || comboStatus(found) !== 'active') {
            throw new Error(`La promoción de ${product.name} ya no está vigente. Quita el producto y vuelve a agregarlo.`)
          }
          const special = promoPrice(found, product.salePrice)
          if (special < priced.unitPrice) {
            promo = found
            unitPrice = special
          }
        }
        lines.push({
          productId: product.id!,
          barcode: product.barcode,
          name: sizesOn ? productLabel(product) : product.name,
          qty: item.qty,
          unitPrice,
          promoId: promo?.id,
          regularPrice: promo ? product.salePrice : undefined,
          purchasePrice: product.purchasePrice,
          priceMode: priced.priceMode,
          priceManual: item.priceManual,
          saleUnit: pack ? 'pack' : 'unit',
          packSize: pack ? product.packSize : undefined,
          baseQty,
          unitLabel: input.quoteId && item.unitLabel ? item.unitLabel : pack ? product.packLabel || 'Caja' : baseUnit(product.unit),
          warrantyDays: product.warrantyDays,
        })
        await applyWarehouseDelta(product.id!, warehouseName, -baseQty)
        await db.stockMoves.add({
          productId: product.id!,
          productName: product.name,
          type: 'out',
          qty: baseQty,
          reason: 'Venta POS',
          createdAt: Date.now(),
        })
        await enqueueSync('products', product.id!, 'upsert')
      }

      const settings = await getSettings()
      const customer = input.customerId ? await db.customers.get(input.customerId) : undefined
      const loyaltyOn = settings.modules?.loyalty !== false
      const availablePoints = customer ? pointsStillValid(customer.points, customer.pointsExpireAt) : 0
      if (customer?.id && availablePoints !== customer.points) {
        await db.customers.update(customer.id, { points: availablePoints, updatedAt: Date.now() })
        customer.points = availablePoints
      }
      const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.unitPrice * line.qty, 0))
      const coupon = input.couponCode ? await db.campaigns.where('couponCode').equals(normalizeCoupon(input.couponCode)).first() : undefined
      if (input.couponCode) {
        const problem = couponError(coupon, settings)
        if (problem) throw new Error(problem)
      }
      const discountMode = coupon ? coupon.discountMode : input.discountMode
      const discountValue = coupon ? coupon.discountValue : input.discountValue
      const discountAmount = calcDiscount(subtotal, discountMode, discountValue)
      const requestedPoints = loyaltyOn ? Math.max(0, Math.floor(input.pointsToRedeem ?? 0)) : 0
      if (requestedPoints > 0 && !customer) throw new Error('Selecciona un cliente para canjear puntos.')
      if (customer && requestedPoints > availablePoints) throw new Error('El cliente no tiene suficientes puntos.')
      const pointsDiscount = roundMoney(Math.min(subtotal - discountAmount, requestedPoints * settings.loyaltyPointValue))
      const taxRate = effectiveTaxRate(settings, customer?.taxId)
      const taxed = applyTax(subtotal - discountAmount - pointsDiscount, taxRate, settings.taxMode)
      const storeCreditUsed = input.useStoreCredit && customer ? roundMoney(Math.min(Math.max(0, customer.storeCredit ?? 0), taxed.total)) : 0
      const total = roundMoney(taxed.total - storeCreditUsed + deliveryFee)
      const customerName = customer?.name || input.customerName?.trim() || undefined
      const customerPhone = customer?.phone || input.customerPhone?.trim() || undefined

      const partialDelivery = Boolean(input.partialDelivery && settings.modules.partialDelivery)
      if (partialDelivery && !customerName) throw new Error('Selecciona un cliente para la entrega por partes.')
      if (input.quoteId && !settings.modules.quoteConversion) throw new Error('La conversión de cotizaciones está desactivada.')
      if (input.paymentMethod === 'credit' && !customerName) {
        throw new Error('Indica el nombre del cliente para una venta a crédito.')
      }

      const amountPaid =
        input.paymentMethod === 'cash'
          ? roundMoney(input.cashExact ? total : input.amountPaid)
          : total
      if (input.paymentMethod === 'cash' && amountPaid < total) {
        throw new Error('El efectivo recibido es menor que el total.')
      }

      const pointsEarned = customer && loyaltyOn
        ? loyaltyEarned(taxed.total, settings.loyaltySpendStep, settings.loyaltyPointsPerStep, settings.loyaltyMinPurchase ?? 0)
        : 0
      const nextPoints = customer ? availablePoints - requestedPoints + pointsEarned : 0
      const pointsExpireAt = customer && settings.loyaltyExpireDays > 0 && nextPoints > 0
        ? Date.now() + settings.loyaltyExpireDays * 86_400_000
        : customer?.pointsExpireAt
      const dual = dualCurrencyOn(settings)
      if (delivery && !(settings.modules.posAdvanced !== false && settings.modules.posDelivery !== false)) {
        throw new Error('Los envíos a domicilio están desactivados en Configuración.')
      }
      if (input.paymentMethod === 'cod') {
        if (!settings.modules.cod) throw new Error('El módulo de Pago Contra Entrega está desactivado.')
        if (!customerName) throw new Error('Indica el cliente para un pago contra entrega.')
      }
      const rules = creditRules(settings)
      let creditPlan: Sale['creditPlan']
      if (input.paymentMethod === 'credit') {
        if (!rules.enabled) throw new Error('Las ventas a crédito están desactivadas.')
        const holder = customer ?? await db.customers.where('name').equals(customerName!).first()
        if (rules.requireRegistered && !customer) throw new Error('Selecciona un cliente registrado para vender a crédito.')
        const terms = resolveCreditTerms(rules, rules.allowPosOverride && input.creditTerms ? input.creditTerms : customerCreditTerms(rules, holder))
        const problem = creditTermsProblem(rules, terms)
        if (problem) throw new Error(problem)
        const down = input.downPayment ? roundMoney(input.downPayment.amount) : 0
        if (input.downPayment) {
          if (!DOWN_PAYMENT_METHODS.includes(input.downPayment.method)) throw new Error('Elige cómo se cobra el pago inicial.')
          if (!(down > 0)) throw new Error('Escribe el monto del pago inicial.')
          if (down >= total) throw new Error('El pago inicial debe ser menor que el total de la venta.')
        }
        creditPlan = buildCreditPlan(roundMoney(total - down), terms)
        if (input.downPayment) creditPlan = { ...creditPlan, downPayment: down, downPaymentMethod: input.downPayment.method }
        const balance = (await db.credits.where('customerName').equals(customerName!).first())?.balance ?? 0
        if (balance > 0) {
          const own = (await db.sales.where('paymentMethod').equals('credit').toArray()).filter((sale) => sale.customerName === customerName)
          const mora = customerSchedule(own, await db.returns.toArray(), balance).some((item) => installmentInMora(item, rules.graceDays ?? 0))
          if (mora) {
            if (!input.creditOverridePin) throw new Error('Este cliente tiene una cuota vencida. Registra un abono o pide autorización para darle más crédito.')
            await authorizeCreditOverride(input.creditOverridePin)
          }
        }
        const limitError = creditLimitError(creditLimitOf(rules, holder), balance, creditPlan.total, (value) => formatMoney(value, settings.locale, settings.currency))
        if (limitError) throw new Error(limitError)
      }

      const sale: Sale = {
        uid: crypto.randomUUID(),
        createdAt: Date.now(),
        shiftId: shift.id,
        cashierId: input.cashierId,
        cashierName: input.cashierName?.trim() || shift.cashier,
        customerId: customer?.id,
        items: lines,
        subtotal,
        discountMode,
        discountValue,
        discountAmount,
        couponId: coupon?.id,
        couponCode: coupon?.couponCode,
        pointsRedeemed: requestedPoints,
        pointsDiscount,
        storeCreditUsed: storeCreditUsed || undefined,
        taxRate,
        taxMode: settings.taxMode,
        taxAmount: taxed.taxAmount,
        total,
        paymentMethod: input.paymentMethod,
        creditPlan,
        cod: input.paymentMethod === 'cod' ? { status: 'pending' } : undefined,
        amountPaid,
        change: input.paymentMethod === 'cash' ? roundMoney(amountPaid - total) : 0,
        customerName,
        customerPhone,
        pointsEarned,
        pointsBalance: customer ? nextPoints : undefined,
        pointsExpireAt: customer ? pointsExpireAt : undefined,
        pointsValidDays: customer && loyaltyOn && settings.loyaltyExpireDays > 0 && nextPoints > 0 ? settings.loyaltyExpireDays : undefined,
        customerTaxId: customer?.taxId,
        partialDelivery: partialDelivery || undefined,
        quoteId: input.quoteId,
        exchangeRate: dual ? settings.exchangeRate : undefined,
        secondaryCurrency: dual ? settings.secondaryCurrency : undefined,
        secondaryTotal: dual ? toSecondary(total, settings.exchangeRate) : undefined,
        warehouseName: input.warehouseName?.trim() || undefined,
        deliveryMode: delivery ? 'delivery' : 'pickup',
        deliveryAt: delivery ? input.deliveryAt : undefined,
        deliveryStatus: delivery && !partialDelivery ? 'pending' : undefined,
        deliveryFee: delivery ? deliveryFee : undefined,
        freight: delivery ? input.freight : undefined,
        syncStatus: 'pending',
      }

      const saleId = await db.sales.add(sale)
      await enqueueSync('sales', saleId, 'upsert')
      if (input.quoteId) {
        await db.quotes.update(input.quoteId, { status: 'converted', saleId, syncStatus: 'pending' })
        await enqueueSync('quotes', input.quoteId, 'upsert')
      }

      if (customer?.id) {
        await db.customers.update(customer.id, {
          points: nextPoints,
          pointsExpireAt,
          storeCredit: storeCreditUsed > 0 ? roundMoney((customer.storeCredit ?? 0) - storeCreditUsed) : customer.storeCredit,
          updatedAt: Date.now(),
          syncStatus: 'pending',
        })
        await enqueueSync('customers', customer.id, 'upsert')
      }

      if (input.paymentMethod === 'credit') {
        const name = customerName!
        const owed = creditPlan?.total ?? total
        const existing = await db.credits.where('customerName').equals(name).first()
        if (existing?.id) {
          await db.credits.update(existing.id, {
            balance: roundMoney(existing.balance + owed),
            phone: input.customerPhone?.trim() || existing.phone,
            updatedAt: Date.now(),
            syncStatus: 'pending',
          })
          await enqueueSync('credits', existing.id, 'upsert')
        } else {
          const creditId = await db.credits.add({
            customerName: name,
            phone: input.customerPhone?.trim() || undefined,
            balance: owed,
            updatedAt: Date.now(),
            syncStatus: 'pending',
          })
          await enqueueSync('credits', creditId, 'upsert')
        }
      }

      return { ...sale, id: saleId }
    },
  )
}

export async function lastClosedShift(userId?: number): Promise<CashShift | undefined> {
  const { currentActor } = await import('../lib/access')
  const actor = currentActor()
  const actorId = userId ?? actor?.id
  const closed = await db.shifts.where('status').equals('closed').toArray()
  if (!actorId) return closed.sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))[0]
  const userName = ((actor?.id === actorId ? actor.name : (await db.users.get(actorId))?.name) ?? '').trim().toLowerCase()
  const own = closed.filter((shift) => {
    if (shift.userId) return shift.userId === actorId
    if (!userName) return false
    return [shift.cashier, shift.openedBy, shift.closedBy].some((value) => (value || '').trim().toLowerCase() === userName)
  })
  return own.sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0))[0]
}

export async function openShift(openingAmount: number, cashier: string, handoverReason?: string): Promise<CashShift> {
  const actor = assertPermission('cashCreate')
  if (openingAmount < 0) throw new Error('El monto inicial no puede ser negativo.')
  const open = await getOpenShift(actor.id)
  if (open) throw new Error('Ya tienes un turno abierto. Ciérralo antes de abrir otro.')
  const amount = roundMoney(openingAmount)
  const expected = (await lastClosedShift(actor.id))?.leftForNext ?? 0
  const shortage = expected > 0 && amount < expected ? roundMoney(expected - amount) : 0
  const reason = handoverReason?.trim() || ''

  const shift: CashShift = {
    userId: actor.id,
    status: 'open',
    openedAt: Date.now(),
    openingAmount: amount,
    cashier: cashier.trim() || actor.name,
    openedBy: actor.name,
    handoverExpected: expected > 0 ? expected : undefined,
    handoverShortage: shortage > 0 ? shortage : undefined,
    handoverReason: shortage > 0 ? reason || 'Ajuste del monto inicial al abrir el turno' : undefined,
    syncStatus: 'pending',
  }
  const id = await db.shifts.add(shift)
  await enqueueSync('shifts', id, 'upsert')
  return { ...shift, id }
}

export async function reviewHandoverShortage(shiftId: number): Promise<void> {
  assertAdmin()
  await db.shifts.update(shiftId, { handoverReviewedAt: Date.now() })
}

export async function addCashMovement(amount: number, concept: string, kind: 'in' | 'out'): Promise<CashMovement> {
  assertPermission('expenses')
  const shift = await getOpenShift()
  if (!shift?.id) throw new Error(kind === 'in' ? 'Abre tu caja para registrar una entrada.' : 'Abre tu caja para registrar una salida de efectivo.')
  if (amount <= 0) throw new Error('El monto debe ser mayor a cero.')
  if (!concept.trim()) throw new Error(kind === 'in' ? 'Describe la entrada de dinero.' : 'Describe el gasto o la salida.')
  const movement: CashMovement = {
    shiftId: shift.id,
    kind,
    amount: roundMoney(amount),
    concept: concept.trim(),
    createdAt: Date.now(),
    syncStatus: 'pending',
  }
  const id = await db.cashMovements.add(movement)
  return { ...movement, id }
}

export async function registerExpense(input: {
  category: ExpenseCategory
  amount: number
  concept: string
  payee?: string
  paymentMethod: ExpenseMethod
  receipt?: string
  createdAt: number
}): Promise<CashMovement> {
  const actor = assertPermission('reportCreate')
  if (input.amount <= 0) throw new Error('El monto debe ser mayor a cero.')
  const concept = input.concept.trim()
  if (!concept) throw new Error('Describe en qué se gastó.')
  let shiftId = 0
  if (input.paymentMethod === 'register') {
    const shift = await getOpenShift()
    if (!shift?.id) throw new Error('No hay una caja tuya abierta para descontar este gasto.')
    shiftId = shift.id
  }
  const movement: CashMovement = {
    shiftId,
    kind: 'out',
    amount: roundMoney(input.amount),
    concept,
    category: input.category,
    payee: input.payee?.trim() || undefined,
    paymentMethod: input.paymentMethod,
    receipt: input.receipt?.trim() || undefined,
    registeredBy: actor.name,
    createdAt: input.createdAt,
    syncStatus: 'pending',
  }
  const id = await db.cashMovements.add(movement)
  return { ...movement, id }
}

export async function addCashExpense(amount: number, concept: string): Promise<CashMovement> {
  return addCashMovement(amount, concept, 'out')
}

export async function addCashIncome(amount: number, concept: string): Promise<CashMovement> {
  return addCashMovement(amount, concept, 'in')
}

function movementKind(item: CashMovement): 'in' | 'out' {
  return item.kind === 'in' ? 'in' : 'out'
}

export async function shiftCashSummary(shiftId: number): Promise<ShiftSummary> {
  assertPermission('cash')
  return computeShiftSummary(shiftId)
}

interface ShiftSummary {
  cashSales: number
  cardSales: number
  transferSales: number
  creditSales: number
  customerPayments: number
  pointsDiscount: number
  cashInTotal: number
  expensesTotal: number
  returnsTotal: number
  expectedCash: number
  salesCount: number
}

async function computeShiftSummary(shiftId: number): Promise<ShiftSummary> {
  const shift = await db.shifts.get(shiftId)
  if (!shift) throw new Error('El turno no existe.')
  const sales = await db.sales.where('shiftId').equals(shiftId).toArray()
  const movements = await db.cashMovements.where('shiftId').equals(shiftId).toArray()
  const payments = await db.creditPayments.where('shiftId').equals(shiftId).toArray()
  const returns = await db.returns.where('shiftId').equals(shiftId).toArray()
  const collected = (await db.sales.where('paymentMethod').equals('cod').toArray()).filter((sale) => sale.cod?.status === 'collected' && sale.cod.shiftId === shiftId)
  const parts = [...sales.filter((sale) => sale.paymentMethod !== 'cod').flatMap(salePayments), ...collected.map((sale) => ({ method: sale.cod!.method ?? 'cash', amount: sale.total }))]
  const sumBy = (method: Sale['paymentMethod']) =>
    roundMoney(parts.filter((part) => part.method === method).reduce((sum, part) => sum + part.amount, 0))
  const cashSales = sumBy('cash')
  const cardSales = sumBy('card')
  const transferSales = sumBy('transfer')
  const creditSales = sumBy('credit')
  const customerPayments = roundMoney(payments.reduce((sum, item) => sum + item.amount, 0))
  const customerPaymentsCash = roundMoney(
    payments.filter((item) => (item.paymentMethod ?? 'cash') === 'cash').reduce((sum, item) => sum + item.amount, 0),
  )
  const pointsDiscount = roundMoney(sales.reduce((sum, sale) => sum + (sale.pointsDiscount ?? 0), 0))
  const cashInTotal = roundMoney(movements.filter((item) => movementKind(item) === 'in').reduce((sum, item) => sum + item.amount, 0))
  const expensesTotal = roundMoney(movements.filter((item) => movementKind(item) === 'out').reduce((sum, item) => sum + item.amount, 0))
  const returnsTotal = roundMoney(
    returns.filter((item) => item.refundMethod === 'cash').reduce((sum, item) => sum + item.total, 0),
  )
  return {
    cashSales,
    cardSales,
    transferSales,
    creditSales,
    customerPayments,
    pointsDiscount,
    cashInTotal,
    expensesTotal,
    returnsTotal,
    expectedCash: roundMoney(shift.openingAmount + cashSales + customerPaymentsCash + cashInTotal - expensesTotal - returnsTotal),
    salesCount: sales.length,
  }
}

export async function closeShift(
  countedCash: number,
  note: string | undefined,
  closeMode: 'withdraw_all' | 'leave_float',
  leftForNext = 0,
): Promise<CashShift> {
  const actor = assertPermission('cashEdit')
  const shift = await getOpenShift(actor.id)
  if (!shift?.id) throw new Error('No hay un turno tuyo abierto.')
  if (countedCash < 0) throw new Error('El efectivo contado no puede ser negativo.')
  const keep = closeMode === 'withdraw_all' ? 0 : roundMoney(leftForNext)
  if (keep < 0) throw new Error('El fondo para el siguiente turno no puede ser negativo.')
  if (keep > countedCash) throw new Error('El fondo que dejas no puede ser mayor que el efectivo contado.')
  const summary = await shiftCashSummary(shift.id)
  const closed: CashShift = {
    ...shift,
    status: 'closed',
    closedAt: Date.now(),
    closedBy: actor.name,
    countedCash: roundMoney(countedCash),
    expectedCash: summary.expectedCash,
    difference: roundMoney(countedCash - summary.expectedCash),
    cashSales: summary.cashSales,
    cardSales: summary.cardSales,
    transferSales: summary.transferSales,
    creditSales: summary.creditSales,
    customerPayments: summary.customerPayments,
    pointsDiscount: summary.pointsDiscount,
    cashInTotal: summary.cashInTotal,
    expensesTotal: summary.expensesTotal,
    returnsTotal: summary.returnsTotal,
    salesCount: summary.salesCount,
    closeMode,
    leftForNext: keep,
    withdrawnAmount: roundMoney(countedCash - keep),
    note: note?.trim() || undefined,
    syncStatus: 'pending',
  }
  await db.shifts.put(closed)
  await enqueueSync('shifts', shift.id, 'upsert')
  return closed
}

export async function registerReturn(input: {
  saleId: number
  items: { productId: number; qty: number; saleUnit?: SaleLine['saleUnit'] }[]
  reason?: string
  cashierName?: string
  refundMethod: PaymentMethod
  condition: ReturnCondition
  destination?: ReturnDestination
  creditKind?: RefundCreditKind
  customerId?: number
}): Promise<SaleReturn> {
  assertPermission('salesReturns')
  const settings = await getSettings()
  if (!settings.modules.returns) throw new Error('El módulo de devoluciones está desactivado.')
  const { refundMethod, condition } = input
  if (!['cash', 'card', 'transfer', 'credit'].includes(refundMethod)) throw new Error('Elige un método de reembolso.')
  if (condition !== 'intact' && condition !== 'damaged') throw new Error('Completa la inspección del artículo antes de aprobar la devolución.')
  const destination: ReturnDestination | undefined = condition === 'intact' ? 'stock' : input.destination
  if (destination !== 'stock' && destination !== 'waste') throw new Error('Indica si el artículo dañado o abierto regresa a stock o va a merma.')
  const creditKind = refundMethod === 'credit' ? input.creditKind : undefined
  if (refundMethod === 'credit' && creditKind !== 'points' && creditKind !== 'credit') throw new Error('Elige si el saldo a favor se entrega en puntos o en crédito.')
  if (creditKind === 'points' && !pointsRefundAvailable(settings)) throw new Error('El programa de puntos no está disponible para reembolsos.')
  return db.transaction('rw', [db.sales, db.products, db.returns, db.credits, db.customers, db.syncQueue, db.warehouses, db.warehouseStocks, db.settings, db.shifts, db.cashMovements, db.creditPayments, db.stockMoves, db.meta], async () => {
    const shift = await getOpenShift()
    if (!shift?.id) throw new Error(refundMethod === 'cash' ? 'Abre tu caja para reembolsar en efectivo.' : 'Abre tu caja para registrar una devolución.')
    const sale = await db.sales.get(input.saleId)
    if (!sale?.id) throw new Error('La venta ya no existe.')
    if (sale.cod?.status === 'pending') throw new Error('Esta venta sigue pendiente de cobro contra entrega. Cobra o anula el pedido antes de devolverlo.')
    const previous = await db.returns.where('saleId').equals(sale.id).toArray()
    const returnedQty = new Map<string, number>()
    for (const item of previous.flatMap((entry) => entry.items)) {
      const key = returnLineKey(item)
      returnedQty.set(key, (returnedQty.get(key) ?? 0) + item.qty)
    }
    const lines: SaleLine[] = []
    const folio = saleFolio(sale.id)
    const moveStock = async (product: Product, qty: number) => {
      if (!product.id) return
      if (destination === 'waste') {
        const now = Date.now()
        await db.stockMoves.bulkAdd([
          { productId: product.id, productName: product.name, type: 'in', qty, reason: `Devolución ${folio}`, createdAt: now },
          { productId: product.id, productName: product.name, type: 'out', qty, reason: `Merma por devolución ${folio}`, createdAt: now + 1 },
        ])
        return
      }
      await applyWarehouseDelta(product.id, sale.warehouseName || product.warehouse || 'Principal', qty)
      await enqueueSync('products', product.id, 'upsert')
    }
    for (const request of input.items) {
      if (!(request.qty > 0)) continue
      const sold = sale.items.find((item) => request.saleUnit ? returnLineKey(item) === returnLineKey(request) : item.productId === request.productId)
      if (!sold) throw new Error('Ese producto no está en la venta.')
      const key = returnLineKey(sold)
      const already = returnedQty.get(key) ?? 0
      if (request.qty + already > sold.qty) throw new Error(`Solo puedes devolver ${roundMoney(Math.max(0, sold.qty - already))} de ${sold.name}.`)
      returnedQty.set(key, already + request.qty)
      lines.push({ ...sold, qty: request.qty, baseQty: lineBaseQty({ ...sold, qty: request.qty }) })
      if (sold.components?.length) {
        for (const part of sold.components) {
          const component = await db.products.get(part.productId)
          if (component) await moveStock(component, roundMoney(part.qty * request.qty))
        }
        continue
      }
      const product = await db.products.get(sold.productId)
      if (product) await moveStock(product, lineBaseQty({ ...sold, qty: request.qty }))
    }
    if (lines.length === 0) throw new Error('Indica qué productos se devuelven.')
    const gross = sale.items.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
    const returnedGross = lines.reduce((sum, item) => sum + item.unitPrice * item.qty, 0)
    const total = refundTotal(sale, lines)
    const share = gross > 0 ? returnedGross / gross : 0

    if (refundMethod === 'cash') {
      const { expectedCash } = await computeShiftSummary(shift.id)
      if (total > expectedCash) throw new Error(`La caja abierta solo tiene ${formatMoney(Math.max(0, expectedCash), settings.locale, settings.currency)} en efectivo para reembolsar.`)
    }

    const buyer = sale.customerId ? await db.customers.get(sale.customerId) : undefined
    if (buyer?.id) {
      const earnedBack = Math.floor((sale.pointsEarned ?? 0) * share)
      const redeemedBack = Math.floor((sale.pointsRedeemed ?? 0) * share)
      const creditBack = roundMoney((sale.storeCreditUsed ?? 0) * share)
      await db.customers.update(buyer.id, {
        points: Math.max(0, pointsStillValid(buyer.points, buyer.pointsExpireAt) - earnedBack + redeemedBack),
        storeCredit: creditBack > 0 ? roundMoney((buyer.storeCredit ?? 0) + creditBack) : buyer.storeCredit,
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
      await enqueueSync('customers', buyer.id, 'upsert')
    }

    const holderId = refundMethod === 'credit' ? input.customerId ?? sale.customerId : sale.customerId
    let pointsAdded: number | undefined
    let debtApplied: number | undefined
    let storeCreditAdded: number | undefined
    if (refundMethod === 'credit') {
      const holder = holderId ? await db.customers.get(holderId) : undefined
      if (!holder?.id) throw new Error('Selecciona un cliente registrado para entregar el saldo a favor.')
      if (creditKind === 'points') {
        pointsAdded = refundPoints(total, settings.loyaltyPointValue)
        await db.customers.update(holder.id, {
          points: pointsStillValid(holder.points, holder.pointsExpireAt) + pointsAdded,
          pointsExpireAt: settings.loyaltyExpireDays > 0 ? Date.now() + settings.loyaltyExpireDays * 86_400_000 : holder.pointsExpireAt,
          updatedAt: Date.now(),
          syncStatus: 'pending',
        })
      } else {
        const credit = await db.credits.where('customerName').equals(holder.name).first()
        const owed = sale.paymentMethod === 'credit' && sale.customerName === holder.name ? creditRefund(sale, total) : total
        debtApplied = roundMoney(Math.min(owed, Math.max(0, credit?.balance ?? 0)))
        if (credit?.id && debtApplied > 0) {
          await db.credits.update(credit.id, { balance: roundMoney(credit.balance - debtApplied), updatedAt: Date.now(), syncStatus: 'pending' })
          await enqueueSync('credits', credit.id, 'upsert')
        }
        storeCreditAdded = roundMoney(Math.max(0, total - debtApplied))
        await db.customers.update(holder.id, { storeCredit: roundMoney((holder.storeCredit ?? 0) + storeCreditAdded), updatedAt: Date.now(), syncStatus: 'pending' })
      }
      await enqueueSync('customers', holder.id, 'upsert')
    }

    const record: SaleReturn = {
      saleId: sale.id,
      shiftId: shift.id,
      cashierName: input.cashierName,
      customerName: sale.customerName,
      customerId: holderId,
      items: lines,
      total,
      refundMethod,
      condition,
      destination,
      creditKind,
      refundPoints: pointsAdded,
      debtApplied,
      storeCreditAdded,
      reason: input.reason?.trim() || undefined,
      createdAt: Date.now(),
      syncStatus: 'pending',
    }
    const id = await db.returns.add(record)
    await enqueueSync('returns', id, 'upsert')
    return { ...record, id }
  })
}

export function cleanEmail(value?: string): string | undefined {
  const email = value?.trim()
  if (!email) return undefined
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Revisa el correo electrónico.')
  return email
}

export async function saveSupplier(input: {
  id?: number
  name: string
  phone?: string
  address?: string
  email?: string
  freightCost?: number
}): Promise<number> {
  assertPermission('suppliers')
  const clean = input.name.trim()
  if (!clean) throw new Error('El nombre del proveedor es obligatorio.')
  const freightCost = roundMoney(input.freightCost ?? 0)
  if (freightCost < 0) throw new Error('El costo de flete no puede ser negativo.')
  const duplicate = await db.suppliers.where('name').equals(clean).first()
  if (duplicate && duplicate.id !== input.id) throw new Error('Ese proveedor ya existe.')
  const fields = {
    name: clean,
    phone: input.phone?.trim() || undefined,
    address: input.address?.trim() || undefined,
    email: cleanEmail(input.email),
    freightCost,
    updatedAt: Date.now(),
    syncStatus: 'pending' as const,
  }
  if (input.id) {
    await db.suppliers.update(input.id, fields)
    await enqueueSync('suppliers', input.id, 'upsert')
    return input.id
  }
  const newId = await db.suppliers.add({ ...fields, balance: 0 })
  await enqueueSync('suppliers', newId, 'upsert')
  return newId
}

export async function registerPurchase(input: {
  supplierId: number
  items: { productId: number; qty: number; unitCost: number }[]
  paymentStatus: PurchasePayment
  paymentMethod?: PurchasePayMethod
  payments?: PurchaseSplit[]
  initialPayment?: number
  warehouseName?: string
  createdAt?: number
  freight?: number
  requesterType?: PurchaseRequester
  requesterName?: string
  cod?: boolean
  codAmount?: number
}): Promise<Purchase> {
  const actor = assertPermission('purchaseCreate')
  if (input.items.length === 0) throw new Error('Agrega al menos un producto a la compra.')
  const freight = roundMoney(input.freight ?? 0)
  if (freight < 0) throw new Error('El flete no puede ser negativo.')
  const requesterName = input.requesterName?.trim() || undefined
  if (input.requesterType && !requesterName) {
    throw new Error(input.requesterType === 'customer' ? 'Indica el cliente que hizo el encargo.' : 'Indica el empleado que solicitó la compra.')
  }

  if (input.paymentMethod && !PURCHASE_PAY_LABELS[input.paymentMethod]) throw new Error('Elige un método de pago válido.')

  return db.transaction('rw', [db.products, db.suppliers, db.purchases, db.stockMoves, db.syncQueue, db.warehouses, db.warehouseStocks, db.settings, db.shifts, db.cashMovements, db.meta], async () => {
    const settings = await getSettings()
    if (input.cod && !settings.modules.cod) throw new Error('El módulo de Pago Contra Entrega está desactivado.')
    const supplier = await db.suppliers.get(input.supplierId)
    if (!supplier?.id) throw new Error('Selecciona un proveedor.')

    const lines: PurchaseLine[] = []
    let retail = 0
    for (const item of input.items) {
      if (item.qty <= 0 || item.unitCost < 0) throw new Error('Revisa cantidades y costos de la compra.')
      const product = await db.products.get(item.productId)
      if (!product?.id) throw new Error('Uno de los productos ya no existe.')
      retail += product.salePrice * item.qty
      lines.push({
        productId: product.id,
        barcode: product.barcode,
        name: settings.modules.sizes ? productLabel(product) : product.name,
        qty: item.qty,
        unitCost: roundMoney(item.unitCost),
      })
      const warehouseName = input.warehouseName?.trim() || product.warehouse || 'Principal'
      await applyWarehouseDelta(product.id, warehouseName, item.qty)
      await db.products.update(product.id, {
        purchasePrice: roundMoney(item.unitCost),
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
      await db.stockMoves.add({
        productId: product.id,
        productName: product.name,
        type: 'in',
        qty: item.qty,
        reason: `Compra a ${supplier.name} · ${warehouseName}`,
        createdAt: Date.now(),
      })
      await enqueueSync('products', product.id, 'upsert')
    }

    const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.unitCost * line.qty, 0))
    const total = roundMoney(subtotal + freight)
    const credit = input.paymentStatus === 'credit'
    const initialPayment = credit ? roundMoney(input.initialPayment ?? 0) : 0
    if (initialPayment < 0) throw new Error('El abono inicial no puede ser negativo.')
    if (credit && initialPayment > 0 && initialPayment >= total) throw new Error('El abono inicial debe ser menor que el total. Para pagar todo, usa Contado.')
    const due = credit ? initialPayment : total
    let payments: PurchaseSplit[] = []
    if (due > 0) {
      if (input.payments?.length) {
        payments = cleanSplits(input.payments)
        const difference = roundMoney(due - splitTotal(payments))
        if (difference !== 0) {
          const settings = await getSettings()
          const amount = formatMoney(Math.abs(difference), settings.locale, settings.currency)
          throw new Error(difference > 0 ? `Faltan ${amount} por cubrir en el pago mixto.` : `El pago mixto excede el monto por ${amount}.`)
        }
      } else if (input.paymentMethod) {
        payments = [{ method: input.paymentMethod, amount: due }]
      } else if (credit) {
        throw new Error('Elige el método de pago del abono inicial.')
      }
    }
    const cashPart = payments.find((part) => part.method === 'cash')?.amount ?? 0
    let shiftId: number | undefined
    if (cashPart > 0) {
      const shift = await getOpenShift()
      if (!shift?.id) throw new Error('No hay una caja tuya abierta para pagar en efectivo. Abre tu caja o elige otro método de pago.')
      shiftId = shift.id
    }
    const balance = credit ? roundMoney(total - initialPayment) : 0
    const codAmount = roundMoney(input.codAmount ?? retail)
    if (input.cod && input.requesterType === 'customer' && !(codAmount > 0)) throw new Error('Indica el monto a cobrar al cliente contra entrega.')
    const purchase: Purchase = {
      supplierId: supplier.id,
      supplierName: supplier.name,
      createdAt: input.createdAt ?? Date.now(),
      items: lines,
      subtotal,
      freight,
      requesterType: input.requesterType,
      requesterName,
      createdBy: actor.name,
      total,
      paymentStatus: input.paymentStatus,
      paymentMethod: payments[0]?.method ?? input.paymentMethod,
      payments: payments.length > 1 || initialPayment > 0 ? payments : undefined,
      initialPayment: initialPayment || undefined,
      cod: input.cod && input.requesterType === 'customer' ? { status: 'pending', amount: codAmount } : undefined,
      warehouseName: input.warehouseName?.trim() || undefined,
      onCredit: credit || undefined,
      shiftId,
      balance,
      syncStatus: 'pending',
    }
    const purchaseId = await db.purchases.add(purchase)
    if (shiftId && cashPart > 0) {
      await db.cashMovements.add({
        shiftId,
        kind: 'out',
        amount: cashPart,
        concept: `${credit ? 'Abono inicial de compra' : 'Compra'} a ${supplier.name}`,
        payee: supplier.name,
        paymentMethod: 'register',
        registeredBy: actor.name,
        purchaseId,
        createdAt: purchase.createdAt,
        syncStatus: 'pending',
      })
    }

    if (input.paymentStatus === 'credit') {
      await db.suppliers.update(supplier.id, {
        balance: roundMoney(supplier.balance + balance),
        updatedAt: Date.now(),
        syncStatus: 'pending',
      })
      await enqueueSync('suppliers', supplier.id, 'upsert')
    }
    await enqueueSync('purchases', purchaseId, 'upsert')
    return { ...purchase, id: purchaseId }
  })
}

export async function paySupplier(
  supplierId: number,
  amount: number,
  details: { paymentMethod?: SupplierPayMethod; createdAt?: number; note?: string; paidBy?: string } = {},
): Promise<SupplierPayment> {
  const actor = assertPermission('supplierPayments')
  if (amount <= 0) throw new Error('El abono debe ser mayor a cero.')
  const paymentMethod = details.paymentMethod ?? 'transfer'
  const createdAt = details.createdAt ?? Date.now()
  const paidBy = details.paidBy?.trim() || actor.name
  return db.transaction('rw', [db.suppliers, db.purchases, db.syncQueue, db.supplierPayments, db.shifts, db.cashMovements, db.meta], async () => {
    const supplier = await db.suppliers.get(supplierId)
    if (!supplier?.id) throw new Error('El proveedor no existe.')
    if (amount > supplier.balance) throw new Error('El abono supera el saldo pendiente.')
    let shiftId: number | undefined
    if (paymentMethod === 'cash') {
      const shift = await getOpenShift()
      if (!shift?.id) throw new Error('No hay una caja tuya abierta para pagar en efectivo. Abre tu caja o elige otro método de pago.')
      shiftId = shift.id
    }
    let remaining = roundMoney(amount)
    const open = await db.purchases.where('supplierId').equals(supplierId).toArray()
    for (const purchase of open.filter((item) => item.balance > 0).sort((a, b) => a.createdAt - b.createdAt)) {
      if (remaining <= 0 || !purchase.id) break
      const applied = Math.min(purchase.balance, remaining)
      const nextBalance = roundMoney(purchase.balance - applied)
      await db.purchases.update(purchase.id, {
        balance: nextBalance,
        paymentStatus: nextBalance === 0 ? 'paid' : 'credit',
      })
      remaining = roundMoney(remaining - applied)
    }
    const balanceAfter = roundMoney(supplier.balance - amount)
    await db.suppliers.update(supplier.id, {
      balance: balanceAfter,
      updatedAt: Date.now(),
      syncStatus: 'pending',
    })
    const payment: SupplierPayment = {
      supplierId: supplier.id,
      supplierName: supplier.name,
      amount: roundMoney(amount),
      balanceAfter,
      paymentMethod,
      note: details.note?.trim() || undefined,
      paidBy,
      shiftId,
      createdAt,
      syncStatus: 'pending',
    }
    const id = await db.supplierPayments.add(payment)
    if (shiftId) {
      await db.cashMovements.add({
        shiftId,
        kind: 'out',
        amount: payment.amount,
        concept: `Abono a proveedor ${supplier.name}${payment.note ? ` · ${payment.note}` : ''}`,
        payee: supplier.name,
        paymentMethod: 'register',
        registeredBy: paidBy,
        supplierPaymentId: id,
        createdAt,
        syncStatus: 'pending',
      })
    }
    await enqueueSync('suppliers', supplier.id, 'upsert')
    return { ...payment, id }
  })
}

export async function saveTicketWidth(width: 58 | 80): Promise<void> {
  assertSignedIn()
  const current = await getSettings()
  await db.settings.put({ ...current, ticketWidth: width })
}

export async function savePosStyle(style: PosStyle): Promise<void> {
  const actor = assertSignedIn()
  if (!can(actor, 'settings')) assertPermission('pos')
  const current = await getSettings()
  await db.settings.put({ ...current, posStyle: style })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  void pushStoreSettings()
}

export async function saveModuleFlag(key: keyof ModuleFlags, value: boolean): Promise<void> {
  const actor = assertSignedIn()
  if (actor.role !== 'admin' && !can(actor, 'settings') && !can(actor, 'settingsModulos')) throw new Error('No tienes permiso para esta acción.')
  const current = await getSettings()
  const modules = { ...current.modules, [key]: value }
  await db.settings.put({ ...current, modules, dualCurrency: modules.dualCurrency })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  try {
    await pushStoreSettings()
  } catch {
    // The module flag stays pending locally until the next successful settings push.
  }
}

export function comboLineId(comboId: number): number {
  return -comboId
}

export function comboStatus(combo: Combo, today = toDateInput(Date.now())): 'active' | 'scheduled' | 'expired' | 'paused' {
  if (!combo.active) return 'paused'
  if (combo.startsAt > today) return 'scheduled'
  if (combo.endsAt < today) return 'expired'
  return 'active'
}

export async function saveCombo(input: Omit<Combo, 'updatedAt'>): Promise<number> {
  assertPermission('combos')
  const name = input.name.trim()
  if (!name) throw new Error('El nombre del combo es obligatorio.')
  const merged = new Map<number, ComboItem>()
  const kind = input.kind ?? 'combo'
  const discountType = input.discountType ?? 'fixed'
  let regular = 0
  for (const item of input.items) {
    if (!item.productId || item.qty <= 0) throw new Error('Revisa los productos y cantidades del combo.')
    const product = await db.products.get(item.productId)
    if (!product?.id) throw new Error('Uno de los productos del combo ya no existe.')
    const previous = merged.get(product.id)
    regular += product.salePrice * (kind === 'product' ? 1 : item.qty)
    merged.set(product.id, { productId: product.id, name: product.name, qty: kind === 'product' ? 1 : roundMoney((previous?.qty ?? 0) + item.qty) })
  }
  const items = [...merged.values()]
  if (items.length === 0) throw new Error('Agrega al menos un producto al combo.')
  if (kind === 'product' && items.length !== 1) throw new Error('Una promoción de producto aplica a un solo producto.')
  const discountPercent = discountType === 'percent' ? roundMoney(input.discountPercent ?? 0) : undefined
  if (discountType === 'percent' && (!discountPercent || discountPercent <= 0 || discountPercent >= 100)) {
    throw new Error('El descuento debe ser mayor a 0% y menor a 100%.')
  }
  const price = promoPrice({ price: input.price, discountType, discountPercent }, regular)
  if (price <= 0) throw new Error('El precio especial debe ser mayor a cero.')
  if (kind === 'product' && price >= regular) throw new Error('El precio de la promoción debe ser menor al precio normal del producto.')
  if (!input.startsAt || !input.endsAt) throw new Error('Indica las fechas de vigencia.')
  if (input.endsAt < input.startsAt) throw new Error('La fecha final debe ser igual o posterior a la inicial.')
  const record: Combo = {
    name,
    items,
    kind,
    discountType,
    discountPercent,
    price,
    startsAt: input.startsAt,
    endsAt: input.endsAt,
    active: input.active,
    updatedAt: Date.now(),
  }
  if (input.id) {
    await db.combos.put({ ...record, id: input.id })
    return input.id
  }
  return db.combos.add(record)
}

export async function deleteCombo(id: number): Promise<void> {
  assertPermission('combos')
  await db.combos.delete(id)
}

export async function saveSoundSettings(sounds: AppSettings['sounds']): Promise<void> {
  const actor = assertSignedIn()
  if (!can(actor, 'settingsSonidos') && !(can(actor, 'settings') && can(actor, 'adminEdit'))) assertPermission('settingsSonidos')
  const current = await getSettings()
  const { normalizeSoundSettings, rememberSoundSettings } = await import('../lib/soundEffects')
  const next = normalizeSoundSettings(sounds)
  rememberSoundSettings(next)
  await db.settings.put({ ...current, sounds: next })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  void pushStoreSettings()
}

export async function saveStoreSettings(settings: AppSettings): Promise<void> {
  const actor = assertSignedIn()
  const { canEditStoreSettings } = await import('../lib/accessCatalog')
  if (!canEditStoreSettings((permission) => can(actor, permission), actor.role === 'admin')) throw new Error('No tienes permiso para esta acción.')
  if (settings.storePhone.trim() && !/^[\d\s()+.-]{5,25}$/.test(settings.storePhone.trim())) throw new Error('Revisa el teléfono del negocio.')
  const current = await getSettings()
  const sounds = settings.sounds ?? current.sounds
  const { rememberSoundSettings } = await import('../lib/soundEffects')
  rememberSoundSettings(sounds)
  await db.settings.put({ ...settings, id: 'main', logo: await toStoredImage(settings.logo), logoLight: await toStoredImage(settings.logoLight), ticketLogo: await toStoredImage(settings.ticketLogo), creditRules: current.creditRules, measureUnits: current.measureUnits, weightUnit: current.weightUnit, payroll: current.payroll, email: current.email, sizeGroups: current.sizeGroups, folio: current.folio, deliveryZones: current.deliveryZones, vehicles: current.vehicles, catalogTombstones: current.catalogTombstones, macros: current.macros, sounds })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  void pushStoreSettings()
}

export async function lastSaleId(): Promise<number> {
  const [last, deleted] = await Promise.all([db.sales.orderBy('id').last(), db.meta.get('last-deleted-sale')])
  return Math.max(last?.id ?? 0, Number(deleted?.value ?? 0))
}

export async function saveFolioSettings(input: { label: string; prefix: string; start: string }): Promise<void> {
  const actor = assertSignedIn()
  if (actor.role !== 'admin' && !can(actor, 'settings') && !can(actor, 'settingsTicket')) throw new Error('No tienes permiso para esta acción.')
  const label = input.label.trim()
  const prefix = input.prefix.trim()
  if (label.length > 20) throw new Error('La palabra del folio puede tener hasta 20 caracteres.')
  if (!/^[A-Za-z0-9\-_/.#]{0,10}$/.test(prefix)) throw new Error('El prefijo puede tener hasta 10 letras, números o guiones.')
  const current = await getSettings()
  const folio = withFolioStart({ ...folioSettings(current), label, prefix }, await lastSaleId(), input.start)
  await db.settings.put({ ...current, folio })
  rememberFolio({ folio })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  void pushStoreSettings()
}

export async function saveMacroSettings(macros: MacroSettings): Promise<void> {
  const actor = assertSignedIn()
  if (actor.role !== 'admin' && !can(actor, 'settings') && !can(actor, 'settingsMacros')) throw new Error('No tienes permiso para esta acción.')
  const current = await getSettings()
  await db.settings.put({ ...current, macros })
  const { markSettingsPendingSync } = await import('./cloudNotice')
  await markSettingsPendingSync()
  const { pushStoreSettings } = await import('./cloudPull')
  void pushStoreSettings()
}

function fold(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()
}

export function searchPosProducts(products: Product[], query: string): Product[] {
  const q = fold(query)
  if (!q) return products
  const starts: Product[] = []
  const words: Product[] = []
  const contains: Product[] = []
  for (const product of products) {
    const name = fold(product.size ? `${product.name} talla ${product.size}` : product.name)
    const code = fold(product.barcode ?? '')
    if (name.startsWith(q) || code.startsWith(q)) starts.push(product)
    else if (name.split(/\s+/).some((word) => word.startsWith(q))) words.push(product)
    else if (q.length > 1 && (name.includes(q) || code.includes(q))) contains.push(product)
  }
  return [...starts, ...words, ...contains]
}

export async function holdCart(cart: Omit<HeldCart, 'id' | 'createdAt'>): Promise<number> {
  assertPermission('pos')
  const { modules } = await getSettings()
  if (modules.posAdvanced === false || modules.posHeldCarts === false) throw new Error('Los carritos en espera están desactivados.')
  if (cart.items.length === 0) throw new Error('El carrito está vacío.')
  const label = cart.label.trim()
  if (!label) throw new Error('Escribe un nombre o una nota para identificar el carrito.')
  return db.heldCarts.add({ ...cart, label, createdAt: Date.now() })
}

export async function removeHeldCart(id: number): Promise<void> {
  assertPermission('pos')
  await db.heldCarts.delete(id)
}

export async function quickCreateCustomer(name: string, phone?: string, taxId?: string, address?: string): Promise<number> {
  const actor = assertSignedIn()
  if (!can(actor, 'pos') && !can(actor, 'quotes')) assertPermission('clientCreate')
  const clean = name.trim()
  if (!clean) throw new Error('El nombre del cliente es obligatorio.')
  const now = Date.now()
  const id = await db.customers.add({
    name: clean,
    phone: phone?.trim() || undefined,
    taxId: taxId?.trim() || undefined,
    address: address?.trim() || undefined,
    points: 0,
    createdAt: now,
    updatedAt: now,
    syncStatus: 'pending',
  })
  await enqueueSync('customers', id, 'upsert')
  return id
}

export function productStatus(product: Product): 'Agotado' | 'Stock bajo' | 'Activo' {
  if (product.stock <= 0) return 'Agotado'
  if (product.stock <= product.minStock) return 'Stock bajo'
  return 'Activo'
}

export type { PriceMode }
