import { db } from './database'
import { assertSignedIn } from '../lib/access'
import { ensureLocalNegocio, getNegocioId } from '../lib/negocio'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import type { AppUser, CreditAccount, Product, Sale } from '../types'
import { isBcryptHash, verifyPin } from '../lib/auth'
import { extraDataOf } from './cloudColumns'
import { deleteCloudRow, employeeCloudWritesActive, hasRealSupabaseAuthUser, isCloudBackoffError, writeCloudRow, writeSaleCloud } from './cloudWrite'
import { storedImageToBlob } from '../lib/storedImage'
import { currentPullRun, isPullingFromCloud } from './syncLock'

export interface SyncResult {
  ok: boolean
  skipped: boolean
  pushed: number
  message: string
  paused?: boolean
}

const LAST_SYNC_KEY = 'last-sync-at'
const SYNC_BACKOFF_MIN_MS = 15_000
const SYNC_BACKOFF_MAX_MS = 5 * 60_000

let syncBackoffUntil = 0
let syncBackoffMs = SYNC_BACKOFF_MIN_MS

export function syncBackoffActive(): boolean {
  return Date.now() < syncBackoffUntil
}

export function syncBackoffRemainingMs(): number {
  return Math.max(0, syncBackoffUntil - Date.now())
}

function noteSyncSuccess(): void {
  syncBackoffUntil = 0
  syncBackoffMs = SYNC_BACKOFF_MIN_MS
}

function noteSyncFailure(error: unknown): void {
  if (!isCloudBackoffError(error) && !isCloudBackoffError({ message: formatSyncError(error) })) return
  syncBackoffUntil = Date.now() + syncBackoffMs
  syncBackoffMs = Math.min(syncBackoffMs * 2, SYNC_BACKOFF_MAX_MS)
}

function isStaleRlsError(message?: string): boolean {
  return /row-level security|42501|permission denied for (table|relation)/i.test(message ?? '')
}

async function clearStaleEmployeeRlsErrors(): Promise<void> {
  if (await hasRealSupabaseAuthUser()) return
  const stale = await db.syncQueue.filter((item) => isStaleRlsError(item.lastError)).toArray()
  for (const item of stale) {
    if (!item.id) continue
    await db.syncQueue.update(item.id, { lastError: '' })
  }
}

function productPayload(product: Product) {
  return {
    local_id: product.id,
    barcode: product.barcode,
    name: product.name,
    category: product.category,
    brand: product.brand,
    warehouse: product.warehouse,
    purchase_price: product.purchasePrice,
    sale_price: product.salePrice,
    wholesale_price: product.wholesalePrice,
    wholesale_min_qty: product.wholesaleMinQty,
    expires_at: product.expiresAt ?? null,
    stock: product.stock,
    min_stock: product.minStock,
    updated_at: new Date(product.updatedAt).toISOString(),
  }
}

function salePayload(sale: Sale) {
  return {
    local_id: sale.id,
    created_at: new Date(sale.createdAt).toISOString(),
    items: sale.items,
    subtotal: sale.subtotal,
    discount_mode: sale.discountMode,
    discount_value: sale.discountValue,
    discount_amount: sale.discountAmount,
    coupon_code: sale.couponCode ?? null,
    store_credit_used: sale.storeCreditUsed ?? 0,
    total: sale.total,
    payment_method: sale.paymentMethod,
    amount_paid: sale.amountPaid,
    change: sale.change,
    customer_name: sale.customerName ?? null,
    customer_phone: sale.customerPhone ?? null,
    customer_id: sale.customerId ?? null,
    customer_tax_id: sale.customerTaxId ?? null,
    cashier_id: sale.cashierId ?? null,
    cashier_name: sale.cashierName ?? null,
    warehouse_name: sale.warehouseName ?? null,
    points_redeemed: sale.pointsRedeemed ?? 0,
    points_discount: sale.pointsDiscount ?? 0,
    points_earned: sale.pointsEarned ?? 0,
    tax_rate: sale.taxRate ?? 0,
    tax_mode: sale.taxMode ?? 'additional',
    tax_amount: sale.taxAmount ?? 0,
    shift_id: sale.shiftId ?? null,
    quote_id: sale.quoteId ?? null,
    delivery_mode: sale.deliveryMode ?? null,
    delivery_fee: sale.deliveryFee ?? null,
    delivery_status: sale.deliveryStatus ?? null,
    freight: sale.freight ?? null,
    credit_plan: sale.creditPlan ?? null,
    cod: sale.cod ?? null,
    extra_data: {
      coupon_id: sale.couponId ?? null,
      points_balance: sale.pointsBalance ?? null,
      points_expire_at: sale.pointsExpireAt ?? null,
      points_valid_days: sale.pointsValidDays ?? null,
      partial_delivery: sale.partialDelivery ?? null,
      exchange_rate: sale.exchangeRate ?? null,
      secondary_currency: sale.secondaryCurrency ?? null,
      secondary_total: sale.secondaryTotal ?? null,
      delivery_at: sale.deliveryAt ?? null,
      delivered_at: sale.deliveredAt ?? null,
      sale_uid: sale.uid ?? sale.remoteId ?? null,
    },
  }
}

function userPayload(user: AppUser, extras: Record<string, unknown> = {}) {
  return {
    local_id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    role_id: user.roleId ?? null,
    role_name: user.roleName ?? null,
    primary_admin: Boolean(user.primaryAdmin),
    permissions: user.permissions,
    extra_role_ids: user.extraRoleIds ?? [],
    active: user.active,
    created_at: new Date(user.createdAt).toISOString(),
    phone: user.phone ?? null,
    address: user.address ?? null,
    email: user.email ?? null,
    email_notifications: Boolean(user.emailNotifications),
    pin_length: user.pinLength ?? null,
    debe_cambiar_password: false,
    extra_data: {
      pin_length: user.pinLength ?? null,
      theme: user.theme ?? null,
      idle_lock_minutes: user.idleLockMinutes ?? null,
    },
    ...extras,
  }
}

function creditPayload(credit: CreditAccount) {
  return {
    local_id: credit.id,
    customer_name: credit.customerName,
    phone: credit.phone ?? null,
    balance: credit.balance,
    updated_at: new Date(credit.updatedAt).toISOString(),
  }
}

export function formatSyncError(error: unknown): string {
  if (!error) return 'Error de sincronización'
  if (typeof error === 'string' && error.trim()) return error.trim()
  if (error instanceof Error && error.message.trim()) return error.message.trim()
  if (typeof error === 'object') {
    const item = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown }
    const parts = [item.message, item.details, item.hint, item.code]
      .map((part) => (typeof part === 'string' ? part.trim() : ''))
      .filter(Boolean)
    if (parts.length) return parts.join(' · ')
  }
  const text = typeof error === 'object' && error && 'message' in error ? String((error as { message?: unknown }).message ?? '') : ''
  if (/57014|statement timeout/i.test(text)) {
    return 'La nube tardó demasiado en guardar. Revisa internet e inténtalo de nuevo.'
  }
  return 'Error de sincronización'
}

async function upsertWithExtras(table: string, base: Record<string, unknown>, extras: Record<string, unknown>) {
  return writeCloudRow(table, { ...base, ...extras })
}

async function uploadProductPhoto(product: Product): Promise<string | null> {
  const supabase = getSupabase()
  const photo = await storedImageToBlob(product.photo)
  if (!supabase || !photo || !product.id) return null
  const negocioId = await getNegocioId()
  const path = `${negocioId || 'local'}/products/${product.barcode || product.id}.webp`
  if (await employeeCloudWritesActive()) return path
  const { error } = await supabase.storage.from('product-photos').upload(path, photo, {
    upsert: true,
    contentType: photo.type || 'image/webp',
  })
  if (error) throw error
  return path
}

async function pushQueueItem(itemId: number): Promise<void> {
  const supabase = getSupabase()
  const item = await db.syncQueue.get(itemId)
  if (!supabase || !item) return

  if (item.operation === 'delete') {
    if (item.entity === 'products' || item.entity === 'sales' || item.entity === 'customers') {
      await deleteCloudRow(item.entity, item.localId)
    }
    await db.syncQueue.delete(itemId)
    return
  }

  if (item.entity === 'products') {
    const product = await db.products.get(item.localId)
    if (!product) {
      await db.syncQueue.delete(itemId)
      return
    }
    const photoPath = await uploadProductPhoto(product)
    const catalog = {
      ...productPayload(product),
      photo_path: photoPath,
      unit: product.unit ?? 'Unidad',
      size: product.size ?? null,
      size_group: product.sizeGroup ?? null,
      pack_size: product.packSize ?? 0,
      pack_price: product.packPrice ?? 0,
      pack_label: product.packLabel ?? 'Caja',
      warranty_days: product.warrantyDays ?? null,
      weight: product.weight ?? null,
      weight_unit: product.weightUnit ?? null,
    }
    const negocioId = await getNegocioId()
    const employeeWrite = await employeeCloudWritesActive()
    const remote = employeeWrite
      ? { data: null as { id: string; stock: number } | null }
      : negocioId
        ? await supabase.from('products').select('id, stock').eq('negocio_id', negocioId).eq('barcode', product.barcode).maybeSingle()
        : await supabase.from('products').select('id, stock').eq('barcode', product.barcode).maybeSingle()
    const remoteStock = remote.data?.stock == null ? undefined : Number(remote.data.stock)
    const lastStock = product.remoteStock ?? remoteStock
    const delta = lastStock == null ? 0 : product.stock - lastStock
    const written = remote.data
      ? await writeCloudRow('products', { ...catalog, stock: product.stock, updated_at: new Date(product.updatedAt).toISOString() }, { mode: 'update', match: { id: remote.data.id } })
      : await writeCloudRow('products', { ...catalog, stock: product.stock }, { onConflict: ['negocio_id,barcode', 'barcode'] })
    if (written.error) throw written.error
    const data = written.data
    if (!employeeWrite && remote.data && delta !== 0) {
      const applied = await supabase.rpc('apply_stock_delta', { p_negocio: negocioId, p_barcode: product.barcode, p_delta: delta })
      if (applied.error && applied.error.code !== 'PGRST202' && !/could not find the function/i.test(applied.error.message)) {
        const fallback = await writeCloudRow('products', { stock: product.stock }, { mode: 'update', match: { id: remote.data.id } })
        if (fallback.error) throw fallback.error
      }
    }
    const remoteId = (typeof data?.id === 'string' ? data.id : undefined) ?? remote.data?.id ?? product.remoteId
    const nextRemote = !employeeWrite && remoteId
      ? await supabase.from('products').select('stock').eq('id', remoteId).maybeSingle()
      : { data: typeof data?.stock === 'number' ? { stock: data.stock } : null }
    await db.products.update(product.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId,
      remoteStock: nextRemote.data?.stock == null ? product.stock : Number(nextRemote.data.stock),
    })
  }

  if (item.entity === 'sales') {
    const sale = await db.sales.get(item.localId)
    if (!sale) {
      await db.syncQueue.delete(itemId)
      return
    }
    const written = await writeSaleCloud(salePayload(sale))
    if (written.error) throw written.error
    await db.sales.update(sale.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      uid: sale.uid || (typeof written.data?.id === 'string' ? written.data.id : sale.remoteId),
      remoteId: typeof written.data?.id === 'string' ? written.data.id : sale.remoteId,
    })
  }

  const simpleTables = {
    users: async () => {
      const user = await db.users.get(item.localId)
      if (!user) return
      await pushUserRowNow(user.id!)
    },
    partners: async () => {
      const partner = await db.partners.get(item.localId)
      if (!partner) return
      const { error } = await writeCloudRow('partners', {
        local_id: partner.id,
        name: partner.name,
        percent: partner.percent,
        reinvest: Boolean(partner.reinvest),
        active: partner.active,
        updated_at: new Date(partner.updatedAt).toISOString(),
      })
      if (error) throw error
      await db.partners.update(partner.id!, { syncStatus: 'synced' })
    },
    customers: async () => {
      const customer = await db.customers.get(item.localId)
      if (!customer) return
      const { error } = await upsertWithExtras('customers', {
        local_id: customer.id,
        name: customer.name,
        phone: customer.phone ?? null,
        email: customer.email ?? null,
        tax_id: customer.taxId ?? null,
        points: customer.points,
        updated_at: new Date(customer.updatedAt).toISOString(),
      }, { address: customer.address ?? null, credit_terms: customer.creditTerms ?? null, credit_limit: customer.creditLimit ?? null, points_expire_at: customer.pointsExpireAt ?? null, store_credit: customer.storeCredit ?? 0 })
      if (error) throw error
      await db.customers.update(customer.id!, { syncStatus: 'synced', pendienteSincronizar: false })
    },
    quotes: async () => {
      const quote = await db.quotes.get(item.localId)
      if (!quote) return
      const { error } = await upsertWithExtras('quotes', {
        local_id: quote.id,
        customer_id: quote.customerId ?? null,
        customer_name: quote.customerName,
        customer_phone: quote.customerPhone ?? null,
        customer_address: quote.customerAddress ?? null,
        customer_tax_id: quote.customerTaxId ?? null,
        seller_name: quote.sellerName ?? null,
        created_at: new Date(quote.createdAt).toISOString(),
        items: quote.items,
        subtotal: quote.subtotal,
        discount_amount: quote.discountAmount,
        tax_amount: quote.taxAmount,
        total: quote.total,
        status: quote.status,
        sale_id: quote.saleId ?? null,
        note: quote.note ?? null,
        delivery_mode: quote.deliveryMode ?? null,
        delivery_fee: quote.deliveryFee ?? null,
        show_tax_in_pdf: quote.showTaxInPdf !== false,
        tax_rate: quote.taxRate ?? null,
        tax_mode: quote.taxMode ?? null,
        freight: quote.freight ?? null,
        cod: Boolean(quote.cod),
      }, {})
      if (error) throw error
      await db.quotes.update(quote.id!, { syncStatus: 'synced' })
    },
    returns: async () => {
      const itemReturn = await db.returns.get(item.localId)
      if (!itemReturn) return
      const { error } = await writeCloudRow('returns', {
        local_id: itemReturn.id,
        sale_id: itemReturn.saleId,
        shift_id: itemReturn.shiftId ?? null,
        cashier_name: itemReturn.cashierName ?? null,
        customer_name: itemReturn.customerName ?? null,
        customer_id: itemReturn.customerId ?? null,
        items: itemReturn.items,
        total: itemReturn.total,
        refund_method: itemReturn.refundMethod,
        reason: itemReturn.reason ?? null,
        condition: itemReturn.condition ?? null,
        destination: itemReturn.destination ?? null,
        created_at: new Date(itemReturn.createdAt).toISOString(),
        extra_data: {
          credit_kind: itemReturn.creditKind ?? null,
          refund_points: itemReturn.refundPoints ?? null,
          debt_applied: itemReturn.debtApplied ?? null,
          store_credit_added: itemReturn.storeCreditAdded ?? null,
        },
      })
      if (error) throw error
      await db.returns.update(itemReturn.id!, { syncStatus: 'synced' })
    },
    creditPayments: async () => {
      const payment = await db.creditPayments.get(item.localId)
      if (!payment) return
      const { error } = await writeCloudRow('credit_payments', {
        local_id: payment.id,
        customer_id: payment.customerId ?? null,
        customer_name: payment.customerName,
        amount: payment.amount,
        note: payment.note ?? null,
        shift_id: payment.shiftId ?? null,
        payment_method: payment.paymentMethod ?? 'cash',
        balance_before: payment.balanceBefore ?? null,
        balance_after: payment.balanceAfter ?? null,
        cashier_name: payment.cashierName ?? null,
        created_at: new Date(payment.createdAt).toISOString(),
      })
      if (error) throw error
      await db.creditPayments.update(payment.id!, { syncStatus: 'synced' })
    },
  } as const

  if (item.entity in simpleTables) {
    await simpleTables[item.entity as keyof typeof simpleTables]()
  }

  if (item.entity === 'credits') {
    const credit = await db.credits.get(item.localId)
    if (!credit) {
      await db.syncQueue.delete(itemId)
      return
    }
    const creditResult = await writeCloudRow('credits', creditPayload(credit), { onConflict: ['negocio_id,customer_name', 'customer_name'] })
    if (creditResult.error) throw creditResult.error
    await db.credits.update(credit.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId: typeof creditResult.data?.id === 'string' ? creditResult.data.id : credit.remoteId,
    })
  }

  if (item.entity === 'suppliers') {
    const supplier = await db.suppliers.get(item.localId)
    if (!supplier) {
      await db.syncQueue.delete(itemId)
      return
    }
    const { error } = await writeCloudRow('suppliers', {
      local_id: supplier.id,
      name: supplier.name,
      phone: supplier.phone ?? null,
      address: supplier.address ?? null,
      email: supplier.email ?? null,
      freight_cost: supplier.freightCost ?? 0,
      balance: supplier.balance,
      updated_at: new Date(supplier.updatedAt).toISOString(),
    })
    if (error) throw error
    await db.suppliers.update(supplier.id!, { syncStatus: 'synced' })
  }

  if (item.entity === 'purchases') {
    const purchase = await db.purchases.get(item.localId)
    if (!purchase) {
      await db.syncQueue.delete(itemId)
      return
    }
    const { error } = await writeCloudRow('purchases', {
      local_id: purchase.id,
      supplier_id: purchase.supplierId,
      supplier_name: purchase.supplierName,
      created_at: new Date(purchase.createdAt).toISOString(),
      items: purchase.items,
      subtotal: purchase.subtotal ?? 0,
      freight: purchase.freight ?? 0,
      total: purchase.total,
      payment_status: purchase.paymentStatus,
      payment_method: purchase.paymentMethod ?? null,
      payments: purchase.payments ?? null,
      initial_payment: purchase.initialPayment ?? 0,
      balance: purchase.balance,
      warehouse_name: purchase.warehouseName ?? null,
      requester_type: purchase.requesterType ?? null,
      requester_name: purchase.requesterName ?? null,
      created_by: purchase.createdBy ?? null,
      shift_id: purchase.shiftId ?? null,
    })
    if (error) throw error
    await db.purchases.update(purchase.id!, { syncStatus: 'synced' })
  }

  await db.syncQueue.delete(itemId)
}

let syncRun: Promise<SyncResult> | null = null
let forced = false

export async function syncPending(options: { shouldContinue?: () => boolean; ignoreBackoff?: boolean } = {}): Promise<SyncResult> {
  assertSignedIn()
  if (isPullingFromCloud()) {
    return { ok: true, skipped: true, pushed: 0, message: 'Descarga en curso. El envío espera a que termine.' }
  }
  if (!options.ignoreBackoff && syncBackoffActive()) {
    return {
      ok: false,
      skipped: true,
      pushed: 0,
      message: `La sincronización espera ${Math.ceil(syncBackoffRemainingMs() / 1000)} s tras un error 400 de la nube.`,
    }
  }
  if (!options.shouldContinue) forced = true
  if (!syncRun) syncRun = runSync(options.shouldContinue).finally(() => { syncRun = null; forced = false })
  return syncRun
}

async function runSync(shouldContinue?: () => boolean): Promise<SyncResult> {
  if (!isSupabaseConfigured()) {
    return {
      ok: true,
      skipped: true,
      pushed: 0,
      message: 'Supabase no está configurado. Los datos viven en este dispositivo.',
    }
  }
  if (!navigator.onLine && typeof window !== 'undefined' && !window.ferreposDesktop) {
    return {
      ok: false,
      skipped: true,
      pushed: 0,
      message: 'Sin internet. La cola de sincronización queda pendiente.',
    }
  }

  const supabase = getSupabase()
  const session = supabase ? await supabase.auth.getSession() : null
  const { ensureEmployeeCloudTicket, readEmployeeTicket } = await import('../lib/employeeCloud')
  if (!(await hasRealSupabaseAuthUser())) ensureEmployeeCloudTicket()
  await clearStaleEmployeeRlsErrors()
  if (!session?.data.session && !readEmployeeTicket()) {
    return {
      ok: false,
      skipped: true,
      pushed: 0,
      message: 'La sincronización en la nube pide una sesión de Supabase. Los datos siguen en este dispositivo.',
    }
  }

  await ensureLocalNegocio()
  const queue = await db.syncQueue.orderBy('createdAt').toArray()
  let pushed = 0

  for (const item of queue) {
    if (!item.id) continue
    if (isPullingFromCloud()) {
      return { ok: true, skipped: true, pushed, message: 'Descarga en curso. El envío espera a que termine.' }
    }
    if (shouldContinue) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (!forced && !shouldContinue()) return { ok: true, skipped: false, paused: true, pushed, message: `Sincronización en pausa mientras se usa la caja. Se enviaron ${pushed} cambios.` }
    }
    try {
      await pushQueueItem(item.id)
      pushed += 1
    } catch (error) {
      const message = formatSyncError(error)
      noteSyncFailure(error)
      await db.syncQueue.update(item.id, {
        attempts: item.attempts + 1,
        lastError: message,
      })
      return { ok: false, skipped: false, pushed, message: `Error de sincronización: ${message}` }
    }
  }

  try {
    if (isPullingFromCloud()) {
      return { ok: true, skipped: true, pushed, message: 'Descarga en curso. El envío espera a que termine.' }
    }
    const { ignoreOwnCloudWrites } = await import('./cloudNotice')
    ignoreOwnCloudWrites()
    await pushLocalSnapshot()
    await db.meta.put({ key: 'last-pull-at', value: new Date().toISOString() })
    const { pullCloudData } = await import('./cloudPull')
    const pulled = await pullCloudData()
    await db.meta.put({ key: LAST_SYNC_KEY, value: String(Date.now()) })
    const { countPendingNoticeUploads, clearCloudChanges, markCloudChanges } = await import('./cloudNotice')
    if ((await countPendingNoticeUploads()) === 0) clearCloudChanges()
    else markCloudChanges()
    noteSyncSuccess()
    return {
      ok: true,
      skipped: false,
      pushed,
      message: pulled > 0
        ? `Se enviaron ${pushed} cambios y se descargaron ${pulled} registros.`
        : pushed === 0 ? 'Nada pendiente por sincronizar.' : `Se enviaron ${pushed} cambios.`,
    }
  } catch (error) {
    noteSyncFailure(error)
    return { ok: false, skipped: false, pushed, message: `Error de sincronización: ${formatSyncError(error)}` }
  }
}

export async function syncNow(): Promise<SyncResult> {
  const pulling = currentPullRun()
  if (pulling) await pulling.catch(() => undefined)
  return syncPending({ ignoreBackoff: true })
}

export async function flushPendingSync(): Promise<void> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  if (!(await db.syncQueue.count())) return
  try {
    await syncPending({ ignoreBackoff: true })
  } catch {
    // El cierre no debe bloquearse si la nube no responde a tiempo.
  }
}

let flushTimer: number | undefined
export function flushCloudSoon(): void {
  if (typeof window === 'undefined') return
  window.clearTimeout(flushTimer)
  const wait = Math.max(350, syncBackoffRemainingMs())
  flushTimer = window.setTimeout(() => {
    if (isPullingFromCloud() || syncBackoffActive()) {
      flushCloudSoon()
      return
    }
    void syncPending().catch(() => undefined)
  }, wait)
}

async function payrollExtraMap(table: 'payroll_employees' | 'payroll_payments'): Promise<Map<number, Record<string, unknown>>> {
  const map = new Map<number, Record<string, unknown>>()
  const supabase = getSupabase()
  const negocioId = await getNegocioId()
  if (!supabase || !negocioId) return map
  const take = (rows: { local_id?: number; extra_data?: unknown }[]) => {
    for (const row of rows) {
      const localId = Number(row.local_id)
      if (localId > 0) map.set(localId, extraDataOf(row as Record<string, unknown>))
    }
  }
  if (await hasRealSupabaseAuthUser()) {
    const { data, error } = await supabase.from(table).select('local_id, extra_data').eq('negocio_id', negocioId)
    if (!error && data) take(data as { local_id?: number; extra_data?: unknown }[])
    return map
  }
  const { ensureEmployeeCloudTicket, readEmployeeTicket } = await import('../lib/employeeCloud')
  const ticket = readEmployeeTicket() ?? ensureEmployeeCloudTicket()
  if (!ticket) return map
  const rpc = await supabase.rpc('pull_negocio_rows', {
    p_table: table,
    p_identifier: ticket.identifier,
    p_password: ticket.password,
    p_pin: ticket.pin,
  })
  if (rpc.error) return map
  const data = typeof rpc.data === 'string' ? JSON.parse(rpc.data) as unknown : rpc.data
  if (Array.isArray(data)) take(data as { local_id?: number; extra_data?: unknown }[])
  return map
}

async function pushLocalSnapshot(): Promise<void> {
  const { pushStoreSettings } = await import('./cloudPull')
  await pushStoreSettings()
  const categories = await db.categories.toArray()
  for (const category of categories) {
    if (!category.id) continue
    const { error } = await writeCloudRow('categories', {
      local_id: category.id,
      name: category.name,
      updated_at: new Date(category.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const warehouses = await db.warehouses.toArray()
  for (const warehouse of warehouses) {
    if (!warehouse.id) continue
    const { error } = await writeCloudRow('warehouses', {
      local_id: warehouse.id,
      name: warehouse.name,
      address: warehouse.address ?? null,
      active: warehouse.active,
      updated_at: new Date(warehouse.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const products = await db.products.toArray()
  for (const product of products) {
    if (!product.id) continue
    const photoPath = await uploadProductPhoto(product)
    const written = await writeCloudRow('products', {
      ...productPayload(product),
      photo_path: photoPath,
      unit: product.unit ?? 'Unidad',
      size: product.size ?? null,
      size_group: product.sizeGroup ?? null,
      pack_size: product.packSize ?? 0,
      pack_price: product.packPrice ?? 0,
      pack_label: product.packLabel ?? 'Caja',
      warranty_days: product.warrantyDays ?? null,
      weight: product.weight ?? null,
      weight_unit: product.weightUnit ?? null,
    }, { onConflict: ['negocio_id,barcode', 'barcode'] })
    if (written.error) throw written.error
    await db.products.update(product.id, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId: typeof written.data?.id === 'string' ? written.data.id : product.remoteId,
    })
  }
  const stocks = await db.warehouseStocks.toArray()
  for (const stock of stocks) {
    if (!stock.id) continue
    const { error } = await writeCloudRow('warehouse_stocks', {
      local_id: stock.id,
      product_id: stock.productId,
      warehouse_id: stock.warehouseId,
      qty: stock.qty,
      updated_at: new Date(stock.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const customers = await db.customers.toArray()
  for (const customer of customers) {
    if (!customer.id) continue
    const { error } = await writeCloudRow('customers', {
      local_id: customer.id,
      name: customer.name,
      phone: customer.phone ?? null,
      address: customer.address ?? null,
      email: customer.email ?? null,
      tax_id: customer.taxId ?? null,
      points: customer.points,
      points_expire_at: customer.pointsExpireAt ?? null,
      store_credit: customer.storeCredit ?? 0,
      credit_terms: customer.creditTerms ?? null,
      credit_limit: customer.creditLimit ?? null,
      updated_at: new Date(customer.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const credits = await db.credits.toArray()
  for (const credit of credits) {
    if (!credit.id) continue
    const { error } = await writeCloudRow('credits', creditPayload(credit), { onConflict: ['negocio_id,customer_name', 'customer_name'] })
    if (error) throw error
  }
  const creditPayments = await db.creditPayments.toArray()
  for (const payment of creditPayments) {
    if (!payment.id) continue
    const { error } = await writeCloudRow('credit_payments', {
      local_id: payment.id,
      customer_id: payment.customerId ?? null,
      customer_name: payment.customerName,
      amount: payment.amount,
      note: payment.note ?? null,
      shift_id: payment.shiftId ?? null,
      payment_method: payment.paymentMethod ?? 'cash',
      balance_before: payment.balanceBefore ?? null,
      balance_after: payment.balanceAfter ?? null,
      cashier_name: payment.cashierName ?? null,
      created_at: new Date(payment.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const quotes = await db.quotes.toArray()
  for (const quote of quotes) {
    if (!quote.id) continue
    const { error } = await writeCloudRow('quotes', {
      local_id: quote.id,
      customer_id: quote.customerId ?? null,
      customer_name: quote.customerName,
      customer_phone: quote.customerPhone ?? null,
      customer_address: quote.customerAddress ?? null,
      customer_tax_id: quote.customerTaxId ?? null,
      seller_name: quote.sellerName ?? null,
      created_at: new Date(quote.createdAt).toISOString(),
      items: quote.items,
      subtotal: quote.subtotal,
      discount_amount: quote.discountAmount,
      tax_amount: quote.taxAmount,
      tax_rate: quote.taxRate ?? null,
      tax_mode: quote.taxMode ?? null,
      total: quote.total,
      status: quote.status,
      sale_id: quote.saleId ?? null,
      note: quote.note ?? null,
      delivery_mode: quote.deliveryMode ?? null,
      delivery_fee: quote.deliveryFee ?? null,
      freight: quote.freight ?? null,
      show_tax_in_pdf: quote.showTaxInPdf !== false,
      cod: Boolean(quote.cod),
    })
    if (error) throw error
  }
  const returns = await db.returns.toArray()
  for (const itemReturn of returns) {
    if (!itemReturn.id) continue
    const { error } = await writeCloudRow('returns', {
      local_id: itemReturn.id,
      sale_id: itemReturn.saleId,
      shift_id: itemReturn.shiftId ?? null,
      cashier_name: itemReturn.cashierName ?? null,
      customer_name: itemReturn.customerName ?? null,
      customer_id: itemReturn.customerId ?? null,
      items: itemReturn.items,
      total: itemReturn.total,
      refund_method: itemReturn.refundMethod,
      reason: itemReturn.reason ?? null,
      condition: itemReturn.condition ?? null,
      destination: itemReturn.destination ?? null,
      created_at: new Date(itemReturn.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const suppliers = await db.suppliers.toArray()
  for (const supplier of suppliers) {
    if (!supplier.id) continue
    const { error } = await writeCloudRow('suppliers', {
      local_id: supplier.id,
      name: supplier.name,
      phone: supplier.phone ?? null,
      address: supplier.address ?? null,
      email: supplier.email ?? null,
      freight_cost: supplier.freightCost ?? 0,
      balance: supplier.balance,
      updated_at: new Date(supplier.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const sales = await db.sales.toArray()
  for (const sale of sales) {
    if (!sale.id || sale.syncStatus === 'pending') continue
    const written = await writeSaleCloud(salePayload(sale))
    if (written.error) throw written.error
    if (sale.id && typeof written.data?.id === 'string') {
      await db.sales.update(sale.id, { remoteId: written.data.id, uid: sale.uid || written.data.id })
    }
  }
  const shifts = await db.shifts.toArray()
  for (const shift of shifts) {
    if (!shift.id) continue
    const { error } = await writeCloudRow('shifts', {
      local_id: shift.id,
      user_id: shift.userId ?? null,
      status: shift.status,
      opened_at: new Date(shift.openedAt).toISOString(),
      closed_at: shift.closedAt ? new Date(shift.closedAt).toISOString() : null,
      opening_amount: shift.openingAmount,
      cashier: shift.cashier,
      opened_by: shift.openedBy ?? null,
      closed_by: shift.closedBy ?? null,
      counted_cash: shift.countedCash ?? null,
      expected_cash: shift.expectedCash ?? null,
      difference: shift.difference ?? null,
      cash_sales: shift.cashSales ?? 0,
      card_sales: shift.cardSales ?? 0,
      transfer_sales: shift.transferSales ?? 0,
      credit_sales: shift.creditSales ?? 0,
      customer_payments: shift.customerPayments ?? 0,
      cash_in_total: shift.cashInTotal ?? 0,
      expenses_total: shift.expensesTotal ?? 0,
      returns_total: shift.returnsTotal ?? 0,
      sales_count: shift.salesCount ?? 0,
      close_mode: shift.closeMode ?? null,
      withdrawn_amount: shift.withdrawnAmount ?? null,
      left_for_next: shift.leftForNext ?? null,
      note: shift.note ?? null,
      extra_data: {
        handover_expected: shift.handoverExpected ?? null,
        handover_shortage: shift.handoverShortage ?? null,
        handover_reason: shift.handoverReason ?? null,
      },
    })
    if (error) throw error
    await db.shifts.update(shift.id, { syncStatus: 'synced' })
  }
  const movements = await db.cashMovements.toArray()
  for (const movement of movements) {
    if (!movement.id) continue
    const { error } = await writeCloudRow('cash_movements', {
      local_id: movement.id,
      shift_id: movement.shiftId,
      kind: movement.kind ?? 'out',
      amount: movement.amount,
      concept: movement.concept,
      category: movement.category ?? null,
      payee: movement.payee ?? null,
      payment_method: movement.paymentMethod ?? null,
      receipt: movement.receipt ?? null,
      registered_by: movement.registeredBy ?? null,
      created_at: new Date(movement.createdAt).toISOString(),
    })
    if (error) throw error
    await db.cashMovements.update(movement.id, { syncStatus: 'synced' })
  }
  const purchases = await db.purchases.toArray()
  for (const purchase of purchases) {
    if (!purchase.id) continue
    const { error } = await writeCloudRow('purchases', {
      local_id: purchase.id,
      supplier_id: purchase.supplierId,
      supplier_name: purchase.supplierName,
      created_at: new Date(purchase.createdAt).toISOString(),
      items: purchase.items,
      subtotal: purchase.subtotal ?? 0,
      freight: purchase.freight ?? 0,
      total: purchase.total,
      payment_status: purchase.paymentStatus,
      payment_method: purchase.paymentMethod ?? null,
      payments: purchase.payments ?? null,
      initial_payment: purchase.initialPayment ?? 0,
      balance: purchase.balance,
      warehouse_name: purchase.warehouseName ?? null,
      requester_type: purchase.requesterType ?? null,
      requester_name: purchase.requesterName ?? null,
      created_by: purchase.createdBy ?? null,
      shift_id: purchase.shiftId ?? null,
    })
    if (error) throw error
    await db.purchases.update(purchase.id, { syncStatus: 'synced' })
  }
  const stockMoves = await db.stockMoves.toArray()
  for (const move of stockMoves) {
    if (!move.id) continue
    const { error } = await writeCloudRow('stock_moves', {
      local_id: move.id,
      product_id: move.productId,
      product_name: move.productName,
      type: move.type,
      qty: move.qty,
      reason: move.reason,
      created_at: new Date(move.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const roles = await db.roles.toArray()
  for (const role of roles) {
    if (!role.id) continue
    const { error } = await writeCloudRow('roles', {
      local_id: role.id,
      name: role.name,
      permissions: role.permissions,
      updated_at: new Date(role.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const partners = await db.partners.toArray()
  for (const partner of partners) {
    if (!partner.id) continue
    const { error } = await writeCloudRow('partners', {
      local_id: partner.id,
      name: partner.name,
      percent: partner.percent,
      reinvest: Boolean(partner.reinvest),
      active: partner.active,
      updated_at: new Date(partner.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const capitalMoves = await db.capitalMoves.toArray()
  for (const move of capitalMoves) {
    if (!move.id) continue
    const { error } = await writeCloudRow('capital_moves', {
      local_id: move.id,
      partner_id: move.partnerId,
      partner_name: move.partnerName,
      amount: move.amount,
      kind: move.kind ?? null,
      purpose: move.purpose ?? null,
      note: move.note ?? null,
      period_from: move.periodFrom ?? null,
      period_to: move.periodTo ?? null,
      created_at: new Date(move.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const payrollEmployees = await db.payrollEmployees.toArray()
  const remoteEmployees = await payrollExtraMap('payroll_employees')
  for (const employee of payrollEmployees) {
    if (!employee.id) continue
    const remote = remoteEmployees.get(employee.id) ?? {}
    const { error } = await writeCloudRow('payroll_employees', {
      local_id: employee.id,
      user_id: employee.userId ?? null,
      user_name: employee.userName,
      position: employee.position ?? null,
      phone: employee.phone ?? null,
      email: employee.email ?? null,
      salary: employee.salary,
      frequency: employee.frequency,
      weekday: employee.weekday,
      pay_day: employee.payDay,
      second_pay_day: employee.secondPayDay,
      hire_date: employee.hireDate,
      start_date: employee.startDate,
      vacation_enabled: employee.vacationEnabled,
      vacation_days: employee.vacationDays,
      sales_bonus_enabled: employee.salesBonusEnabled,
      sales_bonus_mode: employee.salesBonusMode,
      sales_bonus_value: employee.salesBonusValue,
      sales_goal: employee.salesGoal,
      overtime_enabled: employee.overtimeEnabled,
      overtime_rate: employee.overtimeRate,
      active: employee.active,
      updated_at: new Date(employee.updatedAt).toISOString(),
      extra_data: {
        vacation_rule: employee.vacationRule ?? remote.vacation_rule ?? null,
        vacation_every: employee.vacationEvery ?? remote.vacation_every ?? null,
        vacation_earn: employee.vacationEarn ?? remote.vacation_earn ?? null,
        sales_bonus_payout: employee.salesBonusPayout ?? remote.sales_bonus_payout ?? null,
        sales_bonus_date: employee.salesBonusDate ?? remote.sales_bonus_date ?? null,
      },
    })
    if (error) throw error
  }
  const payrollPayments = await db.payrollPayments.toArray()
  const remotePayments = await payrollExtraMap('payroll_payments')
  for (const payment of payrollPayments) {
    if (!payment.id) continue
    const remote = remotePayments.get(payment.id) ?? {}
    const { error } = await writeCloudRow('payroll_payments', {
      local_id: payment.id,
      kind: payment.kind,
      employee_id: payment.employeeId ?? null,
      user_id: payment.userId ?? null,
      partner_id: payment.partnerId ?? null,
      name: payment.name,
      position: payment.position ?? null,
      frequency: payment.frequency ?? null,
      pay_date: payment.payDate,
      period_from: payment.periodFrom,
      period_to: payment.periodTo,
      base: payment.base,
      sales_total: payment.salesTotal ?? null,
      sales_bonus: payment.salesBonus,
      overtime_hours: payment.overtimeHours ?? null,
      overtime_bonus: payment.overtimeBonus,
      extra_bonus: payment.extraBonus,
      deductions: payment.deductions,
      total: payment.total,
      method: payment.method,
      note: payment.note ?? null,
      reinvested: Boolean(payment.reinvested),
      paid_by: payment.paidBy,
      created_at: new Date(payment.createdAt).toISOString(),
      extra_data: {
        received_at: payment.receivedAt ?? remote.received_at ?? null,
        received_by: payment.receivedBy ?? remote.received_by ?? null,
      },
    })
    if (error) throw error
  }
  const leaveRequests = await db.leaveRequests.toArray()
  for (const request of leaveRequests) {
    if (!request.id) continue
    const { error } = await writeCloudRow('leave_requests', {
      local_id: request.id,
      user_id: request.userId ?? null,
      employee_id: request.employeeId ?? null,
      user_name: request.userName,
      kind: request.kind,
      date_from: request.from,
      date_to: request.to,
      days: request.days,
      reason: request.reason,
      status: request.status,
      reviewed_by: request.reviewedBy ?? null,
      reviewed_at: request.reviewedAt ? new Date(request.reviewedAt).toISOString() : null,
      review_note: request.reviewNote ?? null,
      created_at: new Date(request.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const supplierPayments = await db.supplierPayments.toArray()
  for (const payment of supplierPayments) {
    if (!payment.id) continue
    const { error } = await writeCloudRow('supplier_payments', {
      local_id: payment.id,
      supplier_id: payment.supplierId,
      supplier_name: payment.supplierName,
      amount: payment.amount,
      balance_after: payment.balanceAfter,
      payment_method: payment.paymentMethod ?? null,
      note: payment.note ?? null,
      paid_by: payment.paidBy ?? null,
      shift_id: payment.shiftId ?? null,
      created_at: new Date(payment.createdAt).toISOString(),
    })
    if (error) throw error
  }
  const combos = await db.combos.toArray()
  for (const combo of combos) {
    if (!combo.id) continue
    const { error } = await writeCloudRow('combos', {
      local_id: combo.id,
      name: combo.name,
      items: combo.items,
      price: combo.price,
      kind: combo.kind ?? 'combo',
      discount_type: combo.discountType ?? null,
      discount_percent: combo.discountPercent ?? null,
      starts_at: combo.startsAt,
      ends_at: combo.endsAt,
      active: combo.active,
      updated_at: new Date(combo.updatedAt).toISOString(),
    })
    if (error) throw error
  }
  const warranties = await db.warranties.toArray()
  for (const warranty of warranties) {
    if (!warranty.id) continue
    const { error } = await writeCloudRow('warranties', {
      local_id: warranty.id,
      sale_id: warranty.saleId,
      product_name: warranty.productName,
      customer_name: warranty.customerName ?? null,
      status: warranty.status,
      note: warranty.issue,
      created_at: new Date(warranty.createdAt).toISOString(),
      updated_at: new Date(warranty.updatedAt).toISOString(),
      extra_data: {
        product_id: warranty.productId,
        product_name: warranty.productName,
        qty: warranty.qty,
        issue: warranty.issue,
        expires_at: warranty.expiresAt,
        resolution: warranty.resolution ?? null,
        created_by: warranty.createdBy ?? null,
      },
    })
    if (error) throw error
  }
  const campaigns = await db.campaigns.toArray()
  for (const campaign of campaigns) {
    if (!campaign.id) continue
    const { error } = await writeCloudRow('campaigns', {
      local_id: campaign.id,
      title: campaign.title,
      body: campaign.body,
      coupon_code: campaign.couponCode ?? null,
      discount_mode: campaign.discountMode,
      discount_value: campaign.discountValue,
      starts_at: campaign.startsAt,
      ends_at: campaign.endsAt,
      active: campaign.active,
      audience: campaign.audience,
      customer_ids: campaign.customerIds,
      updated_at: new Date(campaign.updatedAt).toISOString(),
      extra_data: {
        store_name: campaign.storeName,
        show_logo: campaign.showLogo,
        created_at: campaign.createdAt,
      },
    })
    if (error) throw error
  }
  const pickups = await db.deliveryPickups.toArray()
  for (const pickup of pickups) {
    if (!pickup.id) continue
    const { error } = await writeCloudRow('delivery_pickups', {
      local_id: pickup.id,
      sale_id: pickup.saleId,
      customer_name: pickup.productName,
      status: 'delivered',
      created_at: new Date(pickup.createdAt).toISOString(),
      extra_data: {
        product_id: pickup.productId,
        product_name: pickup.productName,
        qty: pickup.qty,
        received_by: pickup.receivedBy ?? null,
        delivered_by: pickup.deliveredBy ?? null,
      },
    })
    if (error) throw error
  }
  if (await hasRealSupabaseAuthUser()) {
    const users = (await db.users.toArray()).filter((user) => Boolean(user.id))
    for (let index = 0; index < users.length; index += 3) {
      const batch = users.slice(index, index + 3)
      await pushUserProfilesBatch(batch)
    }
  }
}

export async function pendingSyncCount(): Promise<number> {
  return db.syncQueue.count()
}

function cloudNetworkError(error: unknown): Error {
  const message = formatSyncError(error)
  if (/57014|statement timeout|Failed to fetch|NetworkError|fetch failed|timeout/i.test(message)) {
    return new Error('No se pudo guardar en la nube por un error de red o tiempo de espera. Revisa internet e inténtalo de nuevo.')
  }
  return new Error(message)
}

async function writeUserProfile(user: AppUser, extras: Record<string, unknown> = {}): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) throw new Error('Supabase no está configurado.')
  const payload = { ...userPayload(user, extras) } as Record<string, unknown>
  delete payload.password_hash
  delete payload.password_salt
  delete payload.pin_hash
  delete payload.pin_salt
  if (await hasRealSupabaseAuthUser()) {
    const rpc = await supabase.rpc('push_user_profile', { p_row: payload })
    if (!rpc.error) return
    if (rpc.error.code !== 'PGRST202' && !/could not find the function/i.test(rpc.error.message ?? '')) {
      throw cloudNetworkError(rpc.error)
    }
  }
  const { error } = await writeCloudRow('users', payload)
  if (error) throw cloudNetworkError(error)
}

async function pushUserSecretsNow(user: AppUser, secrets?: { password?: string | null; pin?: string | null }): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !user.id) return
  const session = await supabase.auth.getSession()
  if (!session.data.session?.user.email) return
  const password = secrets?.password?.trim() || (user.pendienteSecretos ? user.tempPassword : '') || ''
  const pin = secrets?.pin?.trim() || (user.pendienteSecretos ? user.accessPin : '') || ''
  if (!password && !pin && secrets === undefined && !user.pendienteSecretos) return
  const { setUserLoginSecrets } = await import('../lib/cloudAuth')
  const remote = await setUserLoginSecrets({
    username: user.username,
    email: user.email,
    localId: user.id,
    password: password || null,
    pin: pin || null,
    pinLength: user.pinLength ?? (pin.length === 6 ? 6 : pin ? 4 : null),
    debeCambiarPassword: false,
  }).catch((error: unknown) => {
    throw cloudNetworkError(error)
  })
  const remotePasswordHash = typeof remote.password_hash === 'string' ? remote.password_hash : ''
  const remotePinHash = typeof remote.pin_hash === 'string' ? remote.pin_hash : ''
  if (password && (!isBcryptHash(remotePasswordHash) || !(await verifyPin(password, 'bcrypt', remotePasswordHash)))) {
    throw new Error('La nube no confirmó la contraseña nueva del empleado.')
  }
  if (pin && (!isBcryptHash(remotePinHash) || !(await verifyPin(pin, 'bcrypt', remotePinHash)))) {
    throw new Error('La nube no confirmó el PIN nuevo del empleado.')
  }
  await db.users.update(user.id, {
    ...(remotePasswordHash ? { passwordHash: remotePasswordHash, passwordSalt: 'bcrypt' } : {}),
    ...(remotePinHash ? { pinHash: remotePinHash, pinSalt: 'bcrypt' } : {}),
    debeCambiarPassword: false,
    tempPassword: user.tempPassword,
    pendienteSecretos: false,
  })
}

async function pushUserProfilesBatch(users: AppUser[]): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !users.length) return
  if (await hasRealSupabaseAuthUser()) {
    const rpc = await supabase.rpc('push_user_profiles', { p_rows: users.map((user) => userPayload(user)) })
    if (!rpc.error) {
      for (const user of users) {
        if (!user.id) continue
        if (user.pendienteSecretos) await pushUserRowNow(user.id)
        else await db.users.update(user.id, { syncStatus: 'synced', pendienteSincronizar: false })
      }
      return
    }
    if (rpc.error.code !== 'PGRST202' && !/could not find the function/i.test(rpc.error.message ?? '')) {
      throw cloudNetworkError(rpc.error)
    }
  }
  for (const user of users) {
    if (!user.id) continue
    await pushUserRowNow(user.id)
  }
}

export async function pushUserRowNow(userId: number, secrets?: { password?: string | null; pin?: string | null }): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !isSupabaseConfigured()) return
  const user = await db.users.get(userId)
  if (!user?.id) throw new Error('No se encontró el usuario para subirlo a la nube.')
  const { holdUserCredentials, releaseUserCredentials } = await import('./credentialLock')
  holdUserCredentials(user.id)
  const { ignoreOwnCloudWrites } = await import('./cloudNotice')
  ignoreOwnCloudWrites()
  const adminSession = await hasRealSupabaseAuthUser()
  const savingSecrets = Boolean(secrets?.password?.trim() || secrets?.pin?.trim() || user.pendienteSecretos)
  try {
    if (adminSession && savingSecrets) {
      try {
        await pushUserSecretsNow(user, secrets)
      } catch (error) {
        const message = error instanceof Error ? error.message : ''
        if (!/no encontramos ese usuario/i.test(message)) throw error
        await writeUserProfile(user)
        const created = await db.users.get(user.id)
        if (created) await pushUserSecretsNow(created, secrets)
      }
    }
    await writeUserProfile(user)
    await db.users.update(user.id, { syncStatus: 'synced', pendienteSincronizar: false, pendienteSecretos: false })
    const queued = await db.syncQueue.where('entity').equals('users').filter((item) => item.localId === user.id).toArray()
    await db.syncQueue.bulkDelete(queued.map((item) => item.id!).filter(Boolean))
  } finally {
    releaseUserCredentials(user.id)
  }
}

export async function pushNewAdminProfile(userId: number): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !isSupabaseConfigured()) return
  const user = await db.users.get(userId)
  if (!user) throw new Error('No se encontró el administrador recién creado.')
  const { error } = await upsertWithExtras('users', userPayload(user, { primary_admin: true }), {})
  if (error) throw new Error(formatSyncError(error))
  const { pushStoreSettings } = await import('./cloudPull')
  await pushStoreSettings().catch(() => undefined)
  await db.users.update(userId, { syncStatus: 'synced', pendienteSincronizar: false })
  const queued = await db.syncQueue.where('entity').equals('users').filter((item) => item.localId === userId).toArray()
  await db.syncQueue.bulkDelete(queued.map((item) => item.id!).filter(Boolean))
}
