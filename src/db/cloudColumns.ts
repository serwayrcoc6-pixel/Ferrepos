const TENANT_COLUMNS = ['negocio_id', 'pendiente_sincronizar', 'updated_at', 'extra_data'] as const

export const CLOUD_TABLE_COLUMNS: Record<string, readonly string[]> = {
  products: [
    'id', 'local_id', 'barcode', 'name', 'category', 'brand', 'warehouse', 'unit', 'size', 'size_group',
    'pack_size', 'pack_price', 'pack_label', 'purchase_price', 'sale_price', 'wholesale_price', 'wholesale_min_qty',
    'expires_at', 'warranty_days', 'weight', 'weight_unit', 'stock', 'min_stock', 'photo_path',
    ...TENANT_COLUMNS,
  ],
  sales: [
    'id', 'local_id', 'created_at', 'shift_id', 'items', 'subtotal', 'discount_mode', 'discount_value',
    'discount_amount', 'coupon_code', 'store_credit_used', 'total', 'payment_method', 'amount_paid', 'change',
    'customer_name', 'customer_phone', 'customer_id', 'customer_tax_id', 'cashier_id', 'cashier_name',
    'warehouse_name', 'points_redeemed', 'points_discount', 'points_earned', 'tax_rate', 'tax_mode', 'tax_amount',
    'quote_id', 'delivery_mode', 'delivery_fee', 'delivery_status', 'freight', 'credit_plan', 'cod',
    ...TENANT_COLUMNS,
  ],
  credits: ['id', 'local_id', 'customer_name', 'phone', 'balance', ...TENANT_COLUMNS],
  credit_payments: [
    'id', 'local_id', 'customer_id', 'customer_name', 'amount', 'note', 'shift_id', 'payment_method',
    'balance_before', 'balance_after', 'cashier_name', 'created_at', ...TENANT_COLUMNS,
  ],
  customers: [
    'id', 'local_id', 'name', 'phone', 'address', 'email', 'tax_id', 'points', 'points_expire_at',
    'store_credit', 'credit_terms', 'credit_limit', ...TENANT_COLUMNS,
  ],
  quotes: [
    'id', 'local_id', 'customer_id', 'customer_name', 'customer_phone', 'customer_address', 'customer_tax_id',
    'seller_name', 'created_at', 'items', 'subtotal', 'discount_amount', 'tax_amount', 'tax_rate', 'tax_mode',
    'total', 'status', 'sale_id', 'note', 'delivery_mode', 'delivery_fee', 'freight', 'show_tax_in_pdf', 'cod',
    ...TENANT_COLUMNS,
  ],
  returns: [
    'id', 'local_id', 'sale_id', 'shift_id', 'cashier_name', 'customer_name', 'customer_id', 'items', 'total',
    'refund_method', 'reason', 'condition', 'destination', 'created_at', ...TENANT_COLUMNS,
  ],
  users: [
    'id', 'local_id', 'name', 'username', 'role', 'role_id', 'role_name', 'primary_admin', 'permissions',
    'extra_role_ids', 'phone', 'address', 'email', 'email_notifications', 'active', 'created_at',
    'pin_salt', 'pin_hash', 'pin_length', 'password_salt', 'password_hash', 'debe_cambiar_password', ...TENANT_COLUMNS,
  ],
  roles: ['id', 'local_id', 'name', 'permissions', ...TENANT_COLUMNS],
  partners: ['id', 'local_id', 'name', 'percent', 'reinvest', 'active', ...TENANT_COLUMNS],
  capital_moves: [
    'id', 'local_id', 'partner_id', 'partner_name', 'amount', 'kind', 'purpose', 'note', 'period_from',
    'period_to', 'created_at', ...TENANT_COLUMNS,
  ],
  payroll_employees: [
    'id', 'local_id', 'user_id', 'user_name', 'position', 'phone', 'email', 'salary', 'frequency', 'weekday',
    'pay_day', 'second_pay_day', 'hire_date', 'start_date', 'vacation_enabled', 'vacation_days',
    'sales_bonus_enabled', 'sales_bonus_mode', 'sales_bonus_value', 'sales_goal', 'overtime_enabled',
    'overtime_rate', 'active', ...TENANT_COLUMNS,
  ],
  payroll_payments: [
    'id', 'local_id', 'kind', 'employee_id', 'user_id', 'partner_id', 'name', 'position', 'frequency',
    'pay_date', 'period_from', 'period_to', 'base', 'sales_total', 'sales_bonus', 'overtime_hours',
    'overtime_bonus', 'extra_bonus', 'deductions', 'total', 'method', 'note', 'reinvested', 'paid_by',
    'created_at', ...TENANT_COLUMNS,
  ],
  leave_requests: [
    'id', 'local_id', 'user_id', 'employee_id', 'user_name', 'kind', 'date_from', 'date_to', 'days', 'reason',
    'status', 'reviewed_by', 'reviewed_at', 'review_note', 'created_at', ...TENANT_COLUMNS,
  ],
  delivery_zones: ['id', 'local_id', 'name', 'rate', 'note', 'active', ...TENANT_COLUMNS],
  vehicles: ['id', 'local_id', 'name', 'capacity_kg', 'trip_rate', 'active', ...TENANT_COLUMNS],
  delivery_pickups: [
    'id', 'local_id', 'sale_id', 'customer_name', 'address', 'freight', 'status', 'created_at', ...TENANT_COLUMNS,
  ],
  suppliers: [
    'id', 'local_id', 'name', 'phone', 'address', 'email', 'freight_cost', 'balance', ...TENANT_COLUMNS,
  ],
  purchases: [
    'id', 'local_id', 'supplier_id', 'supplier_name', 'created_at', 'items', 'subtotal', 'freight', 'total',
    'payment_status', 'payment_method', 'payments', 'initial_payment', 'balance', 'warehouse_name',
    'requester_type', 'requester_name', 'created_by', 'shift_id', 'cod', ...TENANT_COLUMNS,
  ],
  supplier_payments: [
    'id', 'local_id', 'supplier_id', 'supplier_name', 'amount', 'balance_after', 'payment_method', 'note',
    'paid_by', 'shift_id', 'created_at', ...TENANT_COLUMNS,
  ],
  shifts: [
    'id', 'local_id', 'user_id', 'status', 'opened_at', 'closed_at', 'opening_amount', 'cashier', 'opened_by', 'closed_by',
    'counted_cash', 'expected_cash', 'difference', 'cash_sales', 'card_sales', 'transfer_sales', 'credit_sales',
    'customer_payments', 'cash_in_total', 'expenses_total', 'returns_total', 'sales_count', 'close_mode',
    'withdrawn_amount', 'left_for_next', 'note', ...TENANT_COLUMNS,
  ],
  cash_movements: [
    'id', 'local_id', 'shift_id', 'kind', 'amount', 'concept', 'category', 'payee', 'payment_method', 'receipt',
    'registered_by', 'created_at', ...TENANT_COLUMNS,
  ],
  categories: ['id', 'local_id', 'name', ...TENANT_COLUMNS],
  warehouses: ['id', 'local_id', 'name', 'address', 'active', ...TENANT_COLUMNS],
  warehouse_stocks: ['id', 'local_id', 'product_id', 'warehouse_id', 'qty', ...TENANT_COLUMNS],
  stock_moves: [
    'id', 'local_id', 'product_id', 'product_name', 'type', 'qty', 'reason', 'created_at', ...TENANT_COLUMNS,
  ],
  combos: [
    'id', 'local_id', 'name', 'items', 'price', 'kind', 'discount_type', 'discount_percent', 'starts_at',
    'ends_at', 'active', ...TENANT_COLUMNS,
  ],
  warranties: [
    'id', 'local_id', 'sale_id', 'product_name', 'customer_name', 'status', 'note', 'created_at', ...TENANT_COLUMNS,
  ],
  campaigns: [
    'id', 'local_id', 'title', 'body', 'coupon_code', 'discount_mode', 'discount_value', 'starts_at', 'ends_at',
    'active', 'audience', 'customer_ids', ...TENANT_COLUMNS,
  ],
  settings: [
    'id', 'store_name', 'store_tagline', 'store_address', 'store_phone', 'tax_id', 'ticket_width',
    'ticket_reference', 'ticket_footer', 'currency', 'locale', 'tax_enabled', 'tax_only_with_tax_id', 'tax_rate',
    'tax_mode', 'palette', 'light_palette', 'logo_path', 'loyalty_spend_step', 'loyalty_points_per_step',
    'loyalty_point_value', 'loyalty_min_purchase', 'loyalty_expire_days', 'dual_currency', 'secondary_currency',
    'exchange_rate', 'partner_share_mode', 'delivery_fee', 'cash_drawer_auto', 'modules', 'credit_rules',
    'print_rules', 'payroll', 'pdf', 'pdf_by_kind', 'ticket', 'printer', 'folio', 'measure_units', 'size_groups',
    'delivery_zones', 'vehicles', 'email', 'macros', ...TENANT_COLUMNS,
  ],
  negocios: ['id', 'name', 'created_at', 'extra_data'],
  negocio_miembros: ['user_id', 'negocio_id', 'email', 'created_at'],
  sync_members: ['user_id', 'created_at', 'negocio_id'],
}

const DEXIE_INTERNAL_KEYS = new Set([
  'syncStatus', 'pendienteSincronizar', 'negocioId', 'remoteId', 'remoteStock', 'photo', 'theme',
  'passwordSalt', 'passwordHash', 'needsLocalPin', 'deviceReady', 'idleLockMinutes', 'permissionsVersion',
  'createdAt', 'updatedAt', 'pinSalt', 'pinHash', 'pinLength', 'debeCambiarPassword', 'emailNotifications',
  'extraRoleIds', 'primaryAdmin', 'roleId', 'roleName', 'purchasePrice', 'salePrice', 'wholesalePrice',
  'wholesaleMinQty', 'minStock', 'expiresAt', 'warrantyDays', 'weightUnit', 'sizeGroup', 'packSize',
  'packPrice', 'packLabel', 'photoPath', 'customerName', 'customerPhone', 'customerId', 'customerTaxId',
  'cashierId', 'cashierName', 'warehouseName', 'pointsRedeemed', 'pointsDiscount', 'pointsEarned',
  'pointsBalance', 'pointsExpireAt', 'pointsValidDays', 'storeCreditUsed', 'taxRate', 'taxMode', 'taxAmount',
  'paymentMethod', 'amountPaid', 'discountMode', 'discountValue', 'discountAmount', 'couponId', 'couponCode',
  'quoteId', 'deliveryMode', 'deliveryFee', 'deliveryStatus', 'deliveryAt', 'deliveredAt', 'creditPlan',
  'partialDelivery', 'exchangeRate', 'secondaryCurrency', 'secondaryTotal', 'shiftId', 'saleId',
  'refundMethod', 'creditKind', 'refundPoints', 'debtApplied', 'storeCreditAdded', 'taxId', 'storeCredit',
  'creditTerms', 'creditLimit', 'sellerName', 'customerAddress', 'showTaxInPdf', 'balanceBefore',
  'balanceAfter', 'freightCost', 'localId',
])

const REQUIRED_COLUMNS: Record<string, readonly string[]> = {
  products: ['barcode', 'name'],
  sales: ['local_id', 'items', 'total', 'payment_method'],
  credits: ['customer_name'],
  credit_payments: ['customer_name', 'amount'],
  customers: ['name'],
  quotes: ['customer_name', 'items', 'total'],
  returns: ['sale_id', 'items', 'total'],
  users: ['name', 'username', 'role'],
  partners: ['name'],
  suppliers: ['name'],
  settings: ['id', 'store_name'],
  negocios: ['id'],
  negocio_miembros: ['user_id', 'negocio_id'],
  sync_members: ['user_id'],
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function extraDataOf(row: Record<string, unknown> | undefined): Record<string, unknown> {
  if (!row) return {}
  return isPlainObject(row.extra_data) ? row.extra_data : {}
}

export function missingCloudColumn(error: { message?: string; details?: string; hint?: string } | null | undefined): string | undefined {
  const text = [error?.message, error?.details, error?.hint].filter(Boolean).join(' ')
  const quoted = text.match(/Could not find the '([^']+)' column/i)
  if (quoted?.[1]) return quoted[1]
  const dotted = text.match(/column [a-z0-9_]+\.([a-z0-9_]+) does not exist/i)
  if (dotted?.[1]) return dotted[1]
  const plain = text.match(/column "([^"]+)" of relation/i)
  return plain?.[1]
}

export function sanitizeCloudPayload(table: string, payload: Record<string, unknown>): Record<string, unknown> {
  const allowed = new Set(CLOUD_TABLE_COLUMNS[table] ?? [])
  const next: Record<string, unknown> = {}
  const extra: Record<string, unknown> = isPlainObject(payload.extra_data) ? { ...payload.extra_data } : {}

  for (const [key, value] of Object.entries(payload)) {
    if (value === undefined || key === 'extra_data') continue
    if (key === 'id' && (value === null || value === '' || value === 'null' || (table !== 'settings' && table !== 'negocios'))) continue
    if (DEXIE_INTERNAL_KEYS.has(key)) continue
    if (allowed.has(key)) {
      next[key] = value
      continue
    }
    extra[key] = value
  }

  if (allowed.has('extra_data')) next.extra_data = extra
  return next
}

export function stripMissingCloudColumn(table: string, payload: Record<string, unknown>, column: string): Record<string, unknown> | undefined {
  if ((REQUIRED_COLUMNS[table] ?? []).includes(column)) return undefined
  const next = { ...payload }
  const extra = isPlainObject(next.extra_data) ? { ...next.extra_data } : {}
  if (column === 'extra_data') {
    delete next.extra_data
    return next
  }
  if (column in next) {
    extra[column] = next[column]
    delete next[column]
  }
  if ('extra_data' in next || CLOUD_TABLE_COLUMNS[table]?.includes('extra_data')) {
    next.extra_data = extra
  }
  return next
}
