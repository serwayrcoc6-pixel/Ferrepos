import { getSupabase } from '../lib/supabase'
import { adminPermissions, PERMISSIONS_VERSION, verifyPin } from '../lib/auth'
import type { AppSettings, AppUser, Campaign, CapitalMove, CashMovement, CashShift, Category, Combo, CreditAccount, CreditPayment, Customer, DeliveryPickup, LeaveRequest, Partner, PayrollEmployee, PayrollPayment, Product, Purchase, Quote, Sale, SaleReturn, StaffRole, StockMove, Supplier, SupplierPayment, Warehouse, WarehouseStock, Warranty } from '../types'
import { ensureCatalog } from './catalog'
import { db, DEFAULT_SETTINGS, getSettings } from './database'
import { ensureLocalNegocio, getNegocioId, resolveRemoteNegocio, setNegocioId } from '../lib/negocio'
import { extraDataOf } from './cloudColumns'
import { readStoredTheme, writeStoredTheme } from '../lib/palette'
import { writeCloudRow } from './cloudWrite'
import { storedImageToBlob, toStoredImage, type StoredImage } from '../lib/storedImage'
import { normalizeSettings } from '../lib/settings'
import { clearCatalogPending, mergeCatalogRecords } from '../lib/catalogMerge'
import { recordWasPurged, saleWasPurged } from './salesArchive'
import { cleanupDuplicateSales, saleFingerprint } from './saleDuplicates'
import { beginCloudPull, currentPullRun, endCloudPull, setPullRun } from './syncLock'
import { readEmployeeTicket } from '../lib/employeeCloud'
import { userCredentialsHeld } from './credentialLock'

type Row = Record<string, unknown>

function num(value: unknown, fallback = 0): number {
  const next = Number(value)
  return Number.isFinite(next) ? next : fallback
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : value == null ? '' : String(value)
}

function pickCloudSecret(column: string, extra: string): string {
  if (column && extra && column !== extra) return extra
  return extra || column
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
  const session = await supabase.auth.getSession()
  const { hasRealSupabaseAuthUser } = await import('./cloudWrite')
  const { ensureEmployeeCloudTicket } = await import('../lib/employeeCloud')
  const ownerSession = await hasRealSupabaseAuthUser()
  const ticket = ownerSession ? readEmployeeTicket() : ensureEmployeeCloudTicket()
  if (!ownerSession) {
    if (!ticket) return []
    const rpc = await supabase.rpc('pull_negocio_rows', {
      p_table: table,
      p_identifier: ticket.identifier,
      p_password: ticket.password,
      p_pin: ticket.pin,
    })
    if (rpc.error) throw rpc.error
    const data = typeof rpc.data === 'string' ? JSON.parse(rpc.data) as unknown : rpc.data
    return Array.isArray(data) ? data as Row[] : []
  }
  if (ticket) {
    const rpc = await supabase.rpc('pull_negocio_rows', {
      p_table: table,
      p_identifier: ticket.identifier,
      p_password: ticket.password,
      p_pin: ticket.pin,
    })
    if (!rpc.error) {
      const data = typeof rpc.data === 'string' ? JSON.parse(rpc.data) as unknown : rpc.data
      return Array.isArray(data) ? data as Row[] : []
    }
    if (rpc.error.code !== 'PGRST202' && !/could not find the function/i.test(rpc.error.message) && !session.data.session) {
      throw rpc.error
    }
  }
  if (!session.data.session) return []
  let negocioId = await getNegocioId()
  if (!negocioId) {
    negocioId = await resolveRemoteNegocio()
    if (negocioId) await setNegocioId(negocioId)
  }
  const pageSize = 1000
  const rows: Row[] = []
  const readPage = async (from: number, filterNegocio: boolean) => {
    let query = supabase.from(table).select('*').range(from, from + pageSize - 1)
    if (filterNegocio && negocioId) query = query.eq('negocio_id', negocioId)
    return query
  }
  let filterNegocio = Boolean(negocioId)
  for (let from = 0; ; from += pageSize) {
    let page = await readPage(from, filterNegocio)
    if (page.error && filterNegocio && (page.error.code === 'PGRST204' || page.error.code === '42703')) {
      filterNegocio = false
      page = await readPage(from, false)
    }
    if (page.error) {
      if (page.error.code === 'PGRST205' || page.error.code === '42P01' || /could not find the table/i.test(page.error.message)) return rows
      throw page.error
    }
    const chunk = ((page.data ?? []) as Row[]).filter((row) => !negocioId || !row.negocio_id || text(row.negocio_id) === negocioId)
    rows.push(...chunk)
    if ((page.data ?? []).length < pageSize) break
  }
  return rows
}

async function downloadStorageImage(path: string): Promise<string | undefined> {
  const supabase = getSupabase()
  if (!supabase || !path) return undefined
  const { data, error } = await supabase.storage.from('product-photos').download(path)
  if (error || !data) return undefined
  return toStoredImage(data)
}

export async function uploadStoreLogo(logo?: StoredImage): Promise<string | null> {
  const supabase = getSupabase()
  const blob = await storedImageToBlob(logo)
  if (!supabase || !blob) return null
  const negocioId = await getNegocioId()
  if (!negocioId) return null
  const path = `${negocioId}/logo.webp`
  return uploadNamedLogo(logo, path)
}

export async function uploadTicketLogo(logo?: StoredImage): Promise<string | null> {
  const negocioId = await getNegocioId()
  if (!negocioId) return null
  return uploadNamedLogo(logo, `${negocioId}/ticket-logo.png`)
}

export async function uploadLightLogo(logo?: StoredImage): Promise<string | null> {
  const negocioId = await getNegocioId()
  if (!negocioId) return null
  return uploadNamedLogo(logo, `${negocioId}/logo-light.webp`)
}

async function uploadNamedLogo(logo: StoredImage | undefined, path: string): Promise<string | null> {
  const supabase = getSupabase()
  const blob = await storedImageToBlob(logo)
  if (!supabase || !blob) return null
  const { hasRealSupabaseAuthUser } = await import('./cloudWrite')
  if (!(await hasRealSupabaseAuthUser())) return path
  const { error } = await supabase.storage.from('product-photos').upload(path, blob, {
    upsert: true,
    contentType: blob.type || 'image/png',
  })
  if (error) throw error
  return path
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
  const remotePinHash = text(row.pin_hash) || text(extra.pin_hash)
  const remotePinSalt = text(row.pin_salt) || text(extra.pin_salt)
  const remotePinLength = num(row.pin_length) || num(extra.pin_length)
  const remotePasswordSalt = pickCloudSecret(text(row.password_salt), text(extra.password_salt))
  const remotePasswordHash = pickCloudSecret(text(row.password_hash), text(extra.password_hash))
  const remotePinSaltPicked = pickCloudSecret(text(row.pin_salt), text(extra.pin_salt))
  const remotePinHashPicked = pickCloudSecret(text(row.pin_hash), text(extra.pin_hash))
  const localTempPassword = existing?.tempPassword || ''
  const localTempMatches = Boolean(
    localTempPassword
    && existing?.passwordHash
    && existing.passwordSalt
    && await verifyPin(localTempPassword, existing.passwordSalt, existing.passwordHash),
  )
  const remoteTempMatches = Boolean(
    localTempPassword
    && remotePasswordHash
    && remotePasswordSalt
    && await verifyPin(localTempPassword, remotePasswordSalt, remotePasswordHash),
  )
  const keepLocalSecrets = Boolean(
    existing && (
      existing.syncStatus === 'pending'
      || existing.pendienteSincronizar
      || existing.pendienteSecretos
      || userCredentialsHeld(existing.id)
      || (localTempMatches && !remoteTempMatches)
    ),
  )
  const pendingLocal = keepLocalSecrets
  const debeCambiarPassword = false
  const record: AppUser = {
    name: text(row.name) || username,
    username,
    pinSalt: pendingLocal ? (existing?.pinSalt || remotePinSaltPicked || remotePinSalt) : (remotePinSaltPicked || existing?.pinSalt || ''),
    pinHash: pendingLocal ? (existing?.pinHash || remotePinHashPicked || remotePinHash) : (remotePinHashPicked || existing?.pinHash || ''),
    pinLength: existing?.pinLength ?? (remotePinLength === 6 ? 6 : remotePinLength === 4 ? 4 : undefined),
    needsLocalPin: !(existing?.pinHash || remotePinHashPicked || remotePinHash),
    debeCambiarPassword,
    tempPassword: existing?.tempPassword,
    accessPin: existing?.accessPin,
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
    syncStatus: pendingLocal ? 'pending' : 'synced',
    pendienteSincronizar: pendingLocal ? true : false,
    pendienteSecretos: pendingLocal ? Boolean(existing?.pendienteSecretos) : false,
    passwordSalt: pendingLocal
      ? (existing?.passwordSalt || remotePasswordSalt || undefined)
      : (remotePasswordSalt || existing?.passwordSalt || undefined),
    passwordHash: pendingLocal
      ? (existing?.passwordHash || remotePasswordHash || undefined)
      : (remotePasswordHash || existing?.passwordHash || undefined),
    photo: await toStoredImage(existing?.photo),
    theme: (() => {
      const remoteTheme = text(extra.theme)
      const stored = existing?.id ? readStoredTheme(existing.id) : undefined
      if (pendingLocal) return existing?.theme ?? stored
      if (remoteTheme === 'light' || remoteTheme === 'dark' || remoteTheme === 'auto' || remoteTheme === 'system') return remoteTheme
      return existing?.theme ?? stored
    })(),
    idleLockMinutes: extra.idle_lock_minutes === 5 || extra.idle_lock_minutes === 15 || extra.idle_lock_minutes === 0
      ? extra.idle_lock_minutes
      : existing?.idleLockMinutes,
  }
  if (existing?.id) {
    await db.users.put({ ...record, id: existing.id })
    if (record.theme) writeStoredTheme(existing.id, record.theme)
    return db.users.get(existing.id)
  }
  if (localId && localId > 0 && !(await db.users.get(localId))) {
    await db.users.put({ ...record, id: localId })
    if (record.theme) writeStoredTheme(localId, record.theme)
    return db.users.get(localId)
  }
  const id = await db.users.add(record)
  if (record.theme) writeStoredTheme(id as number, record.theme)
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
  const active = currentPullRun()
  if (active) return active as Promise<number>
  beginCloudPull()
  const run = pullCloudDataNow().finally(() => {
    endCloudPull()
    setPullRun(null)
  })
  setPullRun(run)
  return run
}

async function pullCloudDataNow(): Promise<number> {
  const supabase = getSupabase()
  if (!supabase) {
    await cleanupDuplicateSales()
    return 0
  }
  const session = await supabase.auth.getSession()
  if (!session.data.session && !readEmployeeTicket()) {
    await cleanupDuplicateSales()
    return 0
  }
  await ensureLocalNegocio()
  if (!(await getNegocioId())) {
    const remote = await resolveRemoteNegocio()
    if (remote) await setNegocioId(remote)
  }

  let pulled = 0
  const { currentActor } = await import('../lib/access')
  const adminActor = currentActor()?.role === 'admin'
  const users = await fetchTable('users')
  for (const row of users) {
    const extra = extraDataOf(row)
    const recoverablePassword = text(extra.recoverable_password) || text(extra.temp_password)
    const recoverablePin = text(extra.recoverable_pin) || text(extra.access_pin)
    if (extra.recoverable_password || extra.recoverable_pin || extra.temp_password || extra.access_pin) {
      const cleaned = { ...extra }
      delete cleaned.recoverable_password
      delete cleaned.recoverable_pin
      delete cleaned.temp_password
      delete cleaned.access_pin
      row.extra_data = cleaned
    }
    const saved = await upsertCloudUser(row)
    if (saved?.id && adminActor && (recoverablePassword || recoverablePin)) {
      await db.users.update(saved.id, {
        ...(recoverablePassword ? { tempPassword: recoverablePassword } : {}),
        ...(recoverablePin ? { accessPin: recoverablePin } : {}),
      })
    }
    if (saved) pulled += 1
  }
  if (adminActor) {
    const { fetchAdminUserCredentials } = await import('../lib/cloudAuth')
    await fetchAdminUserCredentials().catch(() => undefined)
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
    const localId = num(row.local_id, 0) || undefined
    const byId = localId ? await db.products.get(localId) : undefined
    const target = existing ?? byId
    const photoPath = text(row.photo_path)
    const photo = (await toStoredImage(target?.photo)) ?? (photoPath ? await downloadStorageImage(photoPath) : undefined)
    if (target?.id) {
      const nextStock = await mergedStock(target.id, record.stock)
      await db.products.put({ ...record, id: target.id, photo, stock: nextStock, remoteStock: record.stock })
    } else if (localId && localId > 0) {
      await db.products.put({ ...record, id: localId, photo })
    } else await db.products.add({ ...record, photo })
    pulled += 1
  }

  const categories = await fetchTable('categories')
  for (const row of categories) {
    const localId = num(row.local_id, 0) || undefined
    const name = text(row.name) || 'General'
    const existing = (localId ? await db.categories.get(localId) : undefined) ?? await db.categories.where('name').equals(name).first()
    const record: Category = { name, updatedAt: stamp(row.updated_at) }
    if (existing?.id) await db.categories.put({ ...record, id: existing.id, image: await toStoredImage(existing.image) })
    else if (localId && localId > 0) await db.categories.put({ ...record, id: localId })
    else await db.categories.add(record)
    pulled += 1
  }

  const warehouses = await fetchTable('warehouses')
  for (const row of warehouses) {
    const localId = num(row.local_id, 0) || undefined
    const name = text(row.name) || 'Principal'
    const existing = (localId ? await db.warehouses.get(localId) : undefined) ?? await db.warehouses.where('name').equals(name).first()
    const record: Warehouse = {
      name,
      address: text(row.address) || undefined,
      active: row.active !== false,
      updatedAt: stamp(row.updated_at),
    }
    if (existing?.id) await db.warehouses.put({ ...record, id: existing.id })
    else if (localId && localId > 0) await db.warehouses.put({ ...record, id: localId })
    else await db.warehouses.add(record)
    pulled += 1
  }

  const warehouseStocks = await fetchTable('warehouse_stocks')
  for (const row of warehouseStocks) {
    const productId = num(row.product_id)
    const warehouseId = num(row.warehouse_id)
    if (!productId || !warehouseId) continue
    const existing = await db.warehouseStocks.where('[productId+warehouseId]').equals([productId, warehouseId]).first()
    const record: WarehouseStock = {
      productId,
      warehouseId,
      qty: num(row.qty),
      updatedAt: stamp(row.updated_at),
    }
    if (existing?.id) await db.warehouseStocks.put({ ...record, id: existing.id })
    else await db.warehouseStocks.add(record)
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
    const extra = extraDataOf(row)
    const record: Sale = {
      uid: text(extra.sale_uid) || text(row.id) || undefined,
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
    if (await saleWasPurged(record.createdAt)) continue
    const byUid = record.uid ? await db.sales.filter((sale) => sale.uid === record.uid || sale.remoteId === record.uid).first() : undefined
    const byRemote = record.remoteId ? await db.sales.filter((sale) => sale.remoteId === record.remoteId).first() : undefined
    const byLocal = localId ? await db.sales.get(localId) : undefined
    const byPrint = await db.sales.filter((sale) => saleFingerprint(sale) === saleFingerprint(record)).first()
    const localMatch = byLocal && (byLocal.uid === record.uid || byLocal.remoteId === record.remoteId || (byLocal.createdAt === record.createdAt && byLocal.total === record.total) || saleFingerprint(byLocal) === saleFingerprint(record)) ? byLocal : undefined
    const existing = byUid ?? byRemote ?? localMatch ?? byPrint
    if (existing?.syncStatus === 'pending' || existing?.pendienteSincronizar) continue
    const nextId = existing?.id ?? (localId && !(await db.sales.get(localId)) ? localId : undefined)
    const next = { ...record, uid: existing?.uid || record.uid, negocioId: text(row.negocio_id) || undefined, pendienteSincronizar: false }
    if (nextId) await db.sales.put({ ...next, id: nextId })
    else await db.sales.put(next)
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
    if (await recordWasPurged('quotes', record.createdAt)) continue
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
    if (await saleWasPurged(record.createdAt)) continue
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

  const shifts = await fetchTable('shifts')
  for (const row of shifts) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const record: CashShift = {
      status: text(row.status) === 'closed' ? 'closed' : 'open',
      openedAt: stamp(row.opened_at),
      closedAt: row.closed_at ? stamp(row.closed_at) : undefined,
      openingAmount: num(row.opening_amount),
      userId: row.user_id == null ? undefined : num(row.user_id) || undefined,
      cashier: text(row.cashier) || 'Caja',
      openedBy: text(row.opened_by) || undefined,
      closedBy: text(row.closed_by) || undefined,
      countedCash: row.counted_cash == null ? undefined : num(row.counted_cash),
      expectedCash: row.expected_cash == null ? undefined : num(row.expected_cash),
      difference: row.difference == null ? undefined : num(row.difference),
      cashSales: row.cash_sales == null ? undefined : num(row.cash_sales),
      cardSales: row.card_sales == null ? undefined : num(row.card_sales),
      transferSales: row.transfer_sales == null ? undefined : num(row.transfer_sales),
      creditSales: row.credit_sales == null ? undefined : num(row.credit_sales),
      customerPayments: row.customer_payments == null ? undefined : num(row.customer_payments),
      cashInTotal: row.cash_in_total == null ? undefined : num(row.cash_in_total),
      expensesTotal: row.expenses_total == null ? undefined : num(row.expenses_total),
      returnsTotal: row.returns_total == null ? undefined : num(row.returns_total),
      salesCount: row.sales_count == null ? undefined : num(row.sales_count),
      closeMode: (text(row.close_mode) || undefined) as CashShift['closeMode'],
      withdrawnAmount: row.withdrawn_amount == null ? undefined : num(row.withdrawn_amount),
      leftForNext: row.left_for_next == null ? undefined : num(row.left_for_next),
      note: text(row.note) || undefined,
      handoverExpected: extra.handover_expected == null ? undefined : num(extra.handover_expected),
      handoverShortage: extra.handover_shortage == null ? undefined : num(extra.handover_shortage),
      handoverReason: text(extra.handover_reason) || undefined,
      syncStatus: 'synced',
    }
    if (record.status === 'closed' && await recordWasPurged('shifts', record.closedAt || record.openedAt)) continue
    const existing = localId ? await db.shifts.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.shifts, localId, record)
    pulled += 1
  }

  const movements = await fetchTable('cash_movements')
  for (const row of movements) {
    const localId = num(row.local_id, 0) || undefined
    const record: CashMovement = {
      shiftId: num(row.shift_id),
      kind: text(row.kind) === 'in' ? 'in' : 'out',
      amount: num(row.amount),
      concept: text(row.concept) || 'Movimiento',
      category: (text(row.category) || undefined) as CashMovement['category'],
      payee: text(row.payee) || undefined,
      paymentMethod: (text(row.payment_method) || undefined) as CashMovement['paymentMethod'],
      receipt: text(row.receipt) || undefined,
      registeredBy: text(row.registered_by) || undefined,
      createdAt: stamp(row.created_at),
      syncStatus: 'synced',
    }
    if (await recordWasPurged('shifts', record.createdAt)) continue
    const existing = localId ? await db.cashMovements.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.cashMovements, localId, record)
    pulled += 1
  }

  const purchases = await fetchTable('purchases')
  for (const row of purchases) {
    const localId = num(row.local_id, 0) || undefined
    const record: Purchase = {
      supplierId: num(row.supplier_id),
      supplierName: text(row.supplier_name) || 'Proveedor',
      createdAt: stamp(row.created_at),
      items: Array.isArray(row.items) ? (row.items as Purchase['items']) : [],
      subtotal: row.subtotal == null ? undefined : num(row.subtotal),
      freight: row.freight == null ? undefined : num(row.freight),
      requesterType: (text(row.requester_type) || undefined) as Purchase['requesterType'],
      requesterName: text(row.requester_name) || undefined,
      createdBy: text(row.created_by) || undefined,
      total: num(row.total),
      paymentStatus: text(row.payment_status) === 'credit' ? 'credit' : 'paid',
      paymentMethod: (text(row.payment_method) || undefined) as Purchase['paymentMethod'],
      payments: Array.isArray(row.payments) ? (row.payments as Purchase['payments']) : undefined,
      initialPayment: row.initial_payment == null ? undefined : num(row.initial_payment),
      warehouseName: text(row.warehouse_name) || undefined,
      shiftId: row.shift_id == null ? undefined : num(row.shift_id),
      balance: num(row.balance),
      syncStatus: 'synced',
    }
    if (await recordWasPurged('purchases', record.createdAt)) continue
    const existing = localId ? await db.purchases.get(localId) : undefined
    if (existing?.syncStatus === 'pending') continue
    await putByLocalId(db.purchases, localId, record)
    pulled += 1
  }

  const stockMoves = await fetchTable('stock_moves')
  for (const row of stockMoves) {
    const localId = num(row.local_id, 0) || undefined
    const record: StockMove = {
      productId: num(row.product_id),
      productName: text(row.product_name) || 'Producto',
      type: text(row.type) === 'out' ? 'out' : 'in',
      qty: num(row.qty),
      reason: text(row.reason) || '',
      createdAt: stamp(row.created_at),
    }
    await putByLocalId(db.stockMoves, localId, record)
    pulled += 1
  }

  const roles = await fetchTable('roles')
  for (const row of roles) {
    const localId = num(row.local_id, 0) || undefined
    const record: StaffRole = {
      name: text(row.name) || 'Rol',
      permissions: Array.isArray(row.permissions) ? row.permissions as StaffRole['permissions'] : [],
      updatedAt: stamp(row.updated_at),
    }
    await putByLocalId(db.roles, localId, record)
    pulled += 1
  }

  const capitalMoves = await fetchTable('capital_moves')
  for (const row of capitalMoves) {
    const localId = num(row.local_id, 0) || undefined
    const record: CapitalMove = {
      partnerId: num(row.partner_id),
      partnerName: text(row.partner_name) || 'Socio',
      amount: num(row.amount),
      kind: (text(row.kind) || undefined) as CapitalMove['kind'],
      purpose: text(row.purpose) || undefined,
      note: text(row.note) || undefined,
      periodFrom: text(row.period_from) || undefined,
      periodTo: text(row.period_to) || undefined,
      createdAt: stamp(row.created_at),
      syncStatus: 'synced',
    }
    await putByLocalId(db.capitalMoves, localId, record)
    pulled += 1
  }

  const payrollEmployees = await fetchTable('payroll_employees')
  for (const row of payrollEmployees) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const current = localId ? await db.payrollEmployees.get(localId) : undefined
    const vacationRule = text(extra.vacation_rule)
    const salesBonusPayout = text(extra.sales_bonus_payout)
    const record: PayrollEmployee = {
      userId: row.user_id == null ? undefined : num(row.user_id),
      userName: text(row.user_name) || 'Empleado',
      position: text(row.position) || undefined,
      phone: text(row.phone) || undefined,
      email: text(row.email) || undefined,
      salary: num(row.salary),
      frequency: (text(row.frequency) || 'monthly') as PayrollEmployee['frequency'],
      weekday: num(row.weekday, 1),
      payDay: num(row.pay_day, 1),
      secondPayDay: num(row.second_pay_day, 15),
      hireDate: text(row.hire_date),
      startDate: text(row.start_date),
      vacationEnabled: Boolean(row.vacation_enabled),
      vacationDays: num(row.vacation_days),
      vacationRule: vacationRule === 'days' || vacationRule === 'months' || vacationRule === 'year' ? vacationRule : current?.vacationRule,
      vacationEvery: extra.vacation_every == null ? current?.vacationEvery : num(extra.vacation_every),
      vacationEarn: extra.vacation_earn == null ? current?.vacationEarn : num(extra.vacation_earn),
      salesBonusEnabled: Boolean(row.sales_bonus_enabled),
      salesBonusMode: text(row.sales_bonus_mode) === 'goal' ? 'goal' : 'percent',
      salesBonusValue: num(row.sales_bonus_value),
      salesGoal: num(row.sales_goal),
      salesBonusPayout: salesBonusPayout === 'year' || salesBonusPayout === 'date' || salesBonusPayout === 'each' ? salesBonusPayout : current?.salesBonusPayout,
      salesBonusDate: text(extra.sales_bonus_date) || current?.salesBonusDate,
      overtimeEnabled: Boolean(row.overtime_enabled),
      overtimeRate: num(row.overtime_rate),
      active: row.active !== false,
      updatedAt: stamp(row.updated_at),
    }
    await putByLocalId(db.payrollEmployees, localId, record)
    pulled += 1
  }

  const payrollPayments = await fetchTable('payroll_payments')
  for (const row of payrollPayments) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const current = localId ? await db.payrollPayments.get(localId) : undefined
    const record: PayrollPayment = {
      kind: text(row.kind) === 'partner' ? 'partner' : 'employee',
      employeeId: row.employee_id == null ? undefined : num(row.employee_id),
      userId: row.user_id == null ? undefined : num(row.user_id),
      partnerId: row.partner_id == null ? undefined : num(row.partner_id),
      name: text(row.name) || 'Pago',
      position: text(row.position) || undefined,
      frequency: (text(row.frequency) || undefined) as PayrollPayment['frequency'],
      payDate: text(row.pay_date),
      periodFrom: text(row.period_from),
      periodTo: text(row.period_to),
      base: num(row.base),
      salesTotal: row.sales_total == null ? undefined : num(row.sales_total),
      salesBonus: num(row.sales_bonus),
      overtimeHours: row.overtime_hours == null ? undefined : num(row.overtime_hours),
      overtimeBonus: num(row.overtime_bonus),
      extraBonus: num(row.extra_bonus),
      deductions: num(row.deductions),
      total: num(row.total),
      method: (text(row.method) || 'cash') as PayrollPayment['method'],
      note: text(row.note) || undefined,
      reinvested: Boolean(row.reinvested) || undefined,
      paidBy: text(row.paid_by) || '',
      createdAt: stamp(row.created_at),
      receivedAt: extra.received_at == null || extra.received_at === '' ? current?.receivedAt : stamp(extra.received_at),
      receivedBy: text(extra.received_by) || current?.receivedBy,
    }
    await putByLocalId(db.payrollPayments, localId, record)
    pulled += 1
  }

  const leaveRequests = await fetchTable('leave_requests')
  for (const row of leaveRequests) {
    const localId = num(row.local_id, 0) || undefined
    const record: LeaveRequest = {
      userId: row.user_id == null ? undefined : num(row.user_id),
      employeeId: row.employee_id == null ? undefined : num(row.employee_id),
      userName: text(row.user_name) || 'Empleado',
      kind: (text(row.kind) || 'leave') as LeaveRequest['kind'],
      from: text(row.date_from),
      to: text(row.date_to),
      days: num(row.days),
      reason: text(row.reason),
      status: (text(row.status) || 'pending') as LeaveRequest['status'],
      reviewedBy: text(row.reviewed_by) || undefined,
      reviewedAt: row.reviewed_at ? stamp(row.reviewed_at) : undefined,
      reviewNote: text(row.review_note) || undefined,
      createdAt: stamp(row.created_at),
    }
    await putByLocalId(db.leaveRequests, localId, record)
    pulled += 1
  }

  const supplierPayments = await fetchTable('supplier_payments')
  for (const row of supplierPayments) {
    const localId = num(row.local_id, 0) || undefined
    const record: SupplierPayment = {
      supplierId: num(row.supplier_id),
      supplierName: text(row.supplier_name) || 'Proveedor',
      amount: num(row.amount),
      balanceAfter: num(row.balance_after),
      paymentMethod: (text(row.payment_method) || undefined) as SupplierPayment['paymentMethod'],
      note: text(row.note) || undefined,
      paidBy: text(row.paid_by) || undefined,
      shiftId: row.shift_id == null ? undefined : num(row.shift_id),
      createdAt: stamp(row.created_at),
      syncStatus: 'synced',
    }
    await putByLocalId(db.supplierPayments, localId, record)
    pulled += 1
  }

  const combos = await fetchTable('combos')
  for (const row of combos) {
    const localId = num(row.local_id, 0) || undefined
    const record: Combo = {
      name: text(row.name) || 'Combo',
      items: Array.isArray(row.items) ? row.items as Combo['items'] : [],
      price: num(row.price),
      kind: text(row.kind) === 'product' ? 'product' : 'combo',
      discountType: text(row.discount_type) === 'percent' ? 'percent' : text(row.discount_type) === 'fixed' ? 'fixed' : undefined,
      discountPercent: row.discount_percent == null ? undefined : num(row.discount_percent),
      startsAt: text(row.starts_at),
      endsAt: text(row.ends_at),
      active: row.active !== false,
      updatedAt: stamp(row.updated_at),
    }
    await putByLocalId(db.combos, localId, record)
    pulled += 1
  }

  const warranties = await fetchTable('warranties')
  for (const row of warranties) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const record: Warranty = {
      saleId: num(row.sale_id),
      productId: num(extra.product_id),
      productName: text(row.product_name) || text(extra.product_name) || 'Producto',
      customerName: text(row.customer_name) || undefined,
      qty: num(extra.qty, 1),
      issue: text(extra.issue) || text(row.note),
      expiresAt: extra.expires_at == null ? stamp(row.created_at) : num(extra.expires_at),
      status: (text(row.status) || 'open') as Warranty['status'],
      resolution: text(extra.resolution) || undefined,
      createdBy: text(extra.created_by) || undefined,
      createdAt: stamp(row.created_at),
      updatedAt: stamp(row.updated_at),
    }
    await putByLocalId(db.warranties, localId, record)
    pulled += 1
  }

  const campaigns = await fetchTable('campaigns')
  for (const row of campaigns) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const record: Campaign = {
      storeName: text(extra.store_name) || '',
      showLogo: Boolean(extra.show_logo),
      title: text(row.title) || 'Campaña',
      body: text(row.body),
      couponCode: text(row.coupon_code) || undefined,
      discountMode: text(row.discount_mode) === 'percent' ? 'percent' : 'amount',
      discountValue: num(row.discount_value),
      startsAt: text(row.starts_at),
      endsAt: text(row.ends_at),
      active: row.active !== false,
      audience: text(row.audience) === 'selected' ? 'selected' : 'all',
      customerIds: Array.isArray(row.customer_ids) ? row.customer_ids.map((item) => num(item)) : [],
      createdAt: stamp(extra.created_at, stamp(row.updated_at)),
      updatedAt: stamp(row.updated_at),
    }
    await putByLocalId(db.campaigns, localId, record)
    pulled += 1
  }

  const pickups = await fetchTable('delivery_pickups')
  for (const row of pickups) {
    const localId = num(row.local_id, 0) || undefined
    const extra = extraDataOf(row)
    const record: DeliveryPickup = {
      saleId: num(row.sale_id),
      productId: num(extra.product_id),
      productName: text(extra.product_name) || text(row.customer_name) || 'Entrega',
      qty: num(extra.qty, 1),
      receivedBy: text(extra.received_by) || undefined,
      deliveredBy: text(extra.delivered_by) || undefined,
      createdAt: stamp(row.created_at),
    }
    await putByLocalId(db.deliveryPickups, localId, record)
    pulled += 1
  }

  const settingsRows = await fetchTable('settings')
  const negocioId = await getNegocioId()
  const remoteSettings = settingsRows.find((row) => text(row.negocio_id) === negocioId) ?? settingsRows.find((row) => text(row.id) === negocioId) ?? settingsRows.find((row) => text(row.id) === 'main') ?? settingsRows[0]
  if (remoteSettings) {
    const current = await db.settings.get('main')
    const settingsPending = (await db.meta.get('settings-pending-sync'))?.value === '1'
    const extra = extraDataOf(remoteSettings)
    const logoPath = text(remoteSettings.logo_path) || text(extra.logo_path) || (negocioId ? `${negocioId}/logo.webp` : '')
    const ticketLogoPath = text(extra.ticket_logo_path) || (negocioId ? `${negocioId}/ticket-logo.png` : '')
    const lightLogoPath = text(extra.light_logo_path) || (negocioId ? `${negocioId}/logo-light.webp` : '')
    const remoteLogo = (typeof extra.logo_data === 'string' && extra.logo_data.startsWith('data:image/') ? extra.logo_data : undefined)
      ?? (logoPath ? await downloadStorageImage(logoPath) : undefined)
    const remoteTicketLogo = (typeof extra.ticket_logo_data === 'string' && extra.ticket_logo_data.startsWith('data:image/') ? extra.ticket_logo_data : undefined)
      ?? (ticketLogoPath ? await downloadStorageImage(ticketLogoPath) : undefined)
    const remoteLightLogo = (typeof extra.light_logo_data === 'string' && extra.light_logo_data.startsWith('data:image/') ? extra.light_logo_data : undefined)
      ?? (lightLogoPath ? await downloadStorageImage(lightLogoPath) : undefined)
    const logo = remoteLogo ?? (await toStoredImage(current?.logo))
    const ticketLogo = remoteTicketLogo ?? (await toStoredImage(current?.ticketLogo))
    const logoLight = remoteLightLogo ?? (await toStoredImage(current?.logoLight))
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
      ticketWidth: num(remoteSettings.ticket_width, current?.ticketWidth ?? 80) === 58 ? 58 : 80,
      ticketReference: settingsPending
        ? (current?.ticketReference ?? '')
        : (remoteSettings.ticket_reference == null && extra.ticket_reference == null
          ? (current?.ticketReference ?? '')
          : String(remoteSettings.ticket_reference ?? extra.ticket_reference ?? '')),
      ticketFooter: text(remoteSettings.ticket_footer) || current?.ticketFooter || DEFAULT_SETTINGS.ticketFooter,
      currency: text(remoteSettings.currency) || current?.currency || DEFAULT_SETTINGS.currency,
      locale: text(remoteSettings.locale) || current?.locale || DEFAULT_SETTINGS.locale,
      taxEnabled: remoteSettings.tax_enabled == null ? Boolean(current?.taxEnabled) : Boolean(remoteSettings.tax_enabled),
      taxOnlyWithTaxId: remoteSettings.tax_only_with_tax_id == null ? Boolean(current?.taxOnlyWithTaxId) : Boolean(remoteSettings.tax_only_with_tax_id),
      taxRate: remoteSettings.tax_rate == null ? (current?.taxRate ?? 0) : num(remoteSettings.tax_rate),
      taxMode: text(remoteSettings.tax_mode) === 'included' ? 'included' : 'additional',
      palette: (text(remoteSettings.palette) || current?.palette || DEFAULT_SETTINGS.palette) as AppSettings['palette'],
      lightPalette: (text(remoteSettings.light_palette) || text(extra.light_palette) || current?.lightPalette) as AppSettings['lightPalette'],
      logo,
      logoLight,
      ticketLogo,
      themeMode: current?.themeMode,
      loyaltySpendStep: remoteSettings.loyalty_spend_step == null ? (current?.loyaltySpendStep ?? DEFAULT_SETTINGS.loyaltySpendStep) : num(remoteSettings.loyalty_spend_step),
      loyaltyPointsPerStep: remoteSettings.loyalty_points_per_step == null ? (current?.loyaltyPointsPerStep ?? DEFAULT_SETTINGS.loyaltyPointsPerStep) : num(remoteSettings.loyalty_points_per_step),
      loyaltyPointValue: remoteSettings.loyalty_point_value == null ? (current?.loyaltyPointValue ?? DEFAULT_SETTINGS.loyaltyPointValue) : num(remoteSettings.loyalty_point_value),
      loyaltyMinPurchase: remoteSettings.loyalty_min_purchase == null ? (current?.loyaltyMinPurchase ?? DEFAULT_SETTINGS.loyaltyMinPurchase) : num(remoteSettings.loyalty_min_purchase),
      loyaltyExpireDays: remoteSettings.loyalty_expire_days == null ? (current?.loyaltyExpireDays ?? DEFAULT_SETTINGS.loyaltyExpireDays) : num(remoteSettings.loyalty_expire_days),
      dualCurrency: remoteSettings.dual_currency == null ? Boolean(current?.dualCurrency) : Boolean(remoteSettings.dual_currency),
      secondaryCurrency: text(remoteSettings.secondary_currency) || current?.secondaryCurrency || DEFAULT_SETTINGS.secondaryCurrency,
      exchangeRate: remoteSettings.exchange_rate == null ? (current?.exchangeRate ?? DEFAULT_SETTINGS.exchangeRate) : num(remoteSettings.exchange_rate),
      partnerShareMode: text(remoteSettings.partner_share_mode) === 'capital' ? 'capital' : (current?.partnerShareMode ?? 'fixed'),
      deliveryFee: remoteSettings.delivery_fee == null ? (current?.deliveryFee ?? DEFAULT_SETTINGS.deliveryFee) : num(remoteSettings.delivery_fee),
      cashDrawerAuto: remoteSettings.cash_drawer_auto == null ? current?.cashDrawerAuto : Boolean(remoteSettings.cash_drawer_auto),
      modules: settingsPending
        ? (current?.modules || (remoteSettings.modules as AppSettings['modules']) || DEFAULT_SETTINGS.modules)
        : ((remoteSettings.modules as AppSettings['modules']) || current?.modules || DEFAULT_SETTINGS.modules),
      creditRules: (remoteSettings.credit_rules as AppSettings['creditRules']) || current?.creditRules,
      printRules: (remoteSettings.print_rules as AppSettings['printRules']) || current?.printRules,
      payroll: (remoteSettings.payroll as AppSettings['payroll']) || current?.payroll,
      pdf: (remoteSettings.pdf as AppSettings['pdf']) || current?.pdf || DEFAULT_SETTINGS.pdf,
      pdfByKind: (remoteSettings.pdf_by_kind as AppSettings['pdfByKind']) || current?.pdfByKind,
      ticket: (remoteSettings.ticket as AppSettings['ticket']) || current?.ticket || DEFAULT_SETTINGS.ticket,
      printer: (remoteSettings.printer as AppSettings['printer']) || current?.printer,
      folio: (remoteSettings.folio as AppSettings['folio']) || current?.folio,
      measureUnits: mergeCatalogRecords(current?.measureUnits, remoteSettings.measure_units as AppSettings['measureUnits'], current?.catalogTombstones?.units, settingsPending),
      sizeGroups: (remoteSettings.size_groups as AppSettings['sizeGroups']) || current?.sizeGroups,
      deliveryZones: mergeCatalogRecords(current?.deliveryZones, remoteSettings.delivery_zones as AppSettings['deliveryZones'], current?.catalogTombstones?.zones, settingsPending),
      vehicles: mergeCatalogRecords(current?.vehicles, remoteSettings.vehicles as AppSettings['vehicles'], current?.catalogTombstones?.vehicles, settingsPending),
      catalogTombstones: current?.catalogTombstones,
      email: (remoteSettings.email as AppSettings['email']) || current?.email,
      macros: (remoteSettings.macros as AppSettings['macros']) || current?.macros,
      posStyle: (text(extra.pos_style) || current?.posStyle || DEFAULT_SETTINGS.posStyle) as AppSettings['posStyle'],
      quoteNote: text(extra.quote_note) || current?.quoteNote,
      showQuoteNote: extra.show_quote_note == null ? current?.showQuoteNote : Boolean(extra.show_quote_note),
      sounds: extra.sounds && typeof extra.sounds === 'object' && !Array.isArray(extra.sounds) ? extra.sounds as AppSettings['sounds'] : current?.sounds,
    }
    await db.settings.put(normalizeSettings(next))
    pulled += 1
  }

  await ensureCatalog()
  await cleanupDuplicateSales()
  const { db: database } = await import('./database')
  await database.meta.put({ key: 'last-pull-at', value: new Date().toISOString() })
  return pulled
}

export async function pushStoreSettings(): Promise<void> {
  const supabase = getSupabase()
  if (!supabase) return
  const session = await supabase.auth.getSession()
  const { ensureEmployeeCloudTicket } = await import('../lib/employeeCloud')
  if (!session.data.session && !ensureEmployeeCloudTicket()) return
  const settings = await getSettings()
  if (!settings.negocioId && !settings.storeName && !settings.storeAddress && !settings.storePhone) return
  const negocioId = settings.negocioId || (await getNegocioId())
  const logoData = await toStoredImage(settings.logo)
  const ticketLogoData = await toStoredImage(settings.ticketLogo)
  const lightLogoData = await toStoredImage(settings.logoLight)
  const logoPath = logoData ? await uploadStoreLogo(logoData) : null
  const ticketLogoPath = ticketLogoData ? await uploadTicketLogo(ticketLogoData) : null
  const lightLogoPath = lightLogoData ? await uploadLightLogo(lightLogoData) : null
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
    ticket_reference: settings.ticketReference ?? '',
    ticket_footer: settings.ticketFooter || null,
    currency: settings.currency,
    locale: settings.locale,
    tax_enabled: settings.taxEnabled,
    tax_only_with_tax_id: settings.taxOnlyWithTaxId,
    tax_rate: settings.taxRate,
    tax_mode: settings.taxMode,
    palette: settings.palette,
    light_palette: settings.lightPalette ?? null,
    logo_path: logoPath,
    loyalty_spend_step: settings.loyaltySpendStep,
    loyalty_points_per_step: settings.loyaltyPointsPerStep,
    loyalty_point_value: settings.loyaltyPointValue,
    loyalty_min_purchase: settings.loyaltyMinPurchase,
    loyalty_expire_days: settings.loyaltyExpireDays,
    dual_currency: settings.dualCurrency,
    secondary_currency: settings.secondaryCurrency,
    exchange_rate: settings.exchangeRate,
    partner_share_mode: settings.partnerShareMode,
    delivery_fee: settings.deliveryFee,
    cash_drawer_auto: Boolean(settings.cashDrawerAuto),
    modules: settings.modules,
    credit_rules: settings.creditRules ?? {},
    print_rules: settings.printRules ?? {},
    payroll: settings.payroll ?? {},
    pdf: settings.pdf,
    pdf_by_kind: settings.pdfByKind ?? {},
    ticket: settings.ticket,
    printer: settings.printer ?? {},
    folio: settings.folio ?? {},
    measure_units: settings.measureUnits ?? [],
    size_groups: settings.sizeGroups ?? [],
    delivery_zones: settings.deliveryZones ?? [],
    vehicles: settings.vehicles ?? [],
    email: settings.email ?? {},
    macros: settings.macros ?? {},
    extra_data: {
      ticket_reference: settings.ticketReference ?? '',
      tax_only_with_tax_id: settings.taxOnlyWithTaxId,
      light_palette: settings.lightPalette ?? null,
      logo_path: logoPath,
      ticket_logo_path: ticketLogoPath,
      light_logo_path: lightLogoPath,
      logo_data: logoData ?? null,
      ticket_logo_data: ticketLogoData ?? null,
      light_logo_data: lightLogoData ?? null,
      theme_mode: settings.themeMode ?? null,
      pos_style: settings.posStyle,
      quote_note: settings.quoteNote ?? null,
      show_quote_note: Boolean(settings.showQuoteNote),
      sounds: settings.sounds ?? null,
    },
  }, { onConflict: ['id'] })
  if (written.error) throw written.error
  const latest = await getSettings()
  await db.settings.put({
    ...latest,
    measureUnits: clearCatalogPending(latest.measureUnits),
    deliveryZones: clearCatalogPending(latest.deliveryZones),
    vehicles: clearCatalogPending(latest.vehicles),
    catalogTombstones: undefined,
  })
  const { clearSettingsPendingSync } = await import('./cloudNotice')
  await clearSettingsPendingSync()
}
