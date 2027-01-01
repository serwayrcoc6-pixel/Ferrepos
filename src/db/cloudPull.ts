import { getSupabase } from '../lib/supabase'
import { adminPermissions, PERMISSIONS_VERSION } from '../lib/auth'
import type { AppSettings, AppUser, CreditAccount, CreditPayment, Customer, Partner, Product, Quote, Sale, SaleReturn, Supplier } from '../types'
import { ensureCatalog } from './catalog'
import { db, DEFAULT_SETTINGS, getSettings } from './database'
import { ensureLocalNegocio, getNegocioId, resolveRemoteNegocio, setNegocioId } from '../lib/negocio'
import { extraDataOf } from './cloudColumns'
import { writeCloudRow } from './cloudWrite'

type Row = Record<string, unknown>

function num(value: unknown, fallback = 0): number {
  const next = Number(value)
  return Number.isFinite(next) ? next : fallback
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function stamp(value: unknown, fallback = Date.now()): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value)
    if (Number.isFinite(parsed)) return parsed
  }
  return fallback
}

async function mergedStock(productId: number, remoteStock: number): Promise<number> {
  const pendingSales = await db.sales.filter((sale) => sale.syncStatus === 'pending' || Boolean(sale.pendienteSincronizar)).toArray()
  let delta = 0
  for (const sale of pendingSales) {
    for (const line of sale.items) {
      if (line.productId === productId) delta -= line.qty
    }
  }
  return Math.max(0, remoteStock + delta)
}

async function fetchTable(table: string): Promise<Row[]> {
  const supabase = getSupabase()
  if (!supabase) return []
  let negocioId = await getNegocioId()
  if (!negocioId) {
    negocioId = await resolveRemoteNegocio()
    if (negocioId) await setNegocioId(negocioId)
  }
  if (negocioId) {
    const filtered = await supabase.from(table).select('*').eq('negocio_id', negocioId)
    if (!filtered.error) {
      return ((filtered.data ?? []) as Row[]).filter((row) => !row.negocio_id || text(row.negocio_id) === negocioId)
    }
    if (filtered.error.code !== 'PGRST204' && filtered.error.code !== '42703') return []
  }
  const { data, error } = await supabase.from(table).select('*')
  if (error) return []
  const rows = (data ?? []) as Row[]
  if (!negocioId) return rows
  return rows.filter((row) => !row.negocio_id || text(row.negocio_id) === negocioId)
}

export async function upsertCloudUser(row: Row): Promise<AppUser | undefined> {
  const localId = num(row.local_id, 0) || undefined
  const username = text(row.username).toLowerCase()
  if (!username) return undefined
  const email = text(row.email).toLowerCase()
  const existing = (email ? await db.users.filter((user) => (user.email ?? '').toLowerCase() === email).first() : undefined)
    ?? (localId ? await db.users.get(localId) : undefined)
    ?? await db.users.where('username').equals(username).first()
  const role = text(row.role) === 'admin' ? 'admin' : 'employee'
  const extra = extraDataOf(row)
  const remotePinHash = text(row.pin_hash)
  const remotePinSalt = text(row.pin_salt) || text(extra.pin_salt)
  const remotePinLength = num(row.pin_length) || num(extra.pin_length)
  const record: AppUser = {
    name: text(row.name) || username,
    username,
    pinSalt: existing?.pinSalt || remotePinSalt,
    pinHash: existing?.pinHash || remotePinHash,
    pinLength: existing?.pinLength ?? (remotePinLength === 6 ? 6 : remotePinLength === 4 ? 4 : undefined),
    needsLocalPin: !(existing?.pinHash || remotePinHash),
    debeCambiarPassword: Boolean(row.debe_cambiar_password),
    deviceReady: existing?.deviceReady ?? false,
    role,
    roleId: row.role_id == null ? undefined : num(row.role_id),
    roleName: text(row.role_name) || undefined,
    primaryAdmin: Boolean(row.primary_admin) || role === 'admin',
    phone: text(row.phone) || undefined,
    address: text(row.address) || undefined,
    email: email || undefined,
    emailNotifications: Boolean(row.email_notifications),
    negocioId: text(row.negocio_id) || existing?.negocioId,
    extraRoleIds: Array.isArray(row.extra_role_ids) ? row.extra_role_ids.map((item) => num(item)).filter((item) => item > 0) : undefined,
    permissions: Array.isArray(row.permissions) ? (row.permissions as AppUser['permissions']) : role === 'admin' ? adminPermissions(true) : [],
    permissionsVersion: PERMISSIONS_VERSION,
    active: row.active !== false,
    createdAt: existing?.createdAt ?? stamp(row.created_at),
    syncStatus: 'synced',
    passwordSalt: existing?.passwordSalt,
    passwordHash: existing?.passwordHash,
  }
  if (existing?.id) {
    await db.users.put({ ...record, id: existing.id })
    return db.users.get(existing.id)
  }
  if (localId && localId > 0 && !(await db.users.get(localId))) {
    await db.users.put({ ...record, id: localId })
    return db.users.get(localId)
  }
  const id = await db.users.add(record)
  return db.users.get(id as number)
}

async function putByLocalId<T extends { id?: number }>(
  table: { get: (id: number) => Promise<T | undefined>; put: (value: T) => Promise<unknown>; add: (value: T) => Promise<unknown> },
  localId: number | undefined,
  record: T,
): Promise<void> {
  if (localId && localId > 0) {
    const current = await table.get(localId)
    if (current && 'syncStatus' in current && (current as { syncStatus?: string }).syncStatus === 'pending') return
    await table.put({ ...record, id: localId })
    return
  }
  await table.add(record)
}

export async function pullCloudData(): Promise<number> {
  const supabase = getSupabase()
  if (!supabase) return 0
  const session = await supabase.auth.getSession()
  if (!session.data.session) return 0
  await ensureLocalNegocio()
  if (!(await getNegocioId())) {
    const remote = await resolveRemoteNegocio()
    if (remote) await setNegocioId(remote)
  }

  let pulled = 0
  const users = await fetchTable('users')
  for (const row of users) {
    const saved = await upsertCloudUser(row)
    if (saved) pulled += 1
  }

  const products = await fetchTable('products')
  for (const row of products) {
    const barcode = text(row.barcode)
    if (!barcode) continue
    const existing = await db.products.where('barcode').equals(barcode).first()
    if (existing?.syncStatus === 'pending') continue
    const record: Product = {
      barcode,
      name: text(row.name) || barcode,
      category: text(row.category) || 'General',
      brand: text(row.brand) || 'Genérica',
      warehouse: text(row.warehouse) || 'Principal',
      unit: (text(row.unit) || 'Unidad') as Product['unit'],
      size: text(row.size) || undefined,
      sizeGroup: text(row.size_group) || undefined,
      packSize: num(row.pack_size),
      packPrice: num(row.pack_price),
      packLabel: text(row.pack_label) || 'Caja',
      purchasePrice: num(row.purchase_price),
      salePrice: num(row.sale_price),
      wholesalePrice: num(row.wholesale_price),
      wholesaleMinQty: num(row.wholesale_min_qty),
      expiresAt: text(row.expires_at) || undefined,
      warrantyDays: row.warranty_days == null ? undefined : num(row.warranty_days),
      weight: row.weight == null ? undefined : num(row.weight),
      weightUnit: text(row.weight_unit) === 'lb' ? 'lb' : row.weight == null ? undefined : 'kg',
      stock: num(row.stock),
      remoteStock: num(row.stock),
      minStock: num(row.min_stock),
      createdAt: existing?.createdAt ?? stamp(row.updated_at),
      updatedAt: stamp(row.updated_at),
      syncStatus: 'synced',
      pendienteSincronizar: false,
      negocioId: text(row.negocio_id) || undefined,
      remoteId: text(row.id) || existing?.remoteId,
    }
    if (existing?.id) {
      const nextStock = await mergedStock(existing.id, record.stock)
      await db.products.put({ ...record, id: existing.id, photo: existing.photo, stock: nextStock, remoteStock: record.stock })
    } else await db.products.add(record)
    pulled += 1
  }

  const customers = await fetchTable('customers')
  for (const row of customers) {
    const localId = num(row.local_id, 0) || undefined
    const record: Customer = {
      name: text(row.name) || 'Cliente',
      phone: text(row.phone) || undefined,
      address: text(row.address) || undefined,
      email: text(row.email) || undefined,
      taxId: text(row.tax_id) || undefined,
      points: num(row.points),
      pointsExpireAt: row.points_expire_at == null ? undefined : num(row.points_expire_at),
      storeCredit: row.store_credit == null ? undefined : num(row.store_credit),
      creditTerms: (row.credit_terms as Customer['creditTerms']) ?? undefined,
      creditLimit: row.credit_limit == null ? undefined : num(row.credit_limit),
      createdAt: stamp(row.updated_at),
      updatedAt: stamp(row.updated_at),
      syncStatus: 'synced',
    }
    const existing = localId ? await db.customers.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.customers, localId, record)
    pulled += 1
  }

  const sales = await fetchTable('sales')
  for (const row of sales) {
    const localId = num(row.local_id, 0) || undefined
    const record: Sale = {
      createdAt: stamp(row.created_at),
      shiftId: row.shift_id == null ? undefined : num(row.shift_id),
      cashierId: row.cashier_id == null ? undefined : num(row.cashier_id),
      cashierName: text(row.cashier_name) || undefined,
      customerId: row.customer_id == null ? undefined : num(row.customer_id),
      items: Array.isArray(row.items) ? (row.items as Sale['items']) : [],
      subtotal: num(row.subtotal),
      discountMode: text(row.discount_mode) === 'percent' ? 'percent' : 'amount',
      discountValue: num(row.discount_value),
      discountAmount: num(row.discount_amount),
      couponCode: text(row.coupon_code) || undefined,
      storeCreditUsed: row.store_credit_used == null ? undefined : num(row.store_credit_used),
      taxRate: row.tax_rate == null ? undefined : num(row.tax_rate),
      taxMode: text(row.tax_mode) === 'included' ? 'included' : 'additional',
      taxAmount: row.tax_amount == null ? undefined : num(row.tax_amount),
      total: num(row.total),
      paymentMethod: (text(row.payment_method) || 'cash') as Sale['paymentMethod'],
      amountPaid: num(row.amount_paid),
      change: num(row.change),
      customerName: text(row.customer_name) || undefined,
      customerPhone: text(row.customer_phone) || undefined,
      customerTaxId: text(row.customer_tax_id) || undefined,
      pointsRedeemed: row.points_redeemed == null ? undefined : num(row.points_redeemed),
      pointsDiscount: row.points_discount == null ? undefined : num(row.points_discount),
      pointsEarned: row.points_earned == null ? undefined : num(row.points_earned),
      quoteId: row.quote_id == null ? undefined : num(row.quote_id),
      warehouseName: text(row.warehouse_name) || undefined,
      deliveryMode: text(row.delivery_mode) === 'delivery' ? 'delivery' : text(row.delivery_mode) === 'pickup' ? 'pickup' : undefined,
      deliveryFee: row.delivery_fee == null ? undefined : num(row.delivery_fee),
      deliveryStatus: text(row.delivery_status) === 'delivered' ? 'delivered' : text(row.delivery_status) === 'pending' ? 'pending' : undefined,
      freight: (row.freight as Sale['freight']) ?? undefined,
      creditPlan: (row.credit_plan as Sale['creditPlan']) ?? undefined,
      cod: (row.cod as Sale['cod']) ?? undefined,
      syncStatus: 'synced',
      remoteId: text(row.id) || undefined,
    }
    const byRemote = record.remoteId ? await db.sales.filter((sale) => sale.remoteId === record.remoteId).first() : undefined
    const byLocal = localId ? await db.sales.get(localId) : undefined
    const existing = byRemote ?? (byLocal && byLocal.createdAt === record.createdAt && byLocal.total === record.total ? byLocal : undefined)
    if (existing?.syncStatus === 'pending' || existing?.pendienteSincronizar) continue
    if (existing?.id) await db.sales.put({ ...record, id: existing.id, negocioId: text(row.negocio_id) || undefined, pendienteSincronizar: false })
    else await db.sales.add({ ...record, negocioId: text(row.negocio_id) || undefined, pendienteSincronizar: false })
    pulled += 1
  }

  const credits = await fetchTable('credits')
  for (const row of credits) {
    const localId = num(row.local_id, 0) || undefined
    const record: CreditAccount = {
      customerName: text(row.customer_name) || 'Cliente',
      phone: text(row.phone) || undefined,
      balance: num(row.balance),
      updatedAt: stamp(row.updated_at),
      syncStatus: 'synced',
      remoteId: text(row.id) || undefined,
    }
    const existing = localId ? await db.credits.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.credits, localId, record)
    pulled += 1
  }

  const payments = await fetchTable('credit_payments')
  for (const row of payments) {
    const localId = num(row.local_id, 0) || undefined
    const record: CreditPayment = {
      customerId: row.customer_id == null ? undefined : num(row.customer_id),
      customerName: text(row.customer_name) || 'Cliente',
      amount: num(row.amount),
      note: text(row.note) || undefined,
      shiftId: row.shift_id == null ? undefined : num(row.shift_id),
      paymentMethod: (text(row.payment_method) || 'cash') as CreditPayment['paymentMethod'],
      createdAt: stamp(row.created_at),
      syncStatus: 'synced',
    }
    const existing = localId ? await db.creditPayments.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.creditPayments, localId, record)
    pulled += 1
  }

  const quotes = await fetchTable('quotes')
  for (const row of quotes) {
    const localId = num(row.local_id, 0) || undefined
    const record: Quote = {
      customerId: row.customer_id == null ? undefined : num(row.customer_id),
      customerName: text(row.customer_name) || 'Cliente mostrador',
      createdAt: stamp(row.created_at),
      items: Array.isArray(row.items) ? (row.items as Quote['items']) : [],
      subtotal: num(row.subtotal),
      discountAmount: num(row.discount_amount),
      taxAmount: num(row.tax_amount),
      taxRate: row.tax_rate == null ? undefined : num(row.tax_rate),
      taxMode: text(row.tax_mode) === 'included' ? 'included' : text(row.tax_mode) === 'additional' ? 'additional' : undefined,
      total: num(row.total),
      status: text(row.status) === 'converted' ? 'converted' : 'open',
      saleId: row.sale_id == null ? undefined : num(row.sale_id),
      note: text(row.note) || undefined,
      sellerName: text(row.seller_name) || undefined,
      customerTaxId: text(row.customer_tax_id) || undefined,
      customerPhone: text(row.customer_phone) || undefined,
      customerAddress: text(row.customer_address) || undefined,
      deliveryMode: text(row.delivery_mode) === 'delivery' ? 'delivery' : text(row.delivery_mode) === 'pickup' ? 'pickup' : undefined,
      deliveryFee: row.delivery_fee == null ? undefined : num(row.delivery_fee),
      freight: (row.freight as Quote['freight']) ?? undefined,
      showTaxInPdf: row.show_tax_in_pdf !== false,
      cod: Boolean(row.cod) || undefined,
      syncStatus: 'synced',
    }
    const existing = localId ? await db.quotes.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.quotes, localId, record)
    pulled += 1
  }

  const returns = await fetchTable('returns')
  for (const row of returns) {
    const localId = num(row.local_id, 0) || undefined
    const record: SaleReturn = {
      saleId: num(row.sale_id),
      shiftId: row.shift_id == null ? undefined : num(row.shift_id),
      cashierName: text(row.cashier_name) || undefined,
      customerName: text(row.customer_name) || undefined,
      customerId: row.customer_id == null ? undefined : num(row.customer_id),
      items: Array.isArray(row.items) ? (row.items as SaleReturn['items']) : [],
      total: num(row.total),
      refundMethod: (text(row.refund_method) || 'cash') as SaleReturn['refundMethod'],
      reason: text(row.reason) || undefined,
      condition: (text(row.condition) || undefined) as SaleReturn['condition'],
      destination: (text(row.destination) || undefined) as SaleReturn['destination'],
      createdAt: stamp(row.created_at),
      syncStatus: 'synced',
    }
    const existing = localId ? await db.returns.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.returns, localId, record)
    pulled += 1
  }

  const partners = await fetchTable('partners')
  for (const row of partners) {
    const localId = num(row.local_id, 0) || undefined
    const record: Partner = {
      name: text(row.name) || 'Socio',
      percent: num(row.percent),
      active: row.active !== false,
      reinvest: Boolean(row.reinvest) || undefined,
      updatedAt: stamp(row.updated_at),
      syncStatus: 'synced',
    }
    const existing = localId ? await db.partners.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.partners, localId, record)
    pulled += 1
  }

  const suppliers = await fetchTable('suppliers')
  for (const row of suppliers) {
    const localId = num(row.local_id, 0) || undefined
    const record: Supplier = {
      name: text(row.name) || 'Proveedor',
      phone: text(row.phone) || undefined,
      address: text(row.address) || undefined,
      email: text(row.email) || undefined,
      freightCost: row.freight_cost == null ? undefined : num(row.freight_cost),
      balance: num(row.balance),
      updatedAt: stamp(row.updated_at),
      syncStatus: 'synced',
    }
    const existing = localId ? await db.suppliers.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.suppliers, localId, record)
    pulled += 1
  }

  const settingsRows = await fetchTable('settings')
  const negocioId = await getNegocioId()
  const remoteSettings = settingsRows.find((row) => text(row.negocio_id) === negocioId) ?? settingsRows.find((row) => text(row.id) === negocioId) ?? settingsRows.find((row) => text(row.id) === 'main') ?? settingsRows[0]
  if (remoteSettings) {
    const current = await db.settings.get('main')
    const next: AppSettings = {
      ...DEFAULT_SETTINGS,
      ...current,
      id: 'main',
      negocioId: text(remoteSettings.negocio_id) || negocioId || current?.negocioId,
      storeName: text(remoteSettings.store_name) || current?.storeName || '',
      storeTagline: text(remoteSettings.store_tagline) || current?.storeTagline || '',
      storeAddress: text(remoteSettings.store_address) || current?.storeAddress || '',
      storePhone: text(remoteSettings.store_phone) || current?.storePhone || '',
      taxId: text(remoteSettings.tax_id) || current?.taxId || '',
      ticketFooter: text(remoteSettings.ticket_footer) || current?.ticketFooter || DEFAULT_SETTINGS.ticketFooter,
      currency: text(remoteSettings.currency) || current?.currency || DEFAULT_SETTINGS.currency,
      locale: text(remoteSettings.locale) || current?.locale || DEFAULT_SETTINGS.locale,
    }
    await db.settings.put(next)
    pulled += 1
  }

  await ensureCatalog()
  return pulled
}

export async function pushStoreSettings(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const session = await supabase.auth.getSession()
  if (!session.data.session) return
  const settings = await getSettings()
  if (!settings.negocioId && !settings.storeName && !settings.storeAddress && !settings.storePhone) return
  const negocioId = settings.negocioId || (await getNegocioId())
  const written = await writeCloudRow('settings', {
    id: negocioId || 'main',
    negocio_id: negocioId ?? null,
    pendiente_sincronizar: false,
    updated_at: new Date().toISOString(),
    store_name: settings.storeName || 'Mi Negocio',
    store_tagline: settings.storeTagline || null,
    store_address: settings.storeAddress || null,
    store_phone: settings.storePhone || null,
    tax_id: settings.taxId || null,
    ticket_width: settings.ticketWidth,
    ticket_footer: settings.ticketFooter || null,
    currency: settings.currency,
    locale: settings.locale,
    tax_enabled: settings.taxEnabled,
    tax_rate: settings.taxRate,
    tax_mode: settings.taxMode,
    palette: settings.palette,
    extra_data: {
      ticket_reference: settings.ticketReference || null,
      tax_only_with_tax_id: settings.taxOnlyWithTaxId,
      light_palette: settings.lightPalette ?? null,
    },
  }, { onConflict: ['id'] })
  if (written.error) throw written.error
}
