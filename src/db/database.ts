import { rememberFolio } from '../lib/folio'
import { rememberWeightUnit } from '../lib/logistics'
import Dexie, { type Table } from 'dexie'
import { DEFAULT_MODULES, DEFAULT_PDF, DEFAULT_TICKET } from '../types'
import { DEFAULT_PRINT_RULES } from '../lib/printRules'
import { normalizeSettings } from '../lib/settings'
import { DEFAULT_SOUND_SETTINGS, rememberSoundSettings } from '../lib/soundEffects'
import type {
  Warranty,
  Campaign,
  PayrollEmployee,
  PayrollPayment,
  LeaveRequest,
  DeliveryPickup,
  AppSettings,
  AppUser,
  CashMovement,
  BackupRecord,
  CapitalMove,
  CashShift,
  Category,
  Combo,
  CreditAccount,
  CreditPayment,
  Customer,
  HeldCart,
  MetaEntry,
  Partner,
  Product,
  Purchase,
  Quote,
  Sale,
  SaleReturn,
  StaffRole,
  StockMove,
  Supplier,
  SupplierPayment,
  SyncQueueItem,
  Warehouse,
  WarehouseStock,
} from '../types'

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'main',
  storeName: '',
  storeTagline: '',
  storeAddress: '',
  storePhone: '',
  taxId: '',
  ticketWidth: 80,
  ticketReference: '',
  ticketFooter: 'Gracias por su compra',
  currency: 'MXN',
  locale: 'es-MX',
  taxEnabled: true,
  taxOnlyWithTaxId: false,
  taxRate: 0,
  taxMode: 'additional',
  palette: 'cyan',
  loyaltySpendStep: 10,
  loyaltyPointsPerStep: 1,
  loyaltyPointValue: 0.5,
  loyaltyMinPurchase: 0,
  loyaltyExpireDays: 0,
  dualCurrency: false,
  secondaryCurrency: 'USD',
  exchangeRate: 7.8,
  partnerShareMode: 'fixed',
  modules: { ...DEFAULT_MODULES },
  backupEvery: 24,
  backupUnit: 'hours',
  deliveryFee: 0,
  deliveryZones: [],
  pdf: { ...DEFAULT_PDF },
  ticket: { ...DEFAULT_TICKET },
  printRules: { ...DEFAULT_PRINT_RULES },
  backupContinuous: true,
  backupOnExit: true,
  autoSync: true,
  lightPalette: 'snow',
  posStyle: 'classic',
  sounds: { ...DEFAULT_SOUND_SETTINGS },
}

export class FerrePOSDatabase extends Dexie {
  products!: Table<Product, number>
  sales!: Table<Sale, number>
  credits!: Table<CreditAccount, number>
  creditPayments!: Table<CreditPayment, number>
  shifts!: Table<CashShift, number>
  cashMovements!: Table<CashMovement, number>
  suppliers!: Table<Supplier, number>
  purchases!: Table<Purchase, number>
  stockMoves!: Table<StockMove, number>
  syncQueue!: Table<SyncQueueItem, number>
  settings!: Table<AppSettings, string>
  meta!: Table<MetaEntry, string>
  users!: Table<AppUser, number>
  partners!: Table<Partner, number>
  customers!: Table<Customer, number>
  quotes!: Table<Quote, number>
  returns!: Table<SaleReturn, number>
  categories!: Table<Category, number>
  warehouses!: Table<Warehouse, number>
  warehouseStocks!: Table<WarehouseStock, number>
  supplierPayments!: Table<SupplierPayment, number>
  capitalMoves!: Table<CapitalMove, number>
  roles!: Table<StaffRole, number>
  backups!: Table<BackupRecord, number>
  heldCarts!: Table<HeldCart, number>
  combos!: Table<Combo, number>
  warranties!: Table<Warranty, number>
  deliveryPickups!: Table<DeliveryPickup, number>
  payrollEmployees!: Table<PayrollEmployee, number>
  payrollPayments!: Table<PayrollPayment, number>
  leaveRequests!: Table<LeaveRequest, number>
  campaigns!: Table<Campaign, number>

  constructor() {
    super('ferrepos')
    this.version(1).stores({
      products: '++id, barcode, name, category, stock, minStock, updatedAt, syncStatus, remoteId',
      sales: '++id, createdAt, paymentMethod, syncStatus, remoteId',
      credits: '++id, customerName, updatedAt, syncStatus, remoteId',
      syncQueue: '++id, entity, localId, createdAt',
      settings: 'id',
      meta: 'key',
    })
    this.version(2)
      .stores({
        products:
          '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
        sales: '++id, createdAt, paymentMethod, shiftId, syncStatus, remoteId',
        credits: '++id, customerName, updatedAt, syncStatus, remoteId',
        shifts: '++id, status, openedAt, closedAt',
        cashMovements: '++id, shiftId, createdAt',
        suppliers: '++id, name, balance, updatedAt',
        purchases: '++id, supplierId, createdAt, paymentStatus',
        stockMoves: '++id, productId, createdAt, type',
        syncQueue: '++id, entity, localId, createdAt',
        settings: 'id',
        meta: 'key',
      })
      .upgrade(async (tx) => {
        await tx
          .table('products')
          .toCollection()
          .modify((product: Product) => {
            product.brand = product.brand || 'Genérica'
            product.warehouse = product.warehouse || 'Principal'
            product.wholesalePrice =
              product.wholesalePrice || Math.round(product.salePrice * 0.9 * 100) / 100
            product.wholesaleMinQty = product.wholesaleMinQty || 6
          })
      })
    this.version(3).stores({
      products:
        '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
      sales: '++id, createdAt, paymentMethod, shiftId, customerId, syncStatus, remoteId',
      credits: '++id, customerName, updatedAt, syncStatus, remoteId',
      shifts: '++id, status, openedAt, closedAt',
      cashMovements: '++id, shiftId, createdAt',
      suppliers: '++id, name, balance, updatedAt',
      purchases: '++id, supplierId, createdAt, paymentStatus',
      stockMoves: '++id, productId, createdAt, type',
      syncQueue: '++id, entity, localId, createdAt',
      settings: 'id',
      meta: 'key',
      users: '++id, username, role, active',
      partners: '++id, name, active',
      customers: '++id, name, phone, points, updatedAt',
      quotes: '++id, customerId, createdAt, status',
    })
    this.version(4).stores({
      products:
        '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
      sales: '++id, createdAt, paymentMethod, shiftId, customerId, syncStatus, remoteId',
      credits: '++id, customerName, updatedAt, syncStatus, remoteId',
      creditPayments: '++id, customerId, customerName, createdAt',
      shifts: '++id, status, openedAt, closedAt',
      cashMovements: '++id, shiftId, createdAt',
      suppliers: '++id, name, balance, updatedAt',
      purchases: '++id, supplierId, createdAt, paymentStatus',
      stockMoves: '++id, productId, createdAt, type',
      syncQueue: '++id, entity, localId, createdAt',
      settings: 'id',
      meta: 'key',
      users: '++id, username, role, active',
      partners: '++id, name, active',
      customers: '++id, name, phone, points, updatedAt',
      quotes: '++id, customerId, createdAt, status',
    })
    this.version(5)
      .stores({
        products:
          '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
        sales: '++id, createdAt, paymentMethod, shiftId, customerId, cashierId, syncStatus, remoteId',
        credits: '++id, customerName, updatedAt, syncStatus, remoteId',
        creditPayments: '++id, customerId, customerName, shiftId, createdAt',
        shifts: '++id, status, openedAt, closedAt',
        cashMovements: '++id, shiftId, createdAt, kind',
        suppliers: '++id, name, balance, updatedAt',
        purchases: '++id, supplierId, createdAt, paymentStatus',
        stockMoves: '++id, productId, createdAt, type',
        syncQueue: '++id, entity, localId, createdAt',
        settings: 'id',
        meta: 'key',
        users: '++id, username, role, active',
        partners: '++id, name, active',
        customers: '++id, name, phone, points, updatedAt',
        quotes: '++id, customerId, createdAt, status',
        returns: '++id, saleId, shiftId, createdAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('cashMovements')
          .toCollection()
          .modify((movement: CashMovement) => {
            movement.kind = movement.kind || 'out'
          })
      })
    this.version(6)
      .stores({
        products:
          '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
        sales: '++id, createdAt, paymentMethod, shiftId, customerId, cashierId, syncStatus, remoteId',
        credits: '++id, customerName, updatedAt, syncStatus, remoteId',
        creditPayments: '++id, customerId, customerName, shiftId, createdAt',
        shifts: '++id, status, openedAt, closedAt',
        cashMovements: '++id, shiftId, createdAt, kind',
        suppliers: '++id, name, balance, updatedAt',
        purchases: '++id, supplierId, createdAt, paymentStatus',
        stockMoves: '++id, productId, createdAt, type',
        syncQueue: '++id, entity, localId, createdAt',
        settings: 'id',
        meta: 'key',
        users: '++id, username, role, active',
        partners: '++id, name, active',
        customers: '++id, name, phone, points, updatedAt',
        quotes: '++id, customerId, createdAt, status',
        returns: '++id, saleId, shiftId, createdAt',
        categories: '++id, name',
        warehouses: '++id, name, active',
        warehouseStocks: '++id, productId, warehouseId, [productId+warehouseId]',
        supplierPayments: '++id, supplierId, createdAt',
      })
      .upgrade(async (tx) => {
        const now = Date.now()
        const products = await tx.table('products').toArray()
        const warehouseNames = new Set<string>(['Principal', 'Bodega'])
        const categoryNames = new Set<string>(['General'])
        for (const product of products) {
          warehouseNames.add(product.warehouse || 'Principal')
          categoryNames.add(product.category || 'General')
        }
        const warehouseIds = new Map<string, number>()
        for (const name of warehouseNames) {
          const id = await tx.table('warehouses').add({ name, active: true, updatedAt: now })
          warehouseIds.set(name, id as number)
        }
        for (const name of categoryNames) {
          await tx.table('categories').add({ name, updatedAt: now })
        }
        for (const product of products) {
          const warehouseId = warehouseIds.get(product.warehouse || 'Principal')
          if (!product.id || !warehouseId) continue
          await tx.table('warehouseStocks').add({
            productId: product.id,
            warehouseId,
            qty: product.stock || 0,
            updatedAt: now,
          })
          await tx.table('products').update(product.id, {
            unit: product.unit || 'Unidad',
            packSize: product.packSize || 0,
            packPrice: product.packPrice || 0,
            packLabel: product.packLabel || 'Caja',
          })
        }
      })
    this.version(7).stores({
      products:
        '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
      sales: '++id, createdAt, paymentMethod, shiftId, customerId, cashierId, syncStatus, remoteId',
      credits: '++id, customerName, updatedAt, syncStatus, remoteId',
      creditPayments: '++id, customerId, customerName, shiftId, createdAt',
      shifts: '++id, status, openedAt, closedAt',
      cashMovements: '++id, shiftId, createdAt, kind',
      suppliers: '++id, name, balance, updatedAt',
      purchases: '++id, supplierId, createdAt, paymentStatus',
      stockMoves: '++id, productId, createdAt, type',
      syncQueue: '++id, entity, localId, createdAt',
      settings: 'id',
      meta: 'key',
      users: '++id, username, role, active, roleId',
      partners: '++id, name, active',
      customers: '++id, name, phone, points, updatedAt',
      quotes: '++id, customerId, createdAt, status',
      returns: '++id, saleId, shiftId, createdAt',
      categories: '++id, name',
      warehouses: '++id, name, active',
      warehouseStocks: '++id, productId, warehouseId, [productId+warehouseId]',
      supplierPayments: '++id, supplierId, createdAt',
      capitalMoves: '++id, partnerId, createdAt',
      roles: '++id, name',
      backups: '++id, createdAt',
    }).upgrade(async (tx) => {
      const admins = await tx.table('users').where('role').equals('admin').toArray()
      const primary = admins.sort((a: { id?: number }, b: { id?: number }) => (a.id ?? 0) - (b.id ?? 0))[0]
      if (primary?.id) await tx.table('users').update(primary.id, { primaryAdmin: true })
    })
    this.version(8).stores({
      heldCarts: '++id, createdAt',
    })
    this.version(9).stores({
      combos: '++id, name, endsAt',
    })
    this.version(10).stores({
      warranties: '++id, saleId, status, createdAt',
      deliveryPickups: '++id, saleId, createdAt',
    })
    this.version(11).stores({
      payrollEmployees: '++id, userId',
      payrollPayments: '++id, kind, userId, partnerId, createdAt',
      leaveRequests: '++id, userId, status, createdAt',
    })
    this.version(12).stores({
      payrollPayments: '++id, kind, userId, employeeId, partnerId, createdAt',
    })
    this.version(13).stores({
      campaigns: '++id, couponCode, endsAt, updatedAt',
    })
    this.version(14).stores({
      products:
        '++id, barcode, name, category, brand, warehouse, stock, minStock, expiresAt, updatedAt, syncStatus, remoteId',
      sales: '++id, createdAt, paymentMethod, shiftId, customerId, cashierId, syncStatus, remoteId',
      credits: '++id, customerName, updatedAt, syncStatus, remoteId',
      creditPayments: '++id, customerId, customerName, shiftId, createdAt',
      shifts: '++id, status, openedAt, closedAt',
      cashMovements: '++id, shiftId, createdAt, kind',
      suppliers: '++id, name, balance, updatedAt',
      purchases: '++id, supplierId, createdAt, paymentStatus',
      stockMoves: '++id, productId, createdAt, type',
      syncQueue: '++id, entity, localId, createdAt',
      settings: 'id',
      meta: 'key',
      users: '++id, username, role, active, roleId',
      partners: '++id, name, active',
      customers: '++id, name, phone, points, updatedAt',
      quotes: '++id, customerId, createdAt, status',
      returns: '++id, saleId, shiftId, createdAt',
      categories: '++id, name',
      warehouses: '++id, name, active',
      warehouseStocks: '++id, productId, warehouseId, [productId+warehouseId]',
      supplierPayments: '++id, supplierId, createdAt',
      capitalMoves: '++id, partnerId, createdAt',
      roles: '++id, name',
      backups: '++id, createdAt',
      heldCarts: '++id, createdAt',
      combos: '++id, name, endsAt',
      warranties: '++id, saleId, status, createdAt',
      deliveryPickups: '++id, saleId, createdAt',
      payrollEmployees: '++id, userId',
      payrollPayments: '++id, kind, userId, employeeId, partnerId, createdAt',
      leaveRequests: '++id, userId, status, createdAt',
      campaigns: '++id, couponCode, endsAt, updatedAt',
    })
    this.version(15).stores({
      shifts: '++id, status, openedAt, closedAt, userId',
    })
  }
}

export const db = new FerrePOSDatabase()

export async function enqueueSync(
  entity: SyncQueueItem['entity'],
  localId: number,
  operation: SyncQueueItem['operation'],
): Promise<void> {
  await db.syncQueue.add({
    entity,
    localId,
    operation,
    createdAt: Date.now(),
    attempts: 0,
  })
  const tables = {
    products: db.products,
    sales: db.sales,
    credits: db.credits,
    creditPayments: db.creditPayments,
    users: db.users,
    partners: db.partners,
    customers: db.customers,
    quotes: db.quotes,
    returns: db.returns,
    suppliers: db.suppliers,
  } as const
  const table = tables[entity as keyof typeof tables]
  const negocioId = (await db.meta.get('negocio-id'))?.value
  if (table) {
    await table.update(localId, {
      pendienteSincronizar: operation !== 'delete',
      syncStatus: 'pending',
      updatedAt: Date.now(),
      ...(negocioId ? { negocioId } : {}),
    }).catch(() => undefined)
  }
  void import('./sync').then(({ flushCloudSoon }) => flushCloudSoon()).catch(() => undefined)
}

export async function getSettings(): Promise<AppSettings> {
  const current = await db.settings.get('main')
  rememberFolio(current)
  rememberWeightUnit(current)
  if (current) {
    const next = normalizeSettings(current)
    rememberSoundSettings(next.sounds)
    return next
  }
  if (!Dexie.currentTransaction) await db.settings.put(DEFAULT_SETTINGS)
  const fallback = normalizeSettings(DEFAULT_SETTINGS)
  rememberSoundSettings(fallback.sounds)
  return fallback
}

function shiftBelongsTo(shift: CashShift, userId: number, userName?: string): boolean {
  if (shift.userId) return shift.userId === userId
  const name = (userName ?? '').trim().toLowerCase()
  if (!name) return false
  return (shift.cashier || '').trim().toLowerCase() === name || (shift.openedBy || '').trim().toLowerCase() === name
}

export async function getOpenShift(userId?: number): Promise<CashShift | undefined> {
  const { currentActor } = await import('../lib/access')
  const actor = currentActor()
  const id = userId ?? actor?.id
  const open = await db.shifts.where('status').equals('open').toArray()
  if (!id) return undefined
  const own = open.find((shift) => shift.userId === id)
  if (own) return own
  const userName = actor?.id === id ? actor.name : (await db.users.get(id))?.name
  const legacy = open.find((shift) => shiftBelongsTo(shift, id, userName))
  return legacy ? { ...legacy, userId: legacy.userId ?? id } : undefined
}

export async function assignLegacyShiftUserIds(userId: number, userName?: string): Promise<void> {
  const shifts = await db.shifts.toArray()
  for (const shift of shifts) {
    if (!shift.id || shift.userId) continue
    if (!shiftBelongsTo(shift, userId, userName)) continue
    await db.shifts.update(shift.id, { userId })
  }
}

export async function getOpenShifts(): Promise<CashShift[]> {
  return db.shifts.where('status').equals('open').toArray()
}
