import { db } from './database'
import { assertSignedIn } from '../lib/access'
import { ensureLocalNegocio, getNegocioId } from '../lib/negocio'
import { getSupabase, isSupabaseConfigured } from '../lib/supabase'
import type { CreditAccount, Product, Sale } from '../types'

export interface SyncResult {
  ok: boolean
  skipped: boolean
  pushed: number
  message: string
  paused?: boolean
}

const LAST_SYNC_KEY = 'last-sync-at'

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
    total: sale.total,
    payment_method: sale.paymentMethod,
    amount_paid: sale.amountPaid,
    change: sale.change,
    customer_name: sale.customerName ?? null,
    customer_phone: sale.customerPhone ?? null,
    customer_id: sale.customerId ?? null,
    cashier_id: sale.cashierId ?? null,
    cashier_name: sale.cashierName ?? null,
    points_redeemed: sale.pointsRedeemed ?? 0,
    points_discount: sale.pointsDiscount ?? 0,
    points_earned: sale.pointsEarned ?? 0,
    tax_rate: sale.taxRate ?? 0,
    tax_mode: sale.taxMode ?? 'additional',
    tax_amount: sale.taxAmount ?? 0,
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
  return 'Error de sincronización'
}

async function withTenant(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  const negocioId = await getNegocioId()
  return negocioId ? { ...payload, negocio_id: negocioId, pendiente_sincronizar: false, updated_at: payload.updated_at ?? new Date().toISOString() } : payload
}

async function upsertWithExtras(table: string, base: Record<string, unknown>, extras: Record<string, unknown>) {
  const supabase = getSupabase()!
  const stamped = await withTenant({ ...base, ...extras })
  const first = await supabase.from(table).upsert(stamped, { onConflict: 'negocio_id,local_id' })
  if (!first.error) return first
  const retry = await supabase.from(table).upsert(stamped, { onConflict: 'local_id' })
  if (!retry.error) return retry
  if (first.error.code === 'PGRST204' || first.error.code === '42703' || retry.error.code === 'PGRST204' || retry.error.code === '42703') {
    const withoutStamp = { ...stamped }
    delete withoutStamp.updated_at
    delete withoutStamp.pendiente_sincronizar
    const third = await supabase.from(table).upsert(withoutStamp, { onConflict: 'negocio_id,local_id' })
    if (!third.error) return third
    const fourth = await supabase.from(table).upsert(withoutStamp, { onConflict: 'local_id' })
    if (!fourth.error) return fourth
    return fourth.error ? fourth : third
  }
  return retry.error ? retry : first
}

async function patchOptional(table: string, key: string, value: unknown, patch: Record<string, unknown>) {
  const { error } = await getSupabase()!.from(table).update(patch).eq(key, value)
  if (error && error.code !== 'PGRST204' && error.code !== '42703') throw error
}

async function uploadProductPhoto(product: Product): Promise<string | null> {
  const supabase = getSupabase()
  if (!supabase || !product.photo || !product.id) return null
  const negocioId = await getNegocioId()
  const path = `${negocioId || 'local'}/products/${product.barcode || product.id}.webp`
  const { error } = await supabase.storage.from('product-photos').upload(path, product.photo, {
    upsert: true,
    contentType: product.photo.type || 'image/webp',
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
      const negocioId = await getNegocioId()
      let query = supabase.from(item.entity).delete().eq('local_id', item.localId)
      if (negocioId) query = query.eq('negocio_id', negocioId)
      const { error } = await query
      if (error) throw error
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
    const { stock: _stock, ...catalogFields } = productPayload(product)
    const catalog = { ...catalogFields, photo_path: photoPath, unit: product.unit ?? 'Unidad', weight: product.weight ?? null, weight_unit: product.weightUnit ?? null }
    const base = await withTenant(catalog)
    const negocioId = await getNegocioId()
    const remote = negocioId
      ? await supabase.from('products').select('id, stock').eq('negocio_id', negocioId).eq('barcode', product.barcode).maybeSingle()
      : await supabase.from('products').select('id, stock').eq('barcode', product.barcode).maybeSingle()
    const remoteStock = remote.data?.stock == null ? undefined : Number(remote.data.stock)
    const lastStock = product.remoteStock ?? remoteStock
    const delta = lastStock == null ? 0 : product.stock - lastStock
    const insertPayload = { ...base, stock: product.stock }
    let result = remote.data
      ? await supabase.from('products').update({ ...base, updated_at: new Date(product.updatedAt).toISOString() }).eq('id', remote.data.id).select('id, stock').maybeSingle()
      : await supabase.from('products').upsert(insertPayload, { onConflict: 'negocio_id,barcode' }).select('id, stock').maybeSingle()
    if (result.error) {
      result = await supabase.from('products').upsert({ ...base, stock: product.stock, unit: product.unit ?? 'Unidad' }, { onConflict: 'barcode' }).select('id, stock').maybeSingle()
    }
    if (result.error && (result.error.code === 'PGRST204' || result.error.code === '42703')) {
      result = await supabase.from('products').upsert(productPayload(product), { onConflict: 'barcode' }).select('id, stock').maybeSingle()
    }
    const { data, error } = result
    if (error) throw error
    if (remote.data && delta !== 0) {
      const applied = await supabase.rpc('apply_stock_delta', { p_negocio: negocioId, p_barcode: product.barcode, p_delta: delta })
      if (applied.error && applied.error.code !== 'PGRST202' && !/could not find the function/i.test(applied.error.message)) {
        await supabase.from('products').update({ stock: product.stock }).eq('id', remote.data.id)
      }
    }
    await patchOptional('products', 'barcode', product.barcode, { size: product.size ?? null, size_group: product.sizeGroup ?? null })
    const nextRemote = await supabase.from('products').select('stock').eq('id', data?.id ?? remote.data?.id).maybeSingle()
    await db.products.update(product.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId: data?.id ?? product.remoteId,
      remoteStock: nextRemote.data?.stock == null ? product.stock : Number(nextRemote.data.stock),
    })
  }

  if (item.entity === 'sales') {
    const sale = await db.sales.get(item.localId)
    if (!sale) {
      await db.syncQueue.delete(itemId)
      return
    }
    const base = await withTenant(salePayload(sale))
    let result = await supabase
      .from('sales')
      .upsert({ ...base, credit_plan: sale.creditPlan ?? null, freight: sale.freight ?? null }, { onConflict: 'negocio_id,local_id' })
      .select('id')
      .maybeSingle()
    if (result.error) {
      result = await supabase.from('sales').upsert({ ...base, credit_plan: sale.creditPlan ?? null, freight: sale.freight ?? null }, { onConflict: 'local_id' }).select('id').maybeSingle()
    }
    if (result.error && (result.error.code === 'PGRST204' || result.error.code === '42703')) {
      result = await supabase.from('sales').upsert(salePayload(sale), { onConflict: 'local_id' }).select('id').maybeSingle()
    }
    const { data, error } = result
    if (error) throw error
    if (sale.cod) await patchOptional('sales', 'local_id', sale.id, { cod: sale.cod })
    if (sale.deliveryStatus) await patchOptional('sales', 'local_id', sale.id, { delivery_status: sale.deliveryStatus })
    await db.sales.update(sale.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId: data?.id ?? sale.remoteId,
    })
  }

  const simpleTables = {
    users: async () => {
      const user = await db.users.get(item.localId)
      if (!user) return
      const { error } = await upsertWithExtras('users', {
        local_id: user.id,
        name: user.name,
        username: user.username,
        role: user.role,
        permissions: user.permissions,
        active: user.active,
        created_at: new Date(user.createdAt).toISOString(),
      }, {
        phone: user.phone ?? null,
        address: user.address ?? null,
        email: user.email ?? null,
        email_notifications: Boolean(user.emailNotifications),
        pin_salt: user.pinSalt || null,
        pin_hash: user.pinHash || null,
        pin_length: user.pinLength ?? null,
        debe_cambiar_password: Boolean(user.debeCambiarPassword),
      })
      if (error) throw error
      await db.users.update(user.id!, { syncStatus: 'synced', pendienteSincronizar: false })
    },
    partners: async () => {
      const partner = await db.partners.get(item.localId)
      if (!partner) return
      const { error } = await supabase.from('partners').upsert(await withTenant({
        local_id: partner.id,
        name: partner.name,
        percent: partner.percent,
        active: partner.active,
        updated_at: new Date(partner.updatedAt).toISOString(),
      }), { onConflict: 'local_id' })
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
      }, { address: customer.address ?? null, credit_terms: customer.creditTerms ?? null, credit_limit: customer.creditLimit ?? null })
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
        created_at: new Date(quote.createdAt).toISOString(),
        items: quote.items,
        subtotal: quote.subtotal,
        tax_amount: quote.taxAmount,
        total: quote.total,
        status: quote.status,
        sale_id: quote.saleId ?? null,
        note: quote.note ?? null,
      }, {
        delivery_mode: quote.deliveryMode ?? null,
        delivery_fee: quote.deliveryFee ?? null,
        show_tax_in_pdf: quote.showTaxInPdf !== false,
        tax_rate: quote.taxRate ?? null,
        tax_mode: quote.taxMode ?? null,
        freight: quote.freight ?? null,
      })
      if (error) throw error
      if (quote.cod) await patchOptional('quotes', 'local_id', quote.id, { cod: true })
      await db.quotes.update(quote.id!, { syncStatus: 'synced' })
    },
    returns: async () => {
      const itemReturn = await db.returns.get(item.localId)
      if (!itemReturn) return
      const { error } = await supabase.from('returns').upsert(await withTenant({
        local_id: itemReturn.id,
        sale_id: itemReturn.saleId,
        shift_id: itemReturn.shiftId ?? null,
        cashier_name: itemReturn.cashierName ?? null,
        customer_name: itemReturn.customerName ?? null,
        items: itemReturn.items,
        total: itemReturn.total,
        refund_method: itemReturn.refundMethod,
        reason: itemReturn.reason ?? null,
        created_at: new Date(itemReturn.createdAt).toISOString(),
      }), { onConflict: 'local_id' })
      if (error) throw error
      await db.returns.update(itemReturn.id!, { syncStatus: 'synced' })
    },
    creditPayments: async () => {
      const payment = await db.creditPayments.get(item.localId)
      if (!payment) return
      const { error } = await supabase.from('credit_payments').upsert(await withTenant({
        local_id: payment.id,
        customer_id: payment.customerId ?? null,
        customer_name: payment.customerName,
        amount: payment.amount,
        note: payment.note ?? null,
        shift_id: payment.shiftId ?? null,
        payment_method: payment.paymentMethod ?? 'cash',
        created_at: new Date(payment.createdAt).toISOString(),
      }), { onConflict: 'local_id' })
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
    let creditResult = await supabase
      .from('credits')
      .upsert(await withTenant(creditPayload(credit)), { onConflict: 'negocio_id,customer_name' })
      .select('id')
      .maybeSingle()
    if (creditResult.error) {
      creditResult = await supabase
        .from('credits')
        .upsert(await withTenant(creditPayload(credit)), { onConflict: 'customer_name' })
        .select('id')
        .maybeSingle()
    }
    const { data, error } = creditResult
    if (error) throw error
    await db.credits.update(credit.id!, {
      syncStatus: 'synced',
      pendienteSincronizar: false,
      remoteId: data?.id ?? credit.remoteId,
    })
  }

  await db.syncQueue.delete(itemId)
}

let syncRun: Promise<SyncResult> | null = null
let forced = false

export async function syncPending(options: { shouldContinue?: () => boolean } = {}): Promise<SyncResult> {
  assertSignedIn()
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
  if (!navigator.onLine) {
    return {
      ok: false,
      skipped: true,
      pushed: 0,
      message: 'Sin internet. La cola de sincronización queda pendiente.',
    }
  }

  const supabase = getSupabase()
  const session = supabase ? await supabase.auth.getSession() : null
  if (!session?.data.session) {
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
    if (shouldContinue) {
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (!forced && !shouldContinue()) return { ok: true, skipped: false, paused: true, pushed, message: `Sincronización en pausa mientras se usa la caja. Se enviaron ${pushed} cambios.` }
    }
    try {
      await pushQueueItem(item.id)
      pushed += 1
    } catch (error) {
      const message = formatSyncError(error)
      await db.syncQueue.update(item.id, {
        attempts: item.attempts + 1,
        lastError: message,
      })
      return { ok: false, skipped: false, pushed, message: `Error de sincronización: ${message}` }
    }
  }

  await db.meta.put({ key: LAST_SYNC_KEY, value: String(Date.now()) })
  return {
    ok: true,
    skipped: false,
    pushed,
    message: pushed === 0 ? 'Nada pendiente por sincronizar.' : `Se enviaron ${pushed} cambios.`,
  }
}

export async function pendingSyncCount(): Promise<number> {
  return db.syncQueue.count()
}

export async function pushNewAdminProfile(userId: number): Promise<void> {
  const supabase = getSupabase()
  if (!supabase || !isSupabaseConfigured()) return
  const user = await db.users.get(userId)
  if (!user) throw new Error('No se encontró el administrador recién creado.')
  const { error } = await upsertWithExtras('users', {
    local_id: user.id,
    name: user.name,
    username: user.username,
    role: user.role,
    permissions: user.permissions,
    active: user.active,
    created_at: new Date(user.createdAt).toISOString(),
  }, {
    phone: user.phone ?? null,
    address: user.address ?? null,
    email: user.email ?? null,
    email_notifications: Boolean(user.emailNotifications),
    pin_salt: user.pinSalt || null,
    pin_hash: user.pinHash || null,
    pin_length: user.pinLength ?? null,
    debe_cambiar_password: Boolean(user.debeCambiarPassword),
    primary_admin: true,
  })
  if (error) throw new Error(formatSyncError(error))
  await db.users.update(userId, { syncStatus: 'synced', pendienteSincronizar: false })
  const queued = await db.syncQueue.where('entity').equals('users').filter((item) => item.localId === userId).toArray()
  await db.syncQueue.bulkDelete(queued.map((item) => item.id!).filter(Boolean))
}
