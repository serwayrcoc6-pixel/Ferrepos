export type StoredImage = string | Blob
export type PaymentMethod = 'cash' | 'card' | 'transfer' | 'credit' | 'cod'
export type DiscountMode = 'amount' | 'percent'
export type SyncStatus = 'pending' | 'synced' | 'error'

export interface TenantFields {
  negocioId?: string
  pendienteSincronizar?: boolean
}
export type TicketWidth = 58 | 80
export type PriceMode = 'public' | 'wholesale' | 'pack'
export type MeasureUnit = string
export type WeightUnit = 'kg' | 'lb'
export type SaleUnit = 'unit' | 'pack'


export const UNIT_LABELS: Record<MeasureUnit, string> = {
  Unidad: 'Unidad',
  Libra: 'Libras',
  Metro: 'Metros',
  Caja: 'Caja',
  Saco: 'Sacos',
  Quintal: 'Quintales',
  Galón: 'Galones',
  Tonelada: 'Toneladas',
}

export const UNIT_PRICE_LABELS: Record<MeasureUnit, string> = {
  Unidad: 'Precio unitario',
  Libra: 'Precio por libra',
  Metro: 'Precio por metro / medida',
  Caja: 'Precio por unidad suelta',
  Saco: 'Precio por saco',
  Quintal: 'Precio por quintal',
  Galón: 'Precio por galón',
  Tonelada: 'Precio por tonelada',
}

export interface UnitDefinition {
  id: string
  name: string
  abbreviation: string
  factor: number
  base: string
  active: boolean
  updatedAt?: number
  pendingSync?: boolean
}

export interface SizeGroup {
  id: string
  name: string
  sizes: string[]
  active: boolean
}

export interface DeliveryZone {
  id: string
  name: string
  rate: number
  note?: string
  active: boolean
  updatedAt?: number
  pendingSync?: boolean
}

export interface Vehicle {
  id: string
  name: string
  capacityKg: number
  tripRate: number
  active: boolean
  updatedAt?: number
  pendingSync?: boolean
}

export interface CatalogTombstones {
  units?: Record<string, number>
  zones?: Record<string, number>
  vehicles?: Record<string, number>
}

export type FreightMode = 'zone' | 'trip' | 'manual'

export const FREIGHT_MODE_LABELS: Record<FreightMode, string> = {
  zone: 'Por zona',
  trip: 'Por viaje',
  manual: 'Editable',
}

export interface FreightInfo {
  zoneId?: string
  zoneName?: string
  vehicleId?: string
  vehicleName?: string
  mode: FreightMode
  weightKg: number
  trips: number
  rate: number
}

export function baseUnit(unit?: MeasureUnit): string {
  return !unit || unit === 'Caja' ? 'Unidad' : unit
}
export type PurchasePayment = 'paid' | 'credit'
export type ShiftStatus = 'open' | 'closed'
export type StockMoveType = 'in' | 'out'
export type UserRole = 'admin' | 'employee'
export type TaxMode = 'included' | 'additional'
export type PaletteId = 'cyan' | 'emerald' | 'violet' | 'amber' | 'rose' | 'industrial' | 'black' | 'titanium' | 'light' | 'snow' | 'executive' | 'sand'
export type PartnerShareMode = 'fixed' | 'capital'
export type BackupUnit = 'hours' | 'days'
export type ThemeMode = 'light' | 'dark' | 'auto' | 'system'
export type DeliveryMode = 'pickup' | 'delivery'
export type PosStyle = 'classic' | 'split' | 'compact' | 'counter' | 'touch' | 'keyboard'

export const POS_STYLES: { id: PosStyle; label: string; hint: string }[] = [
  { id: 'classic', label: 'Lateral clásico', hint: 'Catálogo amplio y carrito angosto a la derecha.' },
  { id: 'split', label: 'Pantalla dividida ancha', hint: 'Mitad catálogo y mitad carrito con cobro en dos columnas.' },
  { id: 'compact', label: 'Vista rápida con teclado numérico', hint: 'Lista rápida y teclado numérico grande para cantidades y cobro.' },
  { id: 'counter', label: 'Mostrador Ferretero', hint: 'Tabla compacta para cambiar cantidades rápidas de tornillos y material.' },
  { id: 'touch', label: 'Pantalla Táctil Grande', hint: 'Botones amplios para tablet o celular.' },
  { id: 'keyboard', label: 'Modo Teclado Rápido', hint: 'Buscador gigante arriba y resumen directo abajo.' },
]

export interface ModuleFlags {
  expirations: boolean
  loyalty: boolean
  dualCurrency: boolean
  quotes: boolean
  partners: boolean
  returns: boolean
  partialDelivery: boolean
  quoteConversion: boolean
  posCategories: boolean
  posBestSellers: boolean
  posAdvanced: boolean
  posCalculator: boolean
  posHeldCarts: boolean
  posDelivery: boolean
  multiWarehouse: boolean
  macros: boolean
  sizes: boolean
  cod: boolean
  payroll: boolean
  campaigns: boolean
  pos: boolean
  sales: boolean
  cash: boolean
  inventory: boolean
  categories: boolean
  purchases: boolean
  clients: boolean
  reports: boolean
  reportSummary: boolean
  reportSales: boolean
  reportProfits: boolean
  reportInvestment: boolean
  reportPurchases: boolean
  reportExpenses: boolean
  reportInventory: boolean
  users: boolean
  creditSettings: boolean
  freight: boolean
  units: boolean
  pdfDesign: boolean
  backups: boolean
  warehouses: boolean
}

export const DEFAULT_MODULES: ModuleFlags = {
  expirations: true,
  loyalty: true,
  dualCurrency: false,
  quotes: true,
  partners: true,
  returns: true,
  partialDelivery: true,
  quoteConversion: true,
  posCategories: true,
  posBestSellers: true,
  posAdvanced: true,
  posCalculator: true,
  posHeldCarts: true,
  posDelivery: true,
  multiWarehouse: true,
  macros: true,
  sizes: true,
  cod: false,
  payroll: true,
  campaigns: true,
  pos: true,
  sales: true,
  cash: true,
  inventory: true,
  categories: true,
  purchases: true,
  clients: true,
  reports: true,
  reportSummary: true,
  reportSales: true,
  reportProfits: true,
  reportInvestment: true,
  reportPurchases: true,
  reportExpenses: true,
  reportInventory: true,
  users: true,
  creditSettings: true,
  freight: true,
  units: true,
  pdfDesign: true,
  backups: true,
  warehouses: true,
}
export type QuoteStatus = 'open' | 'converted'
export type CashMoveKind = 'in' | 'out'
export type SalePayStatus = 'paid' | 'debt'
export type ShiftCloseMode = 'withdraw_all' | 'leave_float'

export const PERMISSION_LABELS = {
  reports: 'Ver',
  reportCreate: 'Crear',
  reportEdit: 'Editar',
  reportDelete: 'Eliminar',
  reportPay: 'Abonar',
  reportExport: 'Exportar',
  reportSummary: 'Reporte de Resumen',
  reportSales: 'Reporte de Ventas',
  reportProfits: 'Reporte de Ganancias',
  reportInvestment: 'Reporte de Inversión',
  reportPurchases: 'Reporte de Compras',
  reportExpenses: 'Reporte de Gastos',
  reportInventory: 'Reporte de Inventario',
  marginsSummary: 'Márgenes y Ganancias en Resumen',
  pos: 'Crear',
  posDiscount: 'Aplicar descuentos',
  posWholesale: 'Cambiar a precio por mayor',
  posCredit: 'Vender a crédito',
  posDelivery: 'Envío a domicilio',
  creditOverride: 'Autorizar crédito a clientes con mora',
  sales: 'Ver',
  salesEdit: 'Editar',
  salesDelete: 'Eliminar',
  salesPay: 'Abonar',
  salesExport: 'Exportar',
  salesReturns: 'Registrar devoluciones',
  salesWarranties: 'Gestionar garantías',
  salesDeliveries: 'Entregas por partes',
  returns: 'Devoluciones y garantías',
  expirations: 'Vencimientos',
  marginsSales: 'Márgenes y Ganancias en Ventas',
  cash: 'Ver',
  cashCreate: 'Crear',
  cashEdit: 'Editar',
  cashDelete: 'Eliminar',
  expenses: 'Abonar',
  cashExport: 'Exportar',
  cashDrawer: 'Abrir cajón de dinero',
  inventory: 'Ver catálogo',
  productCreate: 'Agregar producto',
  productEdit: 'Editar nombre/foto',
  editPrices: 'Editar precio venta',
  editCost: 'Editar costo',
  productDelete: 'Eliminar producto',
  profits: 'Ver costo/margen/ganancias',
  stockAdjust: 'Ajustar/aumentar stock',
  stockDecrease: 'Disminuir stock',
  combos: 'Gestionar Combos/Promociones',
  warehouses: 'Almacenes y traslados',
  categories: 'Ver',
  categoryCreate: 'Agregar',
  categoryEdit: 'Editar',
  categoryDelete: 'Eliminar',
  purchases: 'Ver',
  purchaseCreate: 'Crear',
  suppliers: 'Editar',
  purchaseDelete: 'Eliminar',
  supplierPayments: 'Abonar',
  purchaseExport: 'Exportar',
  clients: 'Ver',
  clientCreate: 'Crear',
  clientEdit: 'Editar',
  clientDelete: 'Eliminar',
  creditPayments: 'Abonar',
  clientExport: 'Exportar',
  campaigns: 'Publicidad y Campañas',
  quotes: 'Ver cotizaciones',
  quoteConvert: 'Convertir cotización en venta',
  adminView: 'Ver',
  adminCreate: 'Crear',
  adminEdit: 'Editar',
  adminDelete: 'Eliminar',
  adminPay: 'Abonar',
  adminExport: 'Exportar',
  settings: 'Cambiar configuración',
  creditSettings: 'Configurar reglas de Crédito / Fiado',
  freight: 'Configurar Fletes y Entregas',
  units: 'Configurar Unidades de Medida',
  users: 'Administrar usuarios',
  partners: 'Socios',
  payroll: 'Nómina',
  pdfDesign: 'Diseño de PDF',
  backups: 'Respaldo y Sincronización',
  settingsNegocio: 'Negocio / Unidades',
  settingsMonedas: 'Monedas e impuestos',
  settingsPuntos: 'Puntos',
  settingsTicket: 'Ticket y Documentos',
  settingsPos: 'Punto de Venta',
  settingsMacros: 'Comandos y Macros Rápidos',
  settingsCotizaciones: 'Cotizaciones',
  settingsCorreo: 'Correo y Notificaciones',
  settingsApariencia: 'Apariencia',
  settingsModulos: 'Módulos',
  settingsArchivo: 'Archivo histórico',
  settingsSonidos: 'Configurar sonidos del sistema',
  systemReset: 'Permitir vaciar/reiniciar datos del sistema',
} as const

export type Permission = keyof typeof PERMISSION_LABELS

export const ALL_PERMISSIONS = Object.keys(PERMISSION_LABELS) as Permission[]

export const PERMISSION_HINTS: Partial<Record<Permission, string>> = {
  pos: 'Registrar ventas en el Punto de Venta',
  salesEdit: 'Corregir datos de entrega de una venta',
  salesDelete: 'Anular ventas y devolver el stock',
  salesPay: 'Cobrar pagos contra entrega y abonos',
  creditOverride: 'Permite vender a crédito a un cliente con cuota vencida, con el PIN de quien autoriza',
  salesExport: 'Descargar PDF y Excel',
  cashCreate: 'Abrir turnos',
  cashEdit: 'Cerrar turnos',
  cashDelete: 'Borrar movimientos manuales',
  expenses: 'Entradas y salidas de efectivo',
  cashExport: 'Descargar el historial de turnos',
  cashDrawer: 'Abrir la gaveta manualmente con F10 sin registrar una venta',
  campaigns: 'Crear campañas, cupones y enviarlos por correo a clientes',
  purchaseCreate: 'Registrar compras',
  suppliers: 'Crear y editar proveedores',
  purchaseDelete: 'Anular compras',
  supplierPayments: 'Abonar a proveedores',
  purchaseExport: 'Descargar Excel',
  creditPayments: 'Abonos de fiado',
  clientExport: 'Descargar Excel',
  reportCreate: 'Registrar gastos',
  reportEdit: 'Corregir gastos',
  reportDelete: 'Borrar gastos',
  reportPay: 'Registrar abonos desde reportes',
  reportExport: 'Descargar PDF y Excel',
  adminCreate: 'Usuarios, zonas, vehículos, unidades y tallas',
  adminEdit: 'Modificar registros y configuración',
  adminDelete: 'Borrar registros',
  adminPay: 'Registrar abonos desde Crédito / Fiado y pagar nómina',
  adminExport: 'Descargar la lista de usuarios y comprobantes de nómina',
  payroll: 'Ver y gestionar la nómina de empleados',
  settingsSonidos: 'Activa, silencia y prueba los sonidos del punto de venta',
  systemReset: 'Borra todos los datos de prueba. Solo el administrador principal puede concederlo.',
}

export interface PermissionGroup {
  id: string
  label: string
  parent?: Permission
  children: Permission[]
  extra?: Permission[]
}

export const PERMISSION_TREE: PermissionGroup[] = [
  { id: 'inventory', label: 'Productos', parent: 'inventory', children: ['productCreate', 'productEdit', 'editPrices', 'editCost', 'productDelete', 'profits', 'stockAdjust', 'stockDecrease', 'combos'], extra: ['warehouses', 'expirations'] },
  { id: 'categories', label: 'Categorías', parent: 'categories', children: ['categoryCreate', 'categoryEdit', 'categoryDelete'] },
  { id: 'sales', label: 'Ventas', parent: 'sales', children: ['pos', 'salesEdit', 'salesDelete', 'salesPay', 'salesExport'], extra: ['posDiscount', 'posWholesale', 'posCredit', 'posDelivery', 'creditOverride', 'returns', 'salesReturns', 'salesWarranties', 'salesDeliveries', 'marginsSales'] },
  { id: 'cash', label: 'Caja', parent: 'cash', children: ['cashCreate', 'cashEdit', 'cashDelete', 'expenses', 'cashExport'], extra: ['cashDrawer'] },
  { id: 'purchases', label: 'Compras', parent: 'purchases', children: ['purchaseCreate', 'suppliers', 'purchaseDelete', 'supplierPayments', 'purchaseExport'] },
  { id: 'clients', label: 'Clientes', parent: 'clients', children: ['clientCreate', 'clientEdit', 'clientDelete', 'creditPayments', 'clientExport'] },
  { id: 'quotes', label: 'Cotizaciones', parent: 'quotes', children: ['quoteConvert'] },
  { id: 'reports', label: 'Reportes', parent: 'reports', children: ['reportCreate', 'reportEdit', 'reportDelete', 'reportPay', 'reportExport'], extra: ['reportSummary', 'reportSales', 'reportProfits', 'reportInvestment', 'reportPurchases', 'reportExpenses', 'reportInventory', 'marginsSummary'] },
  { id: 'admin', label: 'Administración', parent: 'adminView', children: ['adminCreate', 'adminEdit', 'adminDelete', 'adminPay', 'adminExport'], extra: ['users', 'partners', 'payroll', 'campaigns', 'creditSettings', 'freight', 'units', 'pdfDesign', 'backups', 'settings', 'systemReset'] },
  { id: 'settingsTabs', label: 'Pestañas de Configuración', parent: 'settings', children: ['settingsNegocio', 'settingsMonedas', 'settingsPuntos', 'settingsTicket', 'settingsPos', 'settingsMacros', 'settingsCotizaciones', 'settingsCorreo', 'settingsApariencia', 'settingsModulos', 'settingsArchivo', 'settingsSonidos'] },
]

export const EMPLOYEE_PERMISSIONS: Permission[] = [
  'pos', 'posDiscount', 'posWholesale', 'posCredit', 'posDelivery',
  'sales', 'salesEdit', 'salesPay', 'salesExport', 'returns', 'salesReturns', 'salesWarranties', 'salesDeliveries',
  'cash', 'cashCreate', 'cashEdit', 'cashExport',
  'inventory', 'productEdit', 'stockAdjust', 'stockDecrease', 'productDelete', 'warehouses', 'expirations',
  'categories', 'categoryCreate', 'categoryEdit', 'categoryDelete',
  'clients', 'clientCreate', 'clientEdit', 'creditPayments', 'clientExport',
  'quotes', 'quoteConvert',
]

export interface Product {
  id?: number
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
  photo?: StoredImage
  createdAt: number
  updatedAt: number
  syncStatus: SyncStatus
  remoteId?: string
  remoteStock?: number
  negocioId?: string
  pendienteSincronizar?: boolean
}

export interface SaleLine {
  productId: number
  barcode: string
  name: string
  qty: number
  unitPrice: number
  purchasePrice: number
  priceMode: PriceMode
  priceManual?: boolean
  saleUnit?: SaleUnit
  packSize?: number
  baseQty?: number
  unitLabel?: string
  comboId?: number
  promoId?: number
  regularPrice?: number
  components?: ComboItem[]
  warrantyDays?: number
}

export interface ComboItem {
  productId: number
  name: string
  qty: number
}

export interface Combo {
  id?: number
  name: string
  items: ComboItem[]
  price: number
  kind?: 'combo' | 'product'
  discountType?: 'fixed' | 'percent'
  discountPercent?: number
  startsAt: string
  endsAt: string
  active: boolean
  updatedAt: number
}

export interface Sale {
  id?: number
  createdAt: number
  shiftId?: number
  cashierId?: number
  cashierName?: string
  customerId?: number
  items: SaleLine[]
  subtotal: number
  discountMode: DiscountMode
  discountValue: number
  discountAmount: number
  couponId?: number
  couponCode?: string
  pointsRedeemed?: number
  pointsDiscount?: number
  storeCreditUsed?: number
  taxRate?: number
  taxMode?: TaxMode
  taxAmount?: number
  total: number
  paymentMethod: PaymentMethod
  amountPaid: number
  change: number
  customerName?: string
  customerPhone?: string
  pointsEarned?: number
  pointsBalance?: number
  pointsExpireAt?: number
  pointsValidDays?: number
  customerTaxId?: string
  partialDelivery?: boolean
  quoteId?: number
  exchangeRate?: number
  secondaryCurrency?: string
  secondaryTotal?: number
  warehouseName?: string
  deliveryMode?: DeliveryMode
  deliveryAt?: number
  deliveryStatus?: 'pending' | 'delivered'
  deliveredAt?: number
  deliveryFee?: number
  freight?: FreightInfo
  creditPlan?: CreditPlan
  cod?: CodInfo
  syncStatus: SyncStatus
  remoteId?: string
  uid?: string
  negocioId?: string
  pendienteSincronizar?: boolean
}

export interface CodInfo {
  status: 'pending' | 'collected'
  amount?: number
  method?: DownPaymentMethod
  collectedAt?: number
  collectedBy?: string
  shiftId?: number
}

export interface HeldCart {
  id?: number
  label: string
  createdAt: number
  items: SaleLine[]
  warehouseName: string
  discountMode: DiscountMode
  discountValue: string
  paymentMethod: PaymentMethod
  customerId: string
  customerName: string
  customerPhone: string
  pointsToRedeem: string
  deliveryMode: DeliveryMode
  deliveryAt: string
  deliveryFee: string
  freight?: FreightInfo
  partialDelivery?: boolean
  quoteId?: number
  couponCode?: string
}

export type CreditFrequency = 'weekly' | 'biweekly' | 'monthly'

export const CREDIT_FREQUENCY_LABELS: Record<CreditFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
}

export interface CreditTerms {
  frequency: CreditFrequency
  installments: number
  interestRate: number
}

export interface CreditRules {
  enabled: boolean
  terms: CreditTerms
  allowPosOverride: boolean
  maxInstallments: number
  maxByFrequency?: Record<CreditFrequency, number>
  allowExceedMax?: boolean
  authorizedMaxByFrequency?: Record<CreditFrequency, number>
  interestFreeInstallments?: number
  interestRate?: number
  interestFreeByFrequency?: Record<CreditFrequency, number>
  interestRateByFrequency?: Record<CreditFrequency, number>
  extraInterestRate?: number
  requireRegistered: boolean
  blockOverdue: boolean
  graceDays?: number
  defaultLimit?: number
  frequencies?: CreditFrequency[]
}

export interface CreditInstallment {
  number: number
  dueAt: number
  amount: number
}

export interface CreditPlan extends CreditTerms {
  principal: number
  interest: number
  total: number
  schedule: CreditInstallment[]
  downPayment?: number
  downPaymentMethod?: DownPaymentMethod
}

export type DownPaymentMethod = Exclude<PaymentMethod, 'credit' | 'cod'>

export interface CreditAccount {
  id?: number
  customerName: string
  phone?: string
  balance: number
  updatedAt: number
  syncStatus: SyncStatus
  remoteId?: string
  negocioId?: string
  pendienteSincronizar?: boolean
}

export interface CreditPayment {
  id?: number
  customerId?: number
  customerName: string
  amount: number
  note?: string
  shiftId?: number
  paymentMethod?: PaymentMethod
  balanceBefore?: number
  balanceAfter?: number
  cashierName?: string
  createdAt: number
  syncStatus: SyncStatus
}

export interface SaleReturn {
  id?: number
  saleId: number
  shiftId?: number
  cashierName?: string
  customerName?: string
  items: SaleLine[]
  total: number
  refundMethod: PaymentMethod
  reason?: string
  condition?: ReturnCondition
  destination?: ReturnDestination
  customerId?: number
  creditKind?: RefundCreditKind
  refundPoints?: number
  debtApplied?: number
  storeCreditAdded?: number
  createdAt: number
  syncStatus: SyncStatus
}

export type ReturnCondition = 'intact' | 'damaged'
export type ReturnDestination = 'stock' | 'waste'
export type RefundCreditKind = 'points' | 'credit'

export const REFUND_LABELS: Record<Exclude<PaymentMethod, 'cod'>, string> = {
  cash: 'Efectivo de caja abierta',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  credit: 'Saldo a favor en puntos/crédito',
}

export interface CashShift {
  id?: number
  userId?: number
  status: ShiftStatus
  openedAt: number
  closedAt?: number
  openingAmount: number
  cashier: string
  openedBy?: string
  closedBy?: string
  handoverExpected?: number
  handoverShortage?: number
  handoverReason?: string
  handoverReviewedAt?: number
  countedCash?: number
  expectedCash?: number
  difference?: number
  cashSales?: number
  cardSales?: number
  transferSales?: number
  creditSales?: number
  customerPayments?: number
  pointsDiscount?: number
  cashInTotal?: number
  expensesTotal?: number
  returnsTotal?: number
  salesCount?: number
  closeMode?: ShiftCloseMode
  withdrawnAmount?: number
  leftForNext?: number
  note?: string
  syncStatus: SyncStatus
}

export interface CashMovement {
  id?: number
  shiftId: number
  kind?: CashMoveKind
  amount: number
  concept: string
  category?: ExpenseCategory
  payee?: string
  paymentMethod?: ExpenseMethod
  supplierPaymentId?: number
  purchaseId?: number
  payrollId?: number
  receipt?: string
  registeredBy?: string
  createdAt: number
  syncStatus: SyncStatus
}

export type ExpenseMethod = 'register' | 'cash' | 'card' | 'transfer' | 'deposit'

export const EXPENSE_METHOD_LABELS: Record<ExpenseMethod, string> = {
  register: 'Caja',
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  deposit: 'Depósito',
}

export type SupplierPayMethod = 'cash' | 'card' | 'transfer' | 'deposit'

export const SUPPLIER_PAY_LABELS: Record<SupplierPayMethod, string> = {
  cash: 'Efectivo/Caja',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  deposit: 'Depósito',
}

export const EXPENSE_CATEGORIES = ['Flete', 'Luz/Agua', 'Alquiler', 'Comida', 'Mantenimiento', 'Otro'] as const
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number]

export type PurchaseRequester = 'customer' | 'employee'

export type PurchasePayMethod = 'cash' | 'card' | 'transfer' | 'bank'

export const PURCHASE_PAY_LABELS: Record<PurchasePayMethod, string> = {
  cash: 'Efectivo/Caja',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  bank: 'Banco',
}

export interface Supplier {
  id?: number
  name: string
  phone?: string
  address?: string
  email?: string
  freightCost?: number
  balance: number
  updatedAt: number
  syncStatus: SyncStatus
}

export interface Category {
  id?: number
  name: string
  image?: StoredImage
  updatedAt: number
}

export interface Warehouse {
  id?: number
  name: string
  address?: string
  active: boolean
  updatedAt: number
}

export interface WarehouseStock {
  id?: number
  productId: number
  warehouseId: number
  qty: number
  updatedAt: number
}

export interface CapitalMove {
  id?: number
  partnerId: number
  partnerName: string
  amount: number
  note?: string
  kind?: CapitalKind
  purpose?: string
  periodFrom?: string
  periodTo?: string
  payrollFrom?: string
  payrollTo?: string
  createdAt: number
  syncStatus: SyncStatus
}

export type CapitalKind = 'merchandise' | 'capital' | 'withdrawal' | 'payout' | 'reinvest'

export const CAPITAL_LABELS: Record<CapitalKind, string> = {
  merchandise: 'Capital para mercadería',
  capital: 'Aporte de capital',
  withdrawal: 'Retiro de capital',
  payout: 'Pago de utilidades',
  reinvest: 'Utilidad reinvertida',
}

export interface StaffRole {
  id?: number
  name: string
  permissions: Permission[]
  permissionsVersion?: number
  updatedAt: number
}

export interface BackupRecord {
  id?: number
  createdAt: number
  label: string
  automatic: boolean
  continuous?: boolean
  payload: string
}

export interface SupplierPayment {
  id?: number
  supplierId: number
  supplierName: string
  amount: number
  balanceAfter: number
  paymentMethod?: SupplierPayMethod
  note?: string
  paidBy?: string
  shiftId?: number
  createdAt: number
  syncStatus: SyncStatus
}

export interface PurchaseLine {
  productId: number
  barcode: string
  name: string
  qty: number
  unitCost: number
}

export interface PurchaseSplit {
  method: PurchasePayMethod
  amount: number
}

export interface Purchase {
  id?: number
  supplierId: number
  supplierName: string
  createdAt: number
  items: PurchaseLine[]
  subtotal?: number
  freight?: number
  requesterType?: PurchaseRequester
  requesterName?: string
  createdBy?: string
  total: number
  paymentStatus: PurchasePayment
  paymentMethod?: PurchasePayMethod
  payments?: PurchaseSplit[]
  initialPayment?: number
  cod?: CodInfo
  warehouseName?: string
  onCredit?: boolean
  shiftId?: number
  balance: number
  syncStatus: SyncStatus
}

export interface StockMove {
  id?: number
  productId: number
  productName: string
  type: StockMoveType
  qty: number
  reason: string
  createdAt: number
}

export interface AppUser {
  id?: number
  name: string
  username: string
  pinSalt: string
  pinHash: string
  pinLength?: 4 | 6
  needsLocalPin?: boolean
  passwordSalt?: string
  passwordHash?: string
  tempPassword?: string
  accessPin?: string
  debeCambiarPassword?: boolean
  deviceReady?: boolean
  role: UserRole
  roleId?: number
  roleName?: string
  primaryAdmin?: boolean
  photo?: StoredImage
  theme?: ThemeMode
  phone?: string
  address?: string
  email?: string
  emailNotifications?: boolean
  extraRoleIds?: number[]
  idleLockMinutes?: 0 | 5 | 15
  permissions: Permission[]
  permissionsVersion?: number
  active: boolean
  createdAt: number
  syncStatus: SyncStatus
  negocioId?: string
  pendienteSincronizar?: boolean
  pendienteSecretos?: boolean
}

export interface Partner {
  id?: number
  name: string
  percent: number
  active: boolean
  reinvest?: boolean
  updatedAt: number
  syncStatus: SyncStatus
}

export interface Customer {
  id?: number
  name: string
  phone?: string
  address?: string
  email?: string
  taxId?: string
  points: number
  pointsExpireAt?: number
  storeCredit?: number
  creditTerms?: CreditTerms
  creditLimit?: number
  createdAt: number
  updatedAt: number
  syncStatus: SyncStatus
  negocioId?: string
  pendienteSincronizar?: boolean
}

export interface Campaign {
  id?: number
  storeName: string
  showLogo: boolean
  title: string
  body: string
  image?: StoredImage
  couponCode?: string
  discountMode: DiscountMode
  discountValue: number
  startsAt: string
  endsAt: string
  active: boolean
  audience: 'all' | 'selected'
  customerIds: number[]
  sentTo?: number[]
  sentAt?: number
  createdAt: number
  updatedAt: number
}

export interface Quote {
  id?: number
  customerId?: number
  customerName: string
  createdAt: number
  items: SaleLine[]
  subtotal: number
  discountAmount: number
  taxAmount: number
  total: number
  status: QuoteStatus
  saleId?: number
  note?: string
  sellerName?: string
  customerTaxId?: string
  customerPhone?: string
  customerAddress?: string
  deliveryMode?: DeliveryMode
  deliveryFee?: number
  freight?: FreightInfo
  showTaxInPdf?: boolean
  cod?: boolean
  taxMode?: TaxMode
  taxRate?: number
  syncStatus: SyncStatus
}

export type WarrantyStatus = 'open' | 'review' | 'replaced' | 'rejected'

export const WARRANTY_LABELS: Record<WarrantyStatus, string> = {
  open: 'Recibida',
  review: 'En revisión',
  replaced: 'Reemplazada',
  rejected: 'Rechazada',
}

export interface Warranty {
  id?: number
  saleId: number
  productId: number
  productName: string
  customerName?: string
  qty: number
  issue: string
  expiresAt: number
  status: WarrantyStatus
  resolution?: string
  createdBy?: string
  createdAt: number
  updatedAt: number
}

export interface DeliveryPickup {
  id?: number
  saleId: number
  productId: number
  productName: string
  qty: number
  receivedBy?: string
  deliveredBy?: string
  createdAt: number
}

export interface SyncQueueItem {
  id?: number
  entity:
    | 'products'
    | 'sales'
    | 'credits'
    | 'creditPayments'
    | 'shifts'
    | 'purchases'
    | 'suppliers'
    | 'users'
    | 'partners'
    | 'customers'
    | 'quotes'
    | 'returns'
  localId: number
  operation: 'upsert' | 'delete'
  createdAt: number
  attempts: number
  lastError?: string
}

export type PdfTemplate = 'modern' | 'classic' | 'minimal' | 'executive' | 'cards'

export type PdfFont = 'helvetica' | 'times' | 'courier'
export type PdfKind = 'sale' | 'quote' | 'purchase'

export interface PdfDesign {
  template: PdfTemplate
  color: string
  secondaryColor: string
  textColor: string
  background: string
  font: PdfFont
  margin: number
  showLogo: boolean
  showSeller: boolean
  footer: string
}

export const DEFAULT_PDF: PdfDesign = {
  template: 'modern',
  color: '#0e7490',
  secondaryColor: '#0e7490',
  textColor: '#111827',
  background: '#ffffff',
  font: 'helvetica',
  margin: 16,
  showLogo: true,
  showSeller: true,
  footer: 'Gracias por su preferencia.',
}

export interface TicketDesign {
  showLogo: boolean
  showTagline: boolean
  showAddress: boolean
  showPhone: boolean
  showSeller: boolean
  showCustomer: boolean
  showTax: boolean
  showPoints: boolean
  showBarcode: boolean
}

export const DEFAULT_TICKET: TicketDesign = {
  showLogo: true,
  showTagline: true,
  showAddress: true,
  showPhone: true,
  showSeller: true,
  showCustomer: true,
  showTax: true,
  showPoints: true,
  showBarcode: true,
}

export type PrintMode = 'auto' | 'ask' | 'off'
export type PrintOperation = 'sale' | 'creditPayment' | 'purchase' | 'cashIn' | 'cashOut' | 'shiftClose'

export type PrinterConnection = 'browser' | 'usb' | 'serial' | 'bluetooth'

export interface PrinterSettings {
  connection: PrinterConnection
  name: string
  baudRate: number
  cut: boolean
  vendorId?: number
  productId?: number
}

export const DEFAULT_PRINTER: PrinterSettings = { connection: 'browser', name: 'Impresión del navegador', baudRate: 9600, cut: true }

export interface AppSettings {
  id: 'main'
  negocioId?: string
  storeName: string
  storeTagline: string
  storeAddress: string
  storePhone: string
  taxId: string
  ticketWidth: TicketWidth
  ticketReference: string
  ticketFooter: string
  currency: string
  locale: string
  taxEnabled: boolean
  taxOnlyWithTaxId: boolean
  taxRate: number
  taxMode: TaxMode
  palette: PaletteId
  logo?: StoredImage
  logoLight?: StoredImage
  ticketLogo?: StoredImage
  loyaltySpendStep: number
  loyaltyPointsPerStep: number
  loyaltyPointValue: number
  loyaltyMinPurchase: number
  loyaltyExpireDays: number
  dualCurrency: boolean
  secondaryCurrency: string
  exchangeRate: number
  partnerShareMode: PartnerShareMode
  modules: ModuleFlags
  backupEvery: number
  backupUnit: BackupUnit
  deliveryFee: number
  pdf: PdfDesign
  pdfByKind?: Partial<Record<PdfKind, PdfDesign>>
  ticket: TicketDesign
  printer?: PrinterSettings
  cashDrawerAuto?: boolean
  printRules?: Partial<Record<PrintOperation, PrintMode>>
  lightPalette?: PaletteId
  themeMode?: ThemeMode
  autoSync?: boolean
  partnerReinvest?: number
  creditRules?: CreditRules
  measureUnits?: UnitDefinition[]
  sizeGroups?: SizeGroup[]
  folio?: FolioSettings
  weightUnit?: WeightUnit
  payroll?: PayrollSettings
  email?: EmailSettings
  deliveryZones?: DeliveryZone[]
  vehicles?: Vehicle[]
  catalogTombstones?: CatalogTombstones
  syncSchedule?: SyncSchedule
  macros?: MacroSettings
  quoteNote?: string
  showQuoteNote?: boolean
  backupContinuous: boolean
  backupOnExit: boolean
  posStyle: PosStyle
  sounds?: SoundSettings
}

export interface SoundSettings {
  enabled: boolean
  volume: number
  sales: boolean
  purchases: boolean
  quotes: boolean
  cash: boolean
  scan: boolean
}

export interface FolioSegment {
  fromId: number
  start: number
}

export interface FolioSettings {
  label: string
  prefix: string
  digits: number
  segments: FolioSegment[]
}

export type SyncMode = 'interval' | 'idle' | 'both'

export interface SyncSchedule {
  mode: SyncMode
  everyMinutes: number
  idleMinutes: number
}

export type CommandId = 'newSale' | 'search' | 'discount' | 'calculator' | 'hold' | 'checkout' | 'newCustomer' | 'delivery' | 'history'

export type MacroStep =
  | { kind: 'discount'; mode: DiscountMode; value: number }
  | { kind: 'payment'; method: PaymentMethod }
  | { kind: 'delivery'; mode: DeliveryMode }
  | { kind: 'wholesale' }
  | { kind: 'product'; productId: number; qty: number }
  | { kind: 'customer'; customerId: number }
  | { kind: 'checkout' }
  | { kind: 'hold' }

export interface Macro {
  id: string
  name: string
  steps: MacroStep[]
  active: boolean
}

export interface MacroSettings {
  shortcuts: Partial<Record<CommandId, string>>
  items: Macro[]
}

export interface MetaEntry {
  key: string
  value: string
}

export const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  cash: 'Efectivo',
  card: 'Tarjeta',
  transfer: 'Transferencia',
  credit: 'Crédito / Fiado',
  cod: 'Pago contra entrega',
}

export const PRICE_LABELS: Record<PriceMode, string> = {
  public: 'Público',
  wholesale: 'Mayor',
  pack: 'Caja',
}

export type PayFrequency = 'weekly' | 'biweekly' | 'monthly'
export type SalesBonusMode = 'percent' | 'goal'
export type VacationRule = 'year' | 'days' | 'months'
export type SalesBonusPayout = 'each' | 'year' | 'date'

export const PAY_FREQUENCY_LABELS: Record<PayFrequency, string> = {
  weekly: 'Semanal',
  biweekly: 'Quincenal',
  monthly: 'Mensual',
}

export interface EmailSettings {
  enabled: boolean
  provider?: 'emailjs' | 'smtp'
  emailjs?: { serviceId: string; templateId: string; publicKey: string }
  host: string
  port: number
  user: string
  from?: string
  senderName: string
  payrollReceipts: boolean
  paydayAlerts: boolean
  criticalAlerts: boolean
}

export interface PayrollSettings {
  partnersEnabled: boolean
  adminEmail?: string
  companyValue?: number
}

export interface PayrollEmployee {
  id?: number
  userId?: number
  userName: string
  position?: string
  phone?: string
  email?: string
  salary: number
  frequency: PayFrequency
  weekday: number
  payDay: number
  secondPayDay: number
  hireDate: string
  startDate: string
  vacationEnabled: boolean
  vacationDays: number
  vacationRule?: VacationRule
  vacationEvery?: number
  vacationEarn?: number
  salesBonusEnabled: boolean
  salesBonusMode: SalesBonusMode
  salesBonusValue: number
  salesGoal: number
  salesBonusPayout?: SalesBonusPayout
  salesBonusDate?: string
  overtimeEnabled: boolean
  overtimeRate: number
  overtimeHours?: number
  active: boolean
  updatedAt: number
}

export interface PayrollPayment {
  id?: number
  kind: 'employee' | 'partner'
  employeeId?: number
  userId?: number
  position?: string
  partnerId?: number
  name: string
  frequency?: PayFrequency
  payDate: string
  periodFrom: string
  periodTo: string
  base: number
  salesTotal?: number
  salesBonus: number
  overtimeHours?: number
  overtimeBonus: number
  extraBonus: number
  deductions: number
  total: number
  method: ExpenseMethod
  note?: string
  reinvested?: boolean
  shareBefore?: number
  shareAfter?: number
  capitalMoveId?: number
  expenseId?: number
  paidBy: string
  createdAt: number
  receivedAt?: number
  receivedBy?: string
}

export type LeaveKind = 'vacation' | 'rest' | 'leave'
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled'

export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = {
  vacation: 'Vacaciones',
  rest: 'Descanso',
  leave: 'Permiso',
}

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'Pendiente',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
}

export interface LeaveRequest {
  id?: number
  userId?: number
  employeeId?: number
  userName: string
  kind: LeaveKind
  from: string
  to: string
  days: number
  reason: string
  status: LeaveStatus
  createdAt: number
  reviewedBy?: string
  reviewedAt?: number
  reviewNote?: string
  seen?: boolean
}
