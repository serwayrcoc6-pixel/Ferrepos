-- FerrePOS · esquema completo para el SQL Editor de Supabase
-- Se puede ejecutar más de una vez: crea lo que falte y agrega columnas nuevas.
-- La app funciona sin Supabase. La sincronización solo acepta una sesión autenticada
-- cuyo UUID esté en public.sync_members.
-- Los PIN y las contraseñas en texto no se guardan. En users viajan hashes del PIN y de la contraseña para el acceso multi-dispositivo.

do $$
begin
  create extension if not exists pgcrypto with schema extensions;
exception when others then
  create extension if not exists pgcrypto;
end $$;

-- Productos
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  local_id bigint,
  barcode text not null unique,
  name text not null,
  category text not null default 'General',
  brand text not null default 'Genérica',
  warehouse text not null default 'Principal',
  unit text default 'Unidad',
  size text,
  size_group text,
  pack_size numeric(12,2) default 0,
  pack_price numeric(12,2) default 0,
  pack_label text default 'Caja',
  purchase_price numeric(12,2) not null default 0,
  sale_price numeric(12,2) not null default 0,
  wholesale_price numeric(12,2) not null default 0,
  wholesale_min_qty numeric(12,2) not null default 0,
  expires_at date,
  warranty_days integer,
  weight numeric(12,3),
  weight_unit text,
  stock numeric(12,2) not null default 0,
  min_stock numeric(12,2) not null default 0,
  photo_path text,
  updated_at timestamptz not null default now()
);
alter table public.products add column if not exists unit text;
alter table public.products add column if not exists size text;
alter table public.products add column if not exists size_group text;
alter table public.products add column if not exists pack_size numeric(12,2) default 0;
alter table public.products add column if not exists pack_price numeric(12,2) default 0;
alter table public.products add column if not exists pack_label text default 'Caja';
alter table public.products add column if not exists warranty_days integer;
alter table public.products add column if not exists weight numeric(12,3);
alter table public.products add column if not exists weight_unit text;

-- Ventas
create table if not exists public.sales (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  created_at timestamptz not null default now(),
  shift_id bigint,
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0,
  discount_mode text not null default 'amount',
  discount_value numeric(12,2) not null default 0,
  discount_amount numeric(12,2) not null default 0,
  coupon_code text,
  store_credit_used numeric(12,2) default 0,
  total numeric(12,2) not null default 0,
  payment_method text not null,
  amount_paid numeric(12,2) not null default 0,
  change numeric(12,2) not null default 0,
  customer_name text,
  customer_phone text,
  customer_id bigint,
  customer_tax_id text,
  cashier_id bigint,
  cashier_name text,
  warehouse_name text,
  points_redeemed integer default 0,
  points_discount numeric(12,2) default 0,
  points_earned integer default 0,
  tax_rate numeric(8,2) default 0,
  tax_mode text default 'additional',
  tax_amount numeric(12,2) default 0,
  quote_id bigint,
  delivery_mode text,
  delivery_fee numeric(12,2),
  delivery_status text,
  freight jsonb,
  credit_plan jsonb,
  cod jsonb
);
alter table public.sales add column if not exists shift_id bigint;
alter table public.sales add column if not exists coupon_code text;
alter table public.sales add column if not exists store_credit_used numeric(12,2) default 0;
alter table public.sales add column if not exists customer_tax_id text;
alter table public.sales add column if not exists warehouse_name text;
alter table public.sales add column if not exists quote_id bigint;
alter table public.sales add column if not exists delivery_mode text;
alter table public.sales add column if not exists delivery_fee numeric(12,2);
alter table public.sales add column if not exists delivery_status text;
alter table public.sales add column if not exists freight jsonb;
alter table public.sales add column if not exists credit_plan jsonb;
alter table public.sales add column if not exists cod jsonb;

-- Créditos y abonos
create table if not exists public.credits (
  id uuid primary key default gen_random_uuid(),
  local_id bigint,
  customer_name text not null unique,
  phone text,
  balance numeric(12,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_payments (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  customer_id bigint,
  customer_name text not null,
  amount numeric(12,2) not null default 0,
  note text,
  shift_id bigint,
  payment_method text default 'cash',
  balance_before numeric(12,2),
  balance_after numeric(12,2),
  cashier_name text,
  created_at timestamptz not null default now()
);
alter table public.credit_payments add column if not exists balance_before numeric(12,2);
alter table public.credit_payments add column if not exists balance_after numeric(12,2);
alter table public.credit_payments add column if not exists cashier_name text;

-- Clientes y cotizaciones
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  phone text,
  address text,
  email text,
  tax_id text,
  points integer not null default 0,
  points_expire_at bigint,
  store_credit numeric(12,2) default 0,
  credit_terms jsonb,
  credit_limit numeric(12,2),
  updated_at timestamptz not null default now()
);
alter table public.customers add column if not exists address text;
alter table public.customers add column if not exists credit_terms jsonb;
alter table public.customers add column if not exists credit_limit numeric(12,2);
alter table public.customers add column if not exists points_expire_at bigint;
alter table public.customers add column if not exists store_credit numeric(12,2) default 0;

create table if not exists public.quotes (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  customer_id bigint,
  customer_name text not null,
  customer_phone text,
  customer_address text,
  customer_tax_id text,
  seller_name text,
  created_at timestamptz not null default now(),
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) not null default 0,
  discount_amount numeric(12,2) not null default 0,
  tax_amount numeric(12,2) not null default 0,
  tax_rate numeric(8,2),
  tax_mode text,
  total numeric(12,2) not null default 0,
  status text not null default 'open',
  sale_id bigint,
  note text,
  delivery_mode text,
  delivery_fee numeric(12,2),
  freight jsonb,
  show_tax_in_pdf boolean not null default true,
  cod boolean not null default false
);
alter table public.quotes add column if not exists customer_phone text;
alter table public.quotes add column if not exists customer_address text;
alter table public.quotes add column if not exists customer_tax_id text;
alter table public.quotes add column if not exists seller_name text;
alter table public.quotes add column if not exists discount_amount numeric(12,2) not null default 0;
alter table public.quotes add column if not exists tax_rate numeric(8,2);
alter table public.quotes add column if not exists tax_mode text;
alter table public.quotes add column if not exists delivery_mode text;
alter table public.quotes add column if not exists delivery_fee numeric(12,2);
alter table public.quotes add column if not exists freight jsonb;
alter table public.quotes add column if not exists show_tax_in_pdf boolean not null default true;
alter table public.quotes add column if not exists cod boolean not null default false;

create table if not exists public.returns (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  sale_id bigint not null,
  shift_id bigint,
  cashier_name text,
  customer_name text,
  customer_id bigint,
  items jsonb not null default '[]'::jsonb,
  total numeric(12,2) not null default 0,
  refund_method text not null default 'cash',
  reason text,
  condition text,
  destination text,
  created_at timestamptz not null default now()
);
alter table public.returns add column if not exists customer_id bigint;
alter table public.returns add column if not exists condition text;
alter table public.returns add column if not exists destination text;

-- Usuarios, roles y socios
create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  username text not null unique,
  role text not null default 'employee',
  role_id bigint,
  role_name text,
  primary_admin boolean not null default false,
  permissions jsonb not null default '[]'::jsonb,
  extra_role_ids jsonb not null default '[]'::jsonb,
  phone text,
  address text,
  email text,
  email_notifications boolean not null default false,
  pin_salt text,
  pin_hash text,
  pin_length integer,
  debe_cambiar_password boolean not null default false,
  negocio_id uuid,
  pendiente_sincronizar boolean not null default false,
  extra_data jsonb not null default '{}'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.users add column if not exists phone text;
alter table public.users add column if not exists address text;
alter table public.users add column if not exists email text;
alter table public.users add column if not exists email_notifications boolean not null default false;
alter table public.users add column if not exists role_id bigint;
alter table public.users add column if not exists role_name text;
alter table public.users add column if not exists primary_admin boolean not null default false;
alter table public.users add column if not exists extra_role_ids jsonb not null default '[]'::jsonb;
alter table public.users add column if not exists pin_salt text;
alter table public.users add column if not exists pin_hash text;
alter table public.users add column if not exists pin_length integer;
alter table public.users add column if not exists debe_cambiar_password boolean not null default false;
alter table public.users add column if not exists password_salt text;
alter table public.users add column if not exists password_hash text;

create table if not exists public.roles (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  permissions jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

create table if not exists public.partners (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  percent numeric(6,2) not null default 0,
  reinvest boolean not null default false,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.partners add column if not exists reinvest boolean not null default false;

create table if not exists public.capital_moves (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  partner_id bigint not null,
  partner_name text not null,
  amount numeric(12,2) not null default 0,
  kind text,
  purpose text,
  note text,
  period_from date,
  period_to date,
  created_at timestamptz not null default now()
);

-- Nómina
create table if not exists public.payroll_employees (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  user_id bigint,
  user_name text not null,
  position text,
  phone text,
  email text,
  salary numeric(12,2) not null default 0,
  frequency text not null default 'monthly',
  weekday integer not null default 1,
  pay_day integer not null default 1,
  second_pay_day integer not null default 15,
  hire_date date,
  start_date date,
  vacation_enabled boolean not null default false,
  vacation_days integer not null default 0,
  sales_bonus_enabled boolean not null default false,
  sales_bonus_mode text not null default 'percent',
  sales_bonus_value numeric(12,2) not null default 0,
  sales_goal numeric(12,2) not null default 0,
  overtime_enabled boolean not null default false,
  overtime_rate numeric(12,2) not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.payroll_payments (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  kind text not null default 'employee',
  employee_id bigint,
  user_id bigint,
  partner_id bigint,
  name text not null,
  position text,
  frequency text,
  pay_date date not null,
  period_from date not null,
  period_to date not null,
  base numeric(12,2) not null default 0,
  sales_total numeric(12,2) default 0,
  sales_bonus numeric(12,2) not null default 0,
  overtime_hours numeric(12,2) default 0,
  overtime_bonus numeric(12,2) not null default 0,
  extra_bonus numeric(12,2) not null default 0,
  deductions numeric(12,2) not null default 0,
  total numeric(12,2) not null default 0,
  method text not null default 'cash',
  note text,
  reinvested boolean not null default false,
  paid_by text,
  created_at timestamptz not null default now()
);

create table if not exists public.leave_requests (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  user_id bigint,
  employee_id bigint,
  user_name text not null,
  kind text not null,
  date_from date not null,
  date_to date not null,
  days numeric(8,2) not null default 0,
  reason text,
  status text not null default 'pending',
  reviewed_by text,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

-- Fletes y entregas
create table if not exists public.delivery_zones (
  id uuid primary key default gen_random_uuid(),
  local_id text unique,
  name text not null,
  rate numeric(12,2) not null default 0,
  note text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.vehicles (
  id uuid primary key default gen_random_uuid(),
  local_id text unique,
  name text not null,
  capacity_kg numeric(12,2) not null default 0,
  trip_rate numeric(12,2) not null default 0,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.delivery_pickups (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  sale_id bigint not null,
  customer_name text,
  address text,
  freight jsonb,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- Compras, proveedores y caja
create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  phone text,
  address text,
  email text,
  freight_cost numeric(12,2) default 0,
  balance numeric(12,2) not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.purchases (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  supplier_id bigint not null,
  supplier_name text not null,
  created_at timestamptz not null default now(),
  items jsonb not null default '[]'::jsonb,
  subtotal numeric(12,2) default 0,
  freight numeric(12,2) default 0,
  total numeric(12,2) not null default 0,
  payment_status text not null default 'paid',
  payment_method text,
  payments jsonb,
  initial_payment numeric(12,2) default 0,
  balance numeric(12,2) not null default 0,
  warehouse_name text,
  requester_type text,
  requester_name text,
  created_by text,
  shift_id bigint,
  cod jsonb
);

create table if not exists public.supplier_payments (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  supplier_id bigint not null,
  supplier_name text not null,
  amount numeric(12,2) not null default 0,
  balance_after numeric(12,2) not null default 0,
  payment_method text,
  note text,
  paid_by text,
  shift_id bigint,
  created_at timestamptz not null default now()
);

create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  status text not null default 'open',
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  opening_amount numeric(12,2) not null default 0,
  cashier text not null,
  user_id bigint,
  opened_by text,
  closed_by text,
  counted_cash numeric(12,2),
  expected_cash numeric(12,2),
  difference numeric(12,2),
  cash_sales numeric(12,2) default 0,
  card_sales numeric(12,2) default 0,
  transfer_sales numeric(12,2) default 0,
  credit_sales numeric(12,2) default 0,
  customer_payments numeric(12,2) default 0,
  cash_in_total numeric(12,2) default 0,
  expenses_total numeric(12,2) default 0,
  returns_total numeric(12,2) default 0,
  sales_count integer default 0,
  close_mode text,
  withdrawn_amount numeric(12,2),
  left_for_next numeric(12,2),
  note text
);

create table if not exists public.cash_movements (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  shift_id bigint not null,
  kind text not null default 'out',
  amount numeric(12,2) not null default 0,
  concept text not null,
  category text,
  payee text,
  payment_method text,
  receipt text,
  registered_by text,
  created_at timestamptz not null default now()
);

-- Inventario
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null unique,
  updated_at timestamptz not null default now()
);

create table if not exists public.warehouses (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null unique,
  address text,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.warehouse_stocks (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  product_id bigint not null,
  warehouse_id bigint not null,
  qty numeric(12,2) not null default 0,
  updated_at timestamptz not null default now(),
  unique (product_id, warehouse_id)
);

create table if not exists public.stock_moves (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  product_id bigint not null,
  product_name text not null,
  type text not null,
  qty numeric(12,2) not null default 0,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.combos (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  name text not null,
  items jsonb not null default '[]'::jsonb,
  price numeric(12,2) not null default 0,
  kind text not null default 'combo',
  discount_type text,
  discount_percent numeric(8,2),
  starts_at date,
  ends_at date,
  active boolean not null default true
);

create table if not exists public.warranties (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  sale_id bigint not null,
  product_name text,
  customer_name text,
  status text not null default 'open',
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.campaigns (
  id uuid primary key default gen_random_uuid(),
  local_id bigint unique,
  title text not null,
  body text,
  coupon_code text,
  discount_mode text,
  discount_value numeric(12,2) default 0,
  starts_at date,
  ends_at date,
  active boolean not null default true,
  audience text not null default 'all',
  customer_ids jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Configuración
create table if not exists public.settings (
  id text primary key default 'main',
  store_name text not null,
  store_tagline text,
  store_address text,
  store_phone text,
  tax_id text,
  ticket_width integer not null default 80,
  ticket_reference text,
  ticket_footer text,
  currency text not null default 'MXN',
  locale text not null default 'es-MX',
  tax_enabled boolean not null default false,
  tax_only_with_tax_id boolean not null default false,
  tax_rate numeric(8,2) not null default 0,
  tax_mode text not null default 'additional',
  palette text not null default 'cyan',
  light_palette text default 'snow',
  logo_path text,
  loyalty_spend_step numeric(12,2) not null default 10,
  loyalty_points_per_step numeric(12,2) not null default 1,
  loyalty_point_value numeric(12,2) not null default 0.5,
  loyalty_min_purchase numeric(12,2) default 0,
  loyalty_expire_days integer default 0,
  dual_currency boolean not null default false,
  secondary_currency text,
  exchange_rate numeric(12,4) default 1,
  partner_share_mode text default 'fixed',
  delivery_fee numeric(12,2) default 25,
  cash_drawer_auto boolean not null default false,
  modules jsonb not null default '{}'::jsonb,
  credit_rules jsonb not null default '{}'::jsonb,
  print_rules jsonb not null default '{}'::jsonb,
  payroll jsonb not null default '{}'::jsonb,
  pdf jsonb not null default '{}'::jsonb,
  pdf_by_kind jsonb not null default '{}'::jsonb,
  ticket jsonb not null default '{}'::jsonb,
  printer jsonb not null default '{}'::jsonb,
  folio jsonb not null default '{}'::jsonb,
  measure_units jsonb not null default '[]'::jsonb,
  size_groups jsonb not null default '[]'::jsonb,
  delivery_zones jsonb not null default '[]'::jsonb,
  vehicles jsonb not null default '[]'::jsonb,
  email jsonb not null default '{}'::jsonb,
  macros jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.settings add column if not exists tax_enabled boolean not null default false;
alter table public.settings add column if not exists tax_only_with_tax_id boolean not null default false;
alter table public.settings add column if not exists light_palette text default 'snow';
alter table public.settings add column if not exists loyalty_min_purchase numeric(12,2) default 0;
alter table public.settings add column if not exists loyalty_expire_days integer default 0;
alter table public.settings add column if not exists dual_currency boolean not null default false;
alter table public.settings add column if not exists secondary_currency text;
alter table public.settings add column if not exists exchange_rate numeric(12,4) default 1;
alter table public.settings add column if not exists partner_share_mode text default 'fixed';
alter table public.settings add column if not exists delivery_fee numeric(12,2) default 25;
alter table public.settings add column if not exists cash_drawer_auto boolean not null default false;
alter table public.settings add column if not exists modules jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists credit_rules jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists print_rules jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists payroll jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists pdf jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists pdf_by_kind jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists ticket jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists printer jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists folio jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists measure_units jsonb not null default '[]'::jsonb;
alter table public.settings add column if not exists size_groups jsonb not null default '[]'::jsonb;
alter table public.settings add column if not exists delivery_zones jsonb not null default '[]'::jsonb;
alter table public.settings add column if not exists vehicles jsonb not null default '[]'::jsonb;
alter table public.settings add column if not exists email jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists macros jsonb not null default '{}'::jsonb;
alter table public.settings add column if not exists updated_at timestamptz not null default now();

create table if not exists public.sync_members (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);

-- Seguridad: sin acceso anónimo. Solo cuentas listadas en sync_members.
do $$
declare
  t text;
begin
  foreach t in array array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings', 'sync_members'
  ]
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
  end loop;
end $$;

drop policy if exists "ferrepos sync member read" on public.sync_members;
create policy "ferrepos sync member read" on public.sync_members
  for select to authenticated
  using (user_id = auth.uid());

-- Nombres de políticas de versiones anteriores.
drop policy if exists "ferrepos credit payments read" on public.credit_payments;
drop policy if exists "ferrepos credit payments write" on public.credit_payments;
drop policy if exists "ferrepos credit payments update" on public.credit_payments;

do $$
declare
  t text;
  member_check text := 'exists (select 1 from public.sync_members member where member.user_id = auth.uid())';
begin
  foreach t in array array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' read', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' write', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' update', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', 'ferrepos ' || t || ' read', t, member_check);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'ferrepos ' || t || ' write', t, member_check);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'ferrepos ' || t || ' update', t, member_check, member_check);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', 'ferrepos ' || t || ' delete', t, member_check);
  end loop;
end $$;

insert into storage.buckets (id, name, public)
values ('product-photos', 'product-photos', false)
on conflict (id) do update set public = false;

drop policy if exists "ferrepos photos read" on storage.objects;
drop policy if exists "ferrepos photos write" on storage.objects;
drop policy if exists "ferrepos photos update" on storage.objects;
create policy "ferrepos photos read" on storage.objects
  for select to authenticated
  using (bucket_id = 'product-photos' and exists (select 1 from public.sync_members member where member.user_id = auth.uid()));
create policy "ferrepos photos write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-photos' and exists (select 1 from public.sync_members member where member.user_id = auth.uid()));
create policy "ferrepos photos update" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-photos' and exists (select 1 from public.sync_members member where member.user_id = auth.uid()))
  with check (bucket_id = 'product-photos' and exists (select 1 from public.sync_members member where member.user_id = auth.uid()));

-- Resuelve usuario o correo para el inicio de sesión multi-dispositivo.
create or replace function public.resolve_login_email(login text)
returns text
language sql
security definer
set search_path = public
as $$
  select email
  from public.users
  where email is not null
    and (
      lower(username) = lower(trim(login))
      or lower(email) = lower(trim(login))
    )
  limit 1;
$$;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

-- El primer administrador autenticado queda autorizado para sincronizar.
-- Las cuentas siguientes solo entran si ya están en sync_members.
create or replace function public.claim_sync_membership()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  if exists (select 1 from public.sync_members where user_id = auth.uid()) then
    return;
  end if;
  if not exists (select 1 from public.sync_members) then
    insert into public.sync_members (user_id) values (auth.uid());
    return;
  end if;
  if exists (
    select 1 from public.users
    where email is not null
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    insert into public.sync_members (user_id) values (auth.uid())
    on conflict do nothing;
    return;
  end if;
  raise exception 'Esta cuenta no está autorizada para sincronizar el negocio.';
end;
$$;

revoke all on function public.claim_sync_membership() from public;
grant execute on function public.claim_sync_membership() to authenticated;

-- Aislamiento por negocio: cada empresa ve solo sus registros.
create table if not exists public.negocios (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mi Negocio',
  created_at timestamptz not null default now()
);
alter table public.negocios enable row level security;
revoke all on table public.negocios from anon;

alter table public.sync_members add column if not exists negocio_id uuid;

do $$
declare
  t text;
begin
  foreach t in array array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ]
  loop
    execute format('alter table public.%I add column if not exists negocio_id uuid', t);
    execute format('alter table public.%I add column if not exists pendiente_sincronizar boolean not null default false', t);
    execute format('create index if not exists %I on public.%I (negocio_id)', t || '_negocio_id_idx', t);
  end loop;
end $$;

do $$
declare
  legacy_id uuid;
begin
  if exists (select 1 from public.products where negocio_id is null)
     or exists (select 1 from public.users where negocio_id is null)
     or exists (select 1 from public.settings where negocio_id is null) then
    select id into legacy_id from public.negocios order by created_at asc limit 1;
    if legacy_id is null then
      legacy_id := gen_random_uuid();
      insert into public.negocios (id, name) values (legacy_id, 'Mi Negocio');
    end if;
    update public.products set negocio_id = legacy_id where negocio_id is null;
    update public.sales set negocio_id = legacy_id where negocio_id is null;
    update public.credits set negocio_id = legacy_id where negocio_id is null;
    update public.credit_payments set negocio_id = legacy_id where negocio_id is null;
    update public.customers set negocio_id = legacy_id where negocio_id is null;
    update public.quotes set negocio_id = legacy_id where negocio_id is null;
    update public.returns set negocio_id = legacy_id where negocio_id is null;
    update public.users set negocio_id = legacy_id where negocio_id is null;
    update public.partners set negocio_id = legacy_id where negocio_id is null;
    update public.suppliers set negocio_id = legacy_id where negocio_id is null;
    update public.settings set negocio_id = legacy_id where negocio_id is null;
    update public.sync_members set negocio_id = legacy_id where negocio_id is null;
  end if;
end $$;

alter table public.products drop constraint if exists products_barcode_key;
alter table public.sales drop constraint if exists sales_local_id_key;
alter table public.credits drop constraint if exists credits_customer_name_key;
alter table public.users drop constraint if exists users_username_key;
alter table public.users drop constraint if exists users_local_id_key;
alter table public.customers drop constraint if exists customers_local_id_key;
alter table public.credit_payments drop constraint if exists credit_payments_local_id_key;
alter table public.quotes drop constraint if exists quotes_local_id_key;
alter table public.returns drop constraint if exists returns_local_id_key;
alter table public.partners drop constraint if exists partners_local_id_key;
alter table public.suppliers drop constraint if exists suppliers_local_id_key;
alter table public.categories drop constraint if exists categories_name_key;
alter table public.warehouses drop constraint if exists warehouses_name_key;
alter table public.categories drop constraint if exists categories_local_id_key;
alter table public.warehouses drop constraint if exists warehouses_local_id_key;
alter table public.warehouse_stocks drop constraint if exists warehouse_stocks_local_id_key;
alter table public.shifts drop constraint if exists shifts_local_id_key;
alter table public.shifts add column if not exists user_id bigint;
alter table public.cash_movements drop constraint if exists cash_movements_local_id_key;
alter table public.purchases drop constraint if exists purchases_local_id_key;
alter table public.stock_moves drop constraint if exists stock_moves_local_id_key;
alter table public.roles drop constraint if exists roles_local_id_key;
alter table public.capital_moves drop constraint if exists capital_moves_local_id_key;
alter table public.payroll_employees drop constraint if exists payroll_employees_local_id_key;
alter table public.payroll_payments drop constraint if exists payroll_payments_local_id_key;
alter table public.leave_requests drop constraint if exists leave_requests_local_id_key;
alter table public.delivery_zones drop constraint if exists delivery_zones_local_id_key;
alter table public.vehicles drop constraint if exists vehicles_local_id_key;
alter table public.delivery_pickups drop constraint if exists delivery_pickups_local_id_key;
alter table public.supplier_payments drop constraint if exists supplier_payments_local_id_key;
alter table public.combos drop constraint if exists combos_local_id_key;
alter table public.warranties drop constraint if exists warranties_local_id_key;
alter table public.campaigns drop constraint if exists campaigns_local_id_key;
alter table public.credits drop constraint if exists credits_local_id_key;

create unique index if not exists products_negocio_barcode_uidx on public.products (negocio_id, barcode);
create unique index if not exists products_negocio_local_uidx on public.products (negocio_id, local_id);
create unique index if not exists sales_negocio_local_uidx on public.sales (negocio_id, local_id);
create unique index if not exists credits_negocio_customer_uidx on public.credits (negocio_id, customer_name);
create unique index if not exists credits_negocio_local_uidx on public.credits (negocio_id, local_id);
create unique index if not exists users_negocio_username_uidx on public.users (negocio_id, username);
create unique index if not exists users_negocio_local_uidx on public.users (negocio_id, local_id);
create unique index if not exists customers_negocio_local_uidx on public.customers (negocio_id, local_id);
create unique index if not exists credit_payments_negocio_local_uidx on public.credit_payments (negocio_id, local_id);
create unique index if not exists quotes_negocio_local_uidx on public.quotes (negocio_id, local_id);
create unique index if not exists returns_negocio_local_uidx on public.returns (negocio_id, local_id);
create unique index if not exists partners_negocio_local_uidx on public.partners (negocio_id, local_id);
create unique index if not exists suppliers_negocio_local_uidx on public.suppliers (negocio_id, local_id);
create unique index if not exists categories_negocio_local_uidx on public.categories (negocio_id, local_id);
create unique index if not exists warehouses_negocio_local_uidx on public.warehouses (negocio_id, local_id);
create unique index if not exists warehouse_stocks_negocio_local_uidx on public.warehouse_stocks (negocio_id, local_id);
create unique index if not exists shifts_negocio_local_uidx on public.shifts (negocio_id, local_id);
create unique index if not exists cash_movements_negocio_local_uidx on public.cash_movements (negocio_id, local_id);
create unique index if not exists purchases_negocio_local_uidx on public.purchases (negocio_id, local_id);
create unique index if not exists stock_moves_negocio_local_uidx on public.stock_moves (negocio_id, local_id);
create unique index if not exists roles_negocio_local_uidx on public.roles (negocio_id, local_id);
create unique index if not exists capital_moves_negocio_local_uidx on public.capital_moves (negocio_id, local_id);
create unique index if not exists payroll_employees_negocio_local_uidx on public.payroll_employees (negocio_id, local_id);
create unique index if not exists payroll_payments_negocio_local_uidx on public.payroll_payments (negocio_id, local_id);
create unique index if not exists leave_requests_negocio_local_uidx on public.leave_requests (negocio_id, local_id);
create unique index if not exists delivery_zones_negocio_local_uidx on public.delivery_zones (negocio_id, local_id);
create unique index if not exists vehicles_negocio_local_uidx on public.vehicles (negocio_id, local_id);
create unique index if not exists delivery_pickups_negocio_local_uidx on public.delivery_pickups (negocio_id, local_id);
create unique index if not exists supplier_payments_negocio_local_uidx on public.supplier_payments (negocio_id, local_id);
create unique index if not exists combos_negocio_local_uidx on public.combos (negocio_id, local_id);
create unique index if not exists warranties_negocio_local_uidx on public.warranties (negocio_id, local_id);
create unique index if not exists campaigns_negocio_local_uidx on public.campaigns (negocio_id, local_id);
create unique index if not exists settings_negocio_uidx on public.settings (negocio_id);

create or replace function public.current_negocio_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select negocio_id from public.sync_members where user_id = auth.uid()),
    (select negocio_id from public.users where email is not null and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1)
  );
$$;

create or replace function public.my_negocio_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select public.current_negocio_id();
$$;

create or replace function public.create_negocio(negocio uuid, nombre text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para crear el negocio.';
  end if;
  insert into public.negocios (id, name) values (negocio, coalesce(nullif(trim(nombre), ''), 'Mi Negocio'))
  on conflict (id) do nothing;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), negocio)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id;
  return negocio;
end;
$$;

create or replace function public.ensure_negocio()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_id uuid;
  legacy_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  current_id := public.current_negocio_id();
  if current_id is not null then
    return current_id;
  end if;
  select id into legacy_id from public.negocios order by created_at asc limit 1;
  if legacy_id is null then
    legacy_id := gen_random_uuid();
    insert into public.negocios (id, name) values (legacy_id, 'Mi Negocio');
  end if;
  update public.products set negocio_id = legacy_id where negocio_id is null;
  update public.sales set negocio_id = legacy_id where negocio_id is null;
  update public.credits set negocio_id = legacy_id where negocio_id is null;
  update public.credit_payments set negocio_id = legacy_id where negocio_id is null;
  update public.customers set negocio_id = legacy_id where negocio_id is null;
  update public.quotes set negocio_id = legacy_id where negocio_id is null;
  update public.returns set negocio_id = legacy_id where negocio_id is null;
  update public.users set negocio_id = legacy_id where negocio_id is null;
  update public.partners set negocio_id = legacy_id where negocio_id is null;
  update public.suppliers set negocio_id = legacy_id where negocio_id is null;
  update public.settings set negocio_id = legacy_id where negocio_id is null;
  update public.sync_members set negocio_id = legacy_id where negocio_id is null;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), legacy_id)
  on conflict (user_id) do update set negocio_id = coalesce(public.sync_members.negocio_id, excluded.negocio_id);
  return legacy_id;
end;
$$;

create or replace function public.apply_stock_delta(p_negocio uuid, p_barcode text, p_delta numeric)
returns numeric
language plpgsql
security definer
set search_path = public
as $$
declare
  next_stock numeric;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  if public.current_negocio_id() is distinct from p_negocio then
    raise exception 'No puedes modificar el inventario de otro negocio.';
  end if;
  update public.products
    set stock = greatest(0, stock + coalesce(p_delta, 0)),
        updated_at = now(),
        pendiente_sincronizar = false
    where negocio_id = p_negocio and barcode = p_barcode
    returning stock into next_stock;
  return next_stock;
end;
$$;

create or replace function public.claim_sync_membership()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  if exists (select 1 from public.sync_members where user_id = auth.uid()) then
    update public.sync_members
      set negocio_id = coalesce(negocio_id, public.current_negocio_id())
      where user_id = auth.uid();
    return;
  end if;
  select negocio_id into assigned
  from public.users
  where email is not null
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if assigned is not null or exists (
    select 1 from public.users
    where email is not null
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    insert into public.sync_members (user_id, negocio_id) values (auth.uid(), assigned)
    on conflict do nothing;
    return;
  end if;
  insert into public.sync_members (user_id) values (auth.uid())
  on conflict do nothing;
end;
$$;

drop policy if exists "ferrepos negocios read" on public.negocios;
create policy "ferrepos negocios read" on public.negocios
  for select to authenticated
  using (id = public.current_negocio_id());

do $$
declare
  t text;
  tenant_check text := 'negocio_id is not null and negocio_id = public.current_negocio_id()';
begin
  foreach t in array array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' read', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' write', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' update', t);
    execute format('drop policy if exists %I on public.%I', 'ferrepos ' || t || ' delete', t);
    execute format('create policy %I on public.%I for select to authenticated using (%s)', 'ferrepos ' || t || ' read', t, tenant_check);
    execute format('create policy %I on public.%I for insert to authenticated with check (%s)', 'ferrepos ' || t || ' write', t, tenant_check);
    execute format('create policy %I on public.%I for update to authenticated using (%s) with check (%s)', 'ferrepos ' || t || ' update', t, tenant_check, tenant_check);
    execute format('create policy %I on public.%I for delete to authenticated using (%s)', 'ferrepos ' || t || ' delete', t, tenant_check);
    execute format('alter table public.%I replica identity full', t);
  end loop;
end $$;

drop policy if exists "ferrepos photos read" on storage.objects;
drop policy if exists "ferrepos photos write" on storage.objects;
drop policy if exists "ferrepos photos update" on storage.objects;
create policy "ferrepos photos read" on storage.objects
  for select to authenticated
  using (bucket_id = 'product-photos' and public.current_negocio_id() is not null and ((storage.foldername(name))[1] = public.current_negocio_id()::text or (storage.foldername(name))[1] = 'products'));
create policy "ferrepos photos write" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'product-photos' and public.current_negocio_id() is not null and ((storage.foldername(name))[1] = public.current_negocio_id()::text or (storage.foldername(name))[1] = 'products'));
create policy "ferrepos photos update" on storage.objects
  for update to authenticated
  using (bucket_id = 'product-photos' and public.current_negocio_id() is not null and ((storage.foldername(name))[1] = public.current_negocio_id()::text or (storage.foldername(name))[1] = 'products'))
  with check (bucket_id = 'product-photos' and public.current_negocio_id() is not null and ((storage.foldername(name))[1] = public.current_negocio_id()::text or (storage.foldername(name))[1] = 'products'));

do $$
declare
  t text;
begin
  foreach t in array array['products', 'sales', 'customers', 'credits', 'credit_payments', 'settings', 'users', 'returns', 'quotes', 'categories', 'warehouses', 'warehouse_stocks', 'suppliers', 'partners', 'shifts', 'cash_movements', 'purchases', 'stock_moves']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

revoke all on function public.current_negocio_id() from public;
revoke all on function public.my_negocio_id() from public;
revoke all on function public.create_negocio(uuid, text) from public;
revoke all on function public.ensure_negocio() from public;
revoke all on function public.apply_stock_delta(uuid, text, numeric) from public;
grant execute on function public.current_negocio_id() to authenticated;
grant execute on function public.my_negocio_id() to authenticated;
grant execute on function public.create_negocio(uuid, text) to authenticated;
grant execute on function public.ensure_negocio() to authenticated;
grant execute on function public.apply_stock_delta(uuid, text, numeric) to authenticated;
grant execute on function public.claim_sync_membership() to authenticated;

-- Login en dispositivo limpio: resolver correo, membresía y perfil sin depender de IndexedDB.
create table if not exists public.negocio_miembros (
  user_id uuid primary key,
  negocio_id uuid not null,
  email text,
  created_at timestamptz not null default now()
);
alter table public.negocio_miembros enable row level security;
revoke all on table public.negocio_miembros from anon;

insert into public.negocio_miembros (user_id, negocio_id)
select member.user_id, member.negocio_id
from public.sync_members member
where member.negocio_id is not null
on conflict (user_id) do update set negocio_id = excluded.negocio_id;

create or replace function public.current_negocio_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select negocio_id from public.negocio_miembros where user_id = auth.uid()),
    (select negocio_id from public.sync_members where user_id = auth.uid()),
    (select negocio_id from public.users where email is not null and lower(email) = lower(coalesce(auth.jwt() ->> 'email', '')) limit 1)
  );
$$;

create or replace function public.get_email_by_username(username text)
returns text
language sql
security definer
set search_path = public
as $$
  select email
  from public.users
  where email is not null
    and lower(users.username) = lower(trim(username))
  limit 1;
$$;

create or replace function public.get_login_profile()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile public.users%rowtype;
  assigned uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para descargar el perfil.';
  end if;
  select * into profile
  from public.users
  where email is not null
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if profile.id is null then
    select * into profile
    from public.users
    where lower(username) = lower(coalesce(auth.jwt() -> 'user_metadata' ->> 'username', ''))
    limit 1;
  end if;
  if profile.id is null then
    return null;
  end if;
  assigned := coalesce(profile.negocio_id, public.current_negocio_id());
  if assigned is null then
    assigned := public.ensure_negocio();
    select * into profile from public.users where id = profile.id;
    assigned := coalesce(profile.negocio_id, assigned);
  end if;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), assigned)
  on conflict (user_id) do update set negocio_id = coalesce(public.sync_members.negocio_id, excluded.negocio_id);
  insert into public.negocio_miembros (user_id, negocio_id, email) values (auth.uid(), assigned, profile.email)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id, email = excluded.email;
  return to_jsonb(profile) || jsonb_build_object('negocio_id', assigned);
end;
$$;

create or replace function public.claim_sync_membership()
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  assigned := public.current_negocio_id();
  if assigned is null then
    select negocio_id into assigned
    from public.users
    where email is not null
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    limit 1;
  end if;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), assigned)
  on conflict (user_id) do update set negocio_id = coalesce(public.sync_members.negocio_id, excluded.negocio_id);
  if assigned is not null then
    insert into public.negocio_miembros (user_id, negocio_id, email)
    values (auth.uid(), assigned, auth.jwt() ->> 'email')
    on conflict (user_id) do update set negocio_id = excluded.negocio_id, email = excluded.email;
  end if;
end;
$$;

drop policy if exists "ferrepos negocio miembros read" on public.negocio_miembros;
create policy "ferrepos negocio miembros read" on public.negocio_miembros
  for select to authenticated
  using (user_id = auth.uid() or negocio_id = public.current_negocio_id());

revoke all on function public.get_email_by_username(text) from public;
revoke all on function public.get_login_profile() from public;
grant execute on function public.get_email_by_username(text) to anon, authenticated;
grant execute on function public.get_login_profile() to authenticated;
grant execute on function public.claim_sync_membership() to authenticated;
grant execute on function public.current_negocio_id() to authenticated;
grant execute on function public.my_negocio_id() to authenticated;

-- Alta de negocio nuevo: no reutilizar el primer negocio existente.
alter table public.users add column if not exists updated_at timestamptz not null default now();

create or replace function public.ensure_negocio()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  current_id uuid;
  assigned uuid;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  current_id := public.current_negocio_id();
  if current_id is not null then
    return current_id;
  end if;
  select negocio_id into assigned
  from public.users
  where email is not null
    and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  limit 1;
  if assigned is null then
    assigned := gen_random_uuid();
    insert into public.negocios (id, name) values (assigned, 'Mi Negocio');
  end if;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), assigned)
  on conflict (user_id) do update set negocio_id = coalesce(public.sync_members.negocio_id, excluded.negocio_id);
  insert into public.negocio_miembros (user_id, negocio_id, email)
  values (auth.uid(), assigned, auth.jwt() ->> 'email')
  on conflict (user_id) do update set negocio_id = excluded.negocio_id, email = excluded.email;
  return assigned;
end;
$$;

create or replace function public.register_negocio_member(negocio uuid, correo text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para vincular el negocio.';
  end if;
  insert into public.negocios (id, name) values (negocio, 'Mi Negocio')
  on conflict (id) do nothing;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), negocio)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id;
  insert into public.negocio_miembros (user_id, negocio_id, email)
  values (auth.uid(), negocio, correo)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id, email = excluded.email;
end;
$$;

drop policy if exists "ferrepos negocios read" on public.negocios;
drop policy if exists "ferrepos negocios write" on public.negocios;
drop policy if exists "ferrepos negocios update" on public.negocios;
create policy "ferrepos negocios read" on public.negocios
  for select to authenticated
  using (id = public.current_negocio_id() or id in (select negocio_id from public.negocio_miembros where user_id = auth.uid()));
create policy "ferrepos negocios write" on public.negocios
  for insert to authenticated
  with check (true);
create policy "ferrepos negocios update" on public.negocios
  for update to authenticated
  using (id = public.current_negocio_id())
  with check (id = public.current_negocio_id());

drop policy if exists "ferrepos sync member read" on public.sync_members;
drop policy if exists "ferrepos sync member write" on public.sync_members;
drop policy if exists "ferrepos sync member update" on public.sync_members;
create policy "ferrepos sync member read" on public.sync_members
  for select to authenticated
  using (user_id = auth.uid());
create policy "ferrepos sync member write" on public.sync_members
  for insert to authenticated
  with check (user_id = auth.uid());
create policy "ferrepos sync member update" on public.sync_members
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists "ferrepos negocio miembros read" on public.negocio_miembros;
drop policy if exists "ferrepos negocio miembros write" on public.negocio_miembros;
drop policy if exists "ferrepos negocio miembros update" on public.negocio_miembros;
create policy "ferrepos negocio miembros read" on public.negocio_miembros
  for select to authenticated
  using (user_id = auth.uid() or negocio_id = public.current_negocio_id());
create policy "ferrepos negocio miembros write" on public.negocio_miembros
  for insert to authenticated
  with check (user_id = auth.uid());
create policy "ferrepos negocio miembros update" on public.negocio_miembros
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

grant execute on function public.ensure_negocio() to authenticated;
grant execute on function public.register_negocio_member(uuid, text) to authenticated;
grant select, insert, update on table public.negocios to authenticated;
grant select, insert, update on table public.negocio_miembros to authenticated;
grant select, insert, update on table public.sync_members to authenticated;

-- Versión 0027: columnas que PostgREST necesita para no devolver PGRST204.
alter table public.users add column if not exists pin_salt text;
alter table public.users add column if not exists pin_hash text;
alter table public.users add column if not exists pin_length integer;
alter table public.users add column if not exists debe_cambiar_password boolean not null default false;
alter table public.users add column if not exists extra_data jsonb not null default '{}'::jsonb;

do $$
declare
  t text;
begin
  foreach t in array array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ]
  loop
    execute format('alter table public.%I add column if not exists negocio_id uuid', t);
    execute format('alter table public.%I add column if not exists pendiente_sincronizar boolean not null default false', t);
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now()', t);
    execute format('alter table public.%I add column if not exists extra_data jsonb not null default ''{}''::jsonb', t);
  end loop;
end $$;

alter table public.negocios add column if not exists extra_data jsonb not null default '{}'::jsonb;

do $$
declare
  t text;
begin
  foreach t in array array['categories', 'warehouses', 'warehouse_stocks', 'suppliers', 'partners', 'shifts', 'cash_movements', 'purchases', 'stock_moves']
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- Versión 0037: login de empleado en un dispositivo nuevo sin cuenta de Auth.
alter table public.users add column if not exists password_salt text;
alter table public.users add column if not exists password_hash text;

create or replace function public.ferrepos_hmac_sha256(data bytea, key bytea)
returns bytea
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  begin
    return extensions.hmac(data, key, 'sha256'::text);
  exception
    when undefined_function or invalid_schema_name then
      return hmac(data, key, 'sha256'::text);
  end;
end;
$$;

create or replace function public.ferrepos_digest_sha256(data bytea)
returns bytea
language plpgsql
immutable
set search_path = public, extensions
as $$
begin
  begin
    return extensions.digest(data, 'sha256'::text);
  exception
    when undefined_function or invalid_schema_name then
      return digest(data, 'sha256'::text);
  end;
end;
$$;

-- PostgreSQL no define el operador # para bytea. El XOR de PBKDF2 se hace byte a byte.
create or replace function public.ferrepos_xor_bytea(left_bytes bytea, right_bytes bytea)
returns bytea
language plpgsql
immutable
strict
as $$
declare
  size integer;
  i integer;
  result bytea;
begin
  size := octet_length(left_bytes);
  if size <> octet_length(right_bytes) then
    raise exception 'xor length mismatch';
  end if;
  result := left_bytes;
  for i in 0..size - 1 loop
    result := set_byte(result, i, get_byte(left_bytes, i) # get_byte(right_bytes, i));
  end loop;
  return result;
end;
$$;

create or replace function public.ferrepos_pbkdf2_sha256(secret text, salt text, iterations integer)
returns text
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  block bytea;
  digest bytea;
  i integer;
  result bytea;
begin
  block := decode('00000001', 'hex');
  digest := public.ferrepos_hmac_sha256(convert_to(salt, 'UTF8') || block, convert_to(secret, 'UTF8'));
  result := digest;
  for i in 2..iterations loop
    digest := public.ferrepos_hmac_sha256(digest, convert_to(secret, 'UTF8'));
    result := public.ferrepos_xor_bytea(result, digest);
  end loop;
  return encode(result, 'hex');
end;
$$;

create or replace function public.ferrepos_verify_secret(secret text, salt text, stored text)
returns boolean
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  clean text := trim(coalesce(secret, ''));
  saved text := lower(trim(coalesce(stored, '')));
  rounds integer;
begin
  if clean = '' or saved = '' then
    return false;
  end if;
  if saved ~ '^\d{4}(\d{2})?$' then
    return saved = clean;
  end if;
  if coalesce(salt, '') = '' then
    return saved = lower(clean);
  end if;
  if saved like 'pbkdf2$%' then
    rounds := split_part(saved, '$', 2)::integer;
    return saved = ('pbkdf2$' || rounds || '$' || public.ferrepos_pbkdf2_sha256(clean, salt, rounds));
  end if;
  return saved = encode(public.ferrepos_digest_sha256(convert_to(salt || ':' || clean, 'UTF8')), 'hex');
end;
$$;

create or replace function public.ferrepos_match_stored_secret(
  secret text,
  column_salt text,
  column_hash text,
  extra_salt text,
  extra_hash text
)
returns jsonb
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  col_salt text := coalesce(column_salt, '');
  col_hash text := coalesce(column_hash, '');
  ext_salt text := coalesce(extra_salt, '');
  ext_hash text := coalesce(extra_hash, '');
begin
  if ext_hash <> '' and ext_salt <> '' and public.ferrepos_verify_secret(secret, ext_salt, ext_hash) then
    return jsonb_build_object('salt', ext_salt, 'hash', ext_hash, 'matched', true);
  end if;
  if col_hash <> '' and col_salt <> '' and public.ferrepos_verify_secret(secret, col_salt, col_hash) then
    return jsonb_build_object('salt', col_salt, 'hash', col_hash, 'matched', true);
  end if;
  if ext_hash <> '' and col_salt <> '' and public.ferrepos_verify_secret(secret, col_salt, ext_hash) then
    return jsonb_build_object('salt', col_salt, 'hash', ext_hash, 'matched', true);
  end if;
  if col_hash <> '' and ext_salt <> '' and public.ferrepos_verify_secret(secret, ext_salt, col_hash) then
    return jsonb_build_object('salt', ext_salt, 'hash', col_hash, 'matched', true);
  end if;
  if ext_hash <> '' then
    return jsonb_build_object('salt', coalesce(nullif(ext_salt, ''), col_salt), 'hash', ext_hash, 'matched', false);
  end if;
  return jsonb_build_object('salt', col_salt, 'hash', col_hash, 'matched', false);
end;
$$;

create or replace function public.ferrepos_login_secret_ok(
  secret text,
  column_hash text,
  column_salt text,
  extra_hash text,
  extra_salt text
)
returns boolean
language plpgsql
immutable
set search_path = public, extensions
as $$
declare
  matched jsonb;
begin
  if coalesce(column_hash, '') like '$2%' and column_hash = extensions.crypt(secret, column_hash) then
    return true;
  end if;
  if coalesce(extra_hash, '') like '$2%' and extra_hash = extensions.crypt(secret, extra_hash) then
    return true;
  end if;
  if coalesce(column_hash, '') like '$2%' or coalesce(extra_hash, '') like '$2%' then
    return false;
  end if;
  matched := public.ferrepos_match_stored_secret(secret, column_salt, column_hash, extra_salt, extra_hash);
  return coalesce((matched ->> 'matched')::boolean, false);
end;
$$;

create or replace function public.login_employee_profile(p_identifier text, p_password text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  profile public.users%rowtype;
  assigned uuid;
  password_salt text;
  password_hash text;
  pin_salt text;
  pin_hash text;
  password_match jsonb;
  pin_match jsonb;
begin
  if trim(coalesce(p_identifier, '')) = '' or trim(coalesce(p_password, '')) = '' or trim(coalesce(p_pin, '')) = '' then
    raise exception 'Escribe tu usuario o correo, la contraseña y el PIN.';
  end if;
  for profile in
    select *
    from public.users
    where active is not false
      and (
        lower(trim(username)) = lower(trim(p_identifier))
        or lower(replace(username, ' ', '')) = lower(replace(trim(p_identifier), ' ', ''))
        or (email is not null and lower(trim(email)) = lower(trim(p_identifier)))
      )
    order by updated_at desc nulls last, primary_admin desc
  loop
    password_hash := coalesce(nullif(profile.password_hash, ''), profile.extra_data ->> 'password_hash', '');
    password_salt := coalesce(nullif(profile.password_salt, ''), profile.extra_data ->> 'password_salt', '');
    pin_hash := coalesce(nullif(profile.pin_hash, ''), profile.extra_data ->> 'pin_hash', '');
    pin_salt := coalesce(nullif(profile.pin_salt, ''), profile.extra_data ->> 'pin_salt', '');
    if public.ferrepos_login_secret_ok(
      trim(p_password),
      profile.password_hash,
      profile.password_salt,
      profile.extra_data ->> 'password_hash',
      profile.extra_data ->> 'password_salt'
    ) then
      if pin_hash = '' then
        raise exception 'Este usuario no tiene PIN guardado en la nube. Sincroniza desde el equipo del administrador.';
      end if;
      if not public.ferrepos_login_secret_ok(
        trim(p_pin),
        profile.pin_hash,
        profile.pin_salt,
        profile.extra_data ->> 'pin_hash',
        profile.extra_data ->> 'pin_salt'
      ) then
        raise exception 'El PIN no coincide. Pide al administrador que lo restablezca en Usuarios y permisos.';
      end if;
      assigned := profile.negocio_id;
      return (to_jsonb(profile) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt')
        || jsonb_build_object(
          'negocio_id', assigned,
          'password_salt', password_salt,
          'password_hash', password_hash,
          'pin_salt', pin_salt,
          'pin_hash', pin_hash,
          'extra_data', coalesce(profile.extra_data, '{}'::jsonb) - 'temp_password' - 'access_pin' - 'recoverable_password' - 'recoverable_pin'
        );
    end if;
  end loop;
  if not exists (
    select 1
    from public.users
    where active is not false
      and (
        lower(trim(username)) = lower(trim(p_identifier))
        or lower(replace(username, ' ', '')) = lower(replace(trim(p_identifier), ' ', ''))
        or (email is not null and lower(trim(email)) = lower(trim(p_identifier)))
      )
  ) then
    raise exception 'No encontramos ese usuario o correo.';
  end if;
  raise exception 'La contraseña no coincide. Pide al administrador que la restablezca en Usuarios y permisos.';
end;
$$;

create or replace function public.inspect_employee_secret_format(p_identifier text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile public.users%rowtype;
  assigned uuid;
  extra jsonb;
  column_hash text;
  extra_hash text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para revisar el formato del acceso.';
  end if;
  assigned := public.current_negocio_id();
  if assigned is null then
    return jsonb_build_object('found', false);
  end if;
  select * into profile
  from public.users
  where negocio_id = assigned
    and (
      lower(trim(username)) = lower(trim(p_identifier))
      or (email is not null and lower(trim(email)) = lower(trim(p_identifier)))
    )
  order by primary_admin desc
  limit 1;
  if profile.id is null then
    return jsonb_build_object('found', false);
  end if;
  extra := coalesce(profile.extra_data, '{}'::jsonb);
  column_hash := coalesce(profile.password_hash, '');
  extra_hash := coalesce(extra ->> 'password_hash', '');
  return jsonb_build_object(
    'found', true,
    'username', profile.username,
    'debe_cambiar_password', coalesce(profile.debe_cambiar_password, false),
    'has_temp_password', coalesce(extra ->> 'temp_password', '') <> '',
    'column_hash_kind', case
      when column_hash = '' then 'empty'
      when lower(column_hash) like 'pbkdf2$%' then split_part(lower(column_hash), '$', 1) || '$' || split_part(lower(column_hash), '$', 2)
      else 'legacy-or-plain'
    end,
    'column_hash_len', length(column_hash),
    'column_salt_len', length(coalesce(profile.password_salt, '')),
    'column_hex_lower', column_hash = lower(column_hash),
    'extra_hash_kind', case
      when extra_hash = '' then 'empty'
      when lower(extra_hash) like 'pbkdf2$%' then split_part(lower(extra_hash), '$', 1) || '$' || split_part(lower(extra_hash), '$', 2)
      else 'legacy-or-plain'
    end,
    'extra_hash_len', length(extra_hash),
    'extra_salt_len', length(coalesce(extra ->> 'password_salt', '')),
    'column_equals_extra', column_hash <> '' and column_hash = extra_hash and coalesce(profile.password_salt, '') = coalesce(extra ->> 'password_salt', ''),
    'pin_column_len', length(coalesce(profile.pin_hash, '')),
    'pin_extra_len', length(coalesce(extra ->> 'pin_hash', '')),
    'updated_at', profile.updated_at
  );
end;
$$;

create or replace function public.claim_employee_sync(p_identifier text, p_password text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile jsonb;
  assigned uuid;
  correo text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para sincronizar.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  correo := profile ->> 'email';
  if assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  insert into public.sync_members (user_id, negocio_id) values (auth.uid(), assigned)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id;
  insert into public.negocio_miembros (user_id, negocio_id, email) values (auth.uid(), assigned, correo)
  on conflict (user_id) do update set negocio_id = excluded.negocio_id, email = excluded.email;
  return profile;
end;
$$;

create or replace function public.pull_negocio_rows(p_table text, p_identifier text, p_password text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  profile jsonb;
  assigned uuid;
  allowed text[] := array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ];
  result jsonb;
begin
  if not (p_table = any(allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  if p_table = 'users' then
    select coalesce(jsonb_agg(
      jsonb_set(to_jsonb(t) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt', '{extra_data}', public.strip_user_recoverable(t.extra_data))
    ), '[]'::jsonb)
    into result
    from public.users as t
    where t.negocio_id is null or t.negocio_id = assigned;
    return coalesce(result, '[]'::jsonb);
  end if;
  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from public.%I t where t.negocio_id is null or t.negocio_id = $1',
    p_table
  ) into result using assigned;
  return coalesce(result, '[]'::jsonb);
end;
$$;

create or replace function public.push_negocio_row(p_table text, p_row jsonb, p_identifier text, p_password text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  profile jsonb;
  assigned uuid;
  allowed text[] := array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns', 'settings'
  ];
  v_payload jsonb;
  v_local_id bigint;
  v_saved jsonb;
  v_existing public.users%rowtype;
  v_incoming_extra jsonb;
  v_id uuid;
  v_set text;
  v_exists boolean;
begin
  if not (p_table = any(allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  if assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  v_payload := coalesce(p_row, '{}'::jsonb) || jsonb_build_object('negocio_id', assigned, 'pendiente_sincronizar', false, 'updated_at', now());
  if p_table = 'settings' then
    v_payload := v_payload || jsonb_build_object('id', coalesce(nullif(v_payload ->> 'id', ''), assigned::text));
    delete from public.settings as s where s.id = v_payload ->> 'id' or s.negocio_id = assigned;
    insert into public.settings select * from jsonb_populate_record(null::public.settings, v_payload)
    returning to_jsonb(public.settings.*) into v_saved;
    return coalesce(v_saved, v_payload);
  end if;
  v_local_id := nullif(v_payload ->> 'local_id', '')::bigint;
  if p_table = 'users' then
    v_payload := v_payload - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt';
    v_incoming_extra := coalesce(v_payload -> 'extra_data', '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt' - 'temp_password' - 'access_pin';
    select * into v_existing
    from public.users as u
    where u.negocio_id = assigned
      and (
        (v_local_id is not null and u.local_id = v_local_id)
        or (v_payload ->> 'username' is not null and lower(u.username) = lower(v_payload ->> 'username'))
      )
    order by u.updated_at desc nulls last
    limit 1;
    if v_existing.id is not null then
      update public.users as u
      set name = coalesce(nullif(v_payload ->> 'name', ''), u.name),
          role = coalesce(nullif(v_payload ->> 'role', ''), u.role),
          role_id = coalesce(nullif(v_payload ->> 'role_id', '')::bigint, u.role_id),
          role_name = coalesce(v_payload ->> 'role_name', u.role_name),
          permissions = coalesce(v_payload -> 'permissions', u.permissions),
          extra_role_ids = coalesce(v_payload -> 'extra_role_ids', u.extra_role_ids),
          active = coalesce((v_payload ->> 'active')::boolean, u.active),
          phone = coalesce(v_payload ->> 'phone', u.phone),
          address = coalesce(v_payload ->> 'address', u.address),
          email = coalesce(v_payload ->> 'email', u.email),
          email_notifications = coalesce((v_payload ->> 'email_notifications')::boolean, u.email_notifications),
          pin_length = coalesce(nullif(v_payload ->> 'pin_length', '')::integer, u.pin_length),
          debe_cambiar_password = coalesce((v_payload ->> 'debe_cambiar_password')::boolean, u.debe_cambiar_password),
          extra_data = (coalesce(u.extra_data, '{}'::jsonb) || v_incoming_extra)
            || jsonb_strip_nulls(jsonb_build_object(
              'password_hash', u.extra_data -> 'password_hash',
              'password_salt', u.extra_data -> 'password_salt',
              'pin_hash', u.extra_data -> 'pin_hash',
              'pin_salt', u.extra_data -> 'pin_salt'
            )),
          pendiente_sincronizar = false,
          updated_at = now()
      where u.id = v_existing.id
      returning to_jsonb(u.*) into v_saved;
      return coalesce(v_saved, v_payload);
    end if;
    v_payload := v_payload || jsonb_build_object('extra_data', v_incoming_extra);
  end if;
  v_id := null;
  if nullif(btrim(coalesce(v_payload ->> 'id', '')), '') is not null then
    begin
      v_id := (v_payload ->> 'id')::uuid;
    exception when invalid_text_representation then
      v_id := null;
    end;
  end if;
  if v_id is null and v_local_id is not null then
    execute format('select id from public.%I where negocio_id = $1 and local_id = $2 limit 1', p_table)
      into v_id using assigned, v_local_id;
  end if;
  if v_id is null and p_table = 'products' and nullif(v_payload ->> 'barcode', '') is not null then
    select p.id into v_id
    from public.products as p
    where p.negocio_id = assigned and p.barcode = v_payload ->> 'barcode'
    limit 1;
  end if;
  if v_id is null then
    v_id := gen_random_uuid();
  end if;
  v_payload := jsonb_set(coalesce(v_payload, '{}'::jsonb), '{id}', to_jsonb(v_id), true);

  execute format('select exists(select 1 from public.%I where id = $1)', p_table) into v_exists using v_id;
  if v_exists then
    select string_agg(format('%I = s.%I', c.column_name, c.column_name), ', ')
      into v_set
    from information_schema.columns as c
    where c.table_schema = 'public'
      and c.table_name = p_table
      and c.column_name <> 'id';
    execute format(
      'update public.%I as t set %s from jsonb_populate_record(null::public.%I, $1) as s where t.id = $2 returning to_jsonb(t.*)',
      p_table, v_set, p_table
    ) into v_saved using v_payload, v_id;
  elsif v_local_id is not null then
    select string_agg(format('%I = excluded.%I', c.column_name, c.column_name), ', ')
      into v_set
    from information_schema.columns as c
    where c.table_schema = 'public'
      and c.table_name = p_table
      and c.column_name <> 'id';
    execute format(
      'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) on conflict (negocio_id, local_id) do update set %s returning to_jsonb(%I.*)',
      p_table, p_table, v_set, p_table
    ) into v_saved using v_payload;
  else
    execute format(
      'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(%I.*)',
      p_table, p_table, p_table
    ) into v_saved using v_payload;
  end if;
  return coalesce(v_saved, v_payload);
end;
$$;

create or replace function public.delete_negocio_row(p_table text, p_local_id bigint, p_identifier text, p_password text, p_pin text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  profile jsonb;
  assigned uuid;
  allowed text[] := array[
    'products', 'sales', 'credits', 'credit_payments', 'customers', 'quotes', 'returns',
    'users', 'roles', 'partners', 'capital_moves',
    'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups',
    'suppliers', 'purchases', 'supplier_payments', 'shifts', 'cash_movements',
    'categories', 'warehouses', 'warehouse_stocks', 'stock_moves',
    'combos', 'warranties', 'campaigns'
  ];
begin
  if not (p_table = any(allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  if assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  execute format('delete from public.%I where negocio_id = $1 and local_id = $2', p_table)
    using assigned, p_local_id;
end;
$$;

create or replace function public.check_negocio_updates(p_since timestamptz, p_identifier text default null, p_password text default null, p_pin text default null)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  assigned uuid;
  profile jsonb;
  t text;
  found boolean;
  allowed text[] := array[
    'sales', 'purchases', 'cash_movements', 'quotes', 'products', 'warehouse_stocks', 'settings'
  ];
begin
  if auth.uid() is not null then
    assigned := public.current_negocio_id();
  end if;
  if assigned is null and p_identifier is not null then
    profile := public.login_employee_profile(p_identifier, p_password, p_pin);
    assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  end if;
  if assigned is null then
    return false;
  end if;
  foreach t in array allowed loop
    begin
      execute format(
        'select exists(select 1 from public.%I where negocio_id = $1 and updated_at > $2)',
        t
      ) into found using assigned, coalesce(p_since, '-infinity'::timestamptz);
    exception when undefined_table or undefined_column then
      found := false;
    end;
    if found then
      return true;
    end if;
  end loop;
  return false;
end;
$$;

revoke all on function public.ferrepos_hmac_sha256(bytea, bytea) from public;
revoke all on function public.ferrepos_digest_sha256(bytea) from public;
revoke all on function public.ferrepos_xor_bytea(bytea, bytea) from public;
revoke all on function public.ferrepos_pbkdf2_sha256(text, text, integer) from public;
revoke all on function public.ferrepos_verify_secret(text, text, text) from public;
revoke all on function public.ferrepos_match_stored_secret(text, text, text, text, text) from public;
revoke all on function public.inspect_employee_secret_format(text) from public;
grant execute on function public.ferrepos_hmac_sha256(bytea, bytea) to anon, authenticated;
grant execute on function public.ferrepos_digest_sha256(bytea) to anon, authenticated;
grant execute on function public.ferrepos_xor_bytea(bytea, bytea) to anon, authenticated;
grant execute on function public.ferrepos_pbkdf2_sha256(text, text, integer) to anon, authenticated;
grant execute on function public.ferrepos_verify_secret(text, text, text) to anon, authenticated;
grant execute on function public.inspect_employee_secret_format(text) to authenticated;
drop function if exists public.admin_set_user_login_secrets(text, text, bigint, text, text, text, text, integer, boolean, jsonb);

create or replace function public.admin_set_user_login_secrets(
  p_username text,
  p_email text,
  p_local_id bigint,
  p_password text,
  p_pin text,
  p_pin_length integer,
  p_debe_cambiar_password boolean,
  p_extra_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_negocio_id uuid;
  v_updated_count integer := 0;
  v_remote public.users%rowtype;
  v_user_id uuid;
  v_password_hash text;
  v_pin_hash text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para guardar el acceso.';
  end if;
  v_negocio_id := public.current_negocio_id();
  if v_negocio_id is null then
    raise exception 'No se encontró el negocio de esta sesión.';
  end if;
  if not exists (
    select 1
    from public.users as u
    where u.negocio_id = v_negocio_id
      and u.active is not false
      and (u.primary_admin or u.role = 'admin')
      and u.email is not null
      and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    raise exception 'Solo un administrador puede guardar la contraseña y el PIN.';
  end if;
  if coalesce(trim(p_password), '') <> '' then
    v_password_hash := extensions.crypt(trim(p_password), extensions.gen_salt('bf', 8));
  end if;
  if coalesce(trim(p_pin), '') <> '' then
    v_pin_hash := extensions.crypt(trim(p_pin), extensions.gen_salt('bf', 8));
  end if;
  select u.id into v_user_id
  from public.users as u
  where u.negocio_id = v_negocio_id
    and (
      (p_email is not null and u.email is not null and lower(trim(u.email)) = lower(trim(p_email)))
      or (p_username is not null and lower(trim(u.username)) = lower(trim(p_username)))
      or (p_local_id is not null and u.local_id = p_local_id)
    )
  order by u.updated_at desc nulls last
  limit 1;
  if v_user_id is null then
    raise exception 'No encontramos ese usuario en la nube para guardar el acceso.';
  end if;
  perform set_config('ferrepos.allow_secret_write', '1', true);
  update public.users as u
  set password_salt = case when v_password_hash is null then u.password_salt else 'bcrypt' end,
      password_hash = coalesce(v_password_hash, u.password_hash),
      pin_salt = case when v_pin_hash is null then u.pin_salt else 'bcrypt' end,
      pin_hash = coalesce(v_pin_hash, u.pin_hash),
      pin_length = coalesce(p_pin_length, u.pin_length),
      debe_cambiar_password = false,
      extra_data = (coalesce(u.extra_data, '{}'::jsonb) - 'temp_password' - 'access_pin')
        || coalesce(p_extra_data, '{}'::jsonb)
        || jsonb_build_object(
          'password_salt', case when v_password_hash is null then coalesce(u.extra_data ->> 'password_salt', u.password_salt) else 'bcrypt' end,
          'password_hash', coalesce(v_password_hash, u.password_hash),
          'pin_salt', case when v_pin_hash is null then coalesce(u.extra_data ->> 'pin_salt', u.pin_salt) else 'bcrypt' end,
          'pin_hash', coalesce(v_pin_hash, u.pin_hash)
        ),
      updated_at = now()
  where u.id = v_user_id;
  get diagnostics v_updated_count = row_count;
  if v_updated_count = 0 then
    raise exception 'No encontramos ese usuario en la nube para guardar el acceso.';
  end if;
  select * into v_remote
  from public.users as u
  where u.id = v_user_id;
  if v_password_hash is not null and v_remote.password_hash is distinct from extensions.crypt(trim(p_password), v_remote.password_hash) then
    raise exception 'La nube no pudo verificar la contraseña recién guardada.';
  end if;
  if v_pin_hash is not null and v_remote.pin_hash is distinct from extensions.crypt(trim(p_pin), v_remote.pin_hash) then
    raise exception 'La nube no pudo verificar el PIN recién guardado.';
  end if;
  return jsonb_build_object(
    'updated', v_updated_count,
    'username', v_remote.username,
    'email', v_remote.email,
    'password_hash', v_remote.password_hash,
    'password_salt', v_remote.password_salt,
    'pin_hash', v_remote.pin_hash,
    'pin_salt', v_remote.pin_salt,
    'debe_cambiar_password', false,
    'extra_data', v_remote.extra_data
  );
end;
$$;

create or replace function public.employee_change_own_password(
  p_identifier text,
  p_password text,
  p_pin text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_user public.users%rowtype;
  v_password_hash text;
  v_remote public.users%rowtype;
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  if trim(coalesce(p_identifier, '')) = '' or trim(coalesce(p_password, '')) = '' then
    raise exception 'Escribe tu usuario o correo y la contraseña actual.';
  end if;
  for v_user in
    select *
    from public.users as u
    where u.active is not false
      and (
        lower(trim(u.username)) = lower(trim(p_identifier))
        or lower(replace(u.username, ' ', '')) = lower(replace(trim(p_identifier), ' ', ''))
        or (u.email is not null and lower(trim(u.email)) = lower(trim(p_identifier)))
      )
    order by u.updated_at desc nulls last, u.primary_admin desc
  loop
    if public.ferrepos_login_secret_ok(
      trim(p_password),
      v_user.password_hash,
      v_user.password_salt,
      v_user.extra_data ->> 'password_hash',
      v_user.extra_data ->> 'password_salt'
    ) then
      if trim(coalesce(p_pin, '')) <> '' and not public.ferrepos_login_secret_ok(
        trim(p_pin),
        v_user.pin_hash,
        v_user.pin_salt,
        v_user.extra_data ->> 'pin_hash',
        v_user.extra_data ->> 'pin_salt'
      ) then
        raise exception 'El PIN no coincide.';
      end if;
      v_password_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
      perform set_config('ferrepos.allow_secret_write', '1', true);
      update public.users as u
      set password_hash = v_password_hash,
          password_salt = 'bcrypt',
          debe_cambiar_password = false,
          extra_data = (coalesce(u.extra_data, '{}'::jsonb) - 'temp_password')
            || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', v_password_hash),
          updated_at = now()
      where u.id = v_user.id;
      select * into v_remote from public.users as u where u.id = v_user.id;
      if v_remote.password_hash is distinct from extensions.crypt(trim(p_new_password), v_remote.password_hash) then
        raise exception 'La nube no pudo verificar la contraseña recién guardada.';
      end if;
      return jsonb_build_object(
        'id', v_remote.id,
        'username', v_remote.username,
        'email', v_remote.email,
        'password_hash', v_remote.password_hash,
        'password_salt', v_remote.password_salt,
        'debe_cambiar_password', false
      );
    end if;
  end loop;
  raise exception 'La contraseña actual no coincide.';
end;
$$;

revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.employee_change_own_password(text, text, text, text) from public;
grant execute on function public.employee_change_own_password(text, text, text, text) to anon, authenticated;
revoke all on function public.ferrepos_login_secret_ok(text, text, text, text, text) from public;

revoke all on function public.login_employee_profile(text, text, text) from public;
revoke all on function public.claim_employee_sync(text, text, text) from public;
revoke all on function public.pull_negocio_rows(text, text, text, text) from public;
revoke all on function public.push_negocio_row(text, jsonb, text, text, text) from public;
revoke all on function public.check_negocio_updates(timestamptz, text, text, text) from public;
grant execute on function public.login_employee_profile(text, text, text) to anon, authenticated;
grant execute on function public.claim_employee_sync(text, text, text) to authenticated;
grant execute on function public.pull_negocio_rows(text, text, text, text) to anon, authenticated;
grant execute on function public.push_negocio_row(text, jsonb, text, text, text) to anon, authenticated;
revoke all on function public.delete_negocio_row(text, bigint, text, text, text) from public;
grant execute on function public.delete_negocio_row(text, bigint, text, text, text) to anon, authenticated;
grant execute on function public.check_negocio_updates(timestamptz, text, text, text) to anon, authenticated;

create or replace function public.push_user_profile(p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  v_negocio_id uuid;
  v_payload jsonb;
  v_local_id bigint;
  v_existing public.users%rowtype;
  v_extra jsonb;
  v_saved jsonb;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para guardar el usuario.';
  end if;
  v_negocio_id := public.current_negocio_id();
  if v_negocio_id is null then
    raise exception 'No se encontró el negocio de esta sesión.';
  end if;
  if not exists (
    select 1
    from public.users as u
    where u.negocio_id = v_negocio_id
      and u.active is not false
      and (u.primary_admin or u.role = 'admin')
      and u.email is not null
      and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    raise exception 'Solo un administrador puede guardar usuarios.';
  end if;
  v_payload := coalesce(p_row, '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt';
  v_payload := v_payload || jsonb_build_object('negocio_id', v_negocio_id, 'pendiente_sincronizar', false, 'updated_at', now());
  v_extra := coalesce(v_payload -> 'extra_data', '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt' - 'temp_password' - 'access_pin';
  v_local_id := nullif(v_payload ->> 'local_id', '')::bigint;
  select * into v_existing
  from public.users as u
  where u.negocio_id = v_negocio_id
    and (
      (v_local_id is not null and u.local_id = v_local_id)
      or (v_payload ->> 'email' is not null and u.email is not null and lower(u.email) = lower(v_payload ->> 'email'))
      or (v_payload ->> 'username' is not null and lower(u.username) = lower(v_payload ->> 'username'))
    )
  order by u.updated_at desc nulls last
  limit 1;
  if v_existing.id is not null then
    update public.users as u
    set local_id = coalesce(v_local_id, u.local_id),
        name = coalesce(nullif(v_payload ->> 'name', ''), u.name),
        username = coalesce(nullif(v_payload ->> 'username', ''), u.username),
        role = coalesce(nullif(v_payload ->> 'role', ''), u.role),
        role_id = coalesce(nullif(v_payload ->> 'role_id', '')::bigint, u.role_id),
        role_name = coalesce(v_payload ->> 'role_name', u.role_name),
        primary_admin = coalesce((v_payload ->> 'primary_admin')::boolean, u.primary_admin),
        permissions = coalesce(v_payload -> 'permissions', u.permissions),
        extra_role_ids = coalesce(v_payload -> 'extra_role_ids', u.extra_role_ids),
        active = coalesce((v_payload ->> 'active')::boolean, u.active),
        phone = coalesce(v_payload ->> 'phone', u.phone),
        address = coalesce(v_payload ->> 'address', u.address),
        email = coalesce(v_payload ->> 'email', u.email),
        email_notifications = coalesce((v_payload ->> 'email_notifications')::boolean, u.email_notifications),
        pin_length = coalesce(nullif(v_payload ->> 'pin_length', '')::integer, u.pin_length),
        debe_cambiar_password = coalesce((v_payload ->> 'debe_cambiar_password')::boolean, u.debe_cambiar_password),
        extra_data = (coalesce(u.extra_data, '{}'::jsonb) || v_extra)
          || jsonb_strip_nulls(jsonb_build_object(
            'password_hash', u.extra_data -> 'password_hash',
            'password_salt', u.extra_data -> 'password_salt',
            'pin_hash', u.extra_data -> 'pin_hash',
            'pin_salt', u.extra_data -> 'pin_salt'
          )),
        pendiente_sincronizar = false,
        updated_at = now()
    where u.id = v_existing.id
    returning to_jsonb(u.*) into v_saved;
    return v_saved;
  end if;
  insert into public.users as u (
    local_id, name, username, role, role_id, role_name, primary_admin, permissions, extra_role_ids,
    phone, address, email, email_notifications, pin_length, debe_cambiar_password, negocio_id,
    pendiente_sincronizar, extra_data, active, created_at, updated_at
  ) values (
    v_local_id,
    coalesce(nullif(v_payload ->> 'name', ''), v_payload ->> 'username', 'Usuario'),
    coalesce(nullif(v_payload ->> 'username', ''), 'usuario'),
    coalesce(nullif(v_payload ->> 'role', ''), 'employee'),
    nullif(v_payload ->> 'role_id', '')::bigint,
    v_payload ->> 'role_name',
    coalesce((v_payload ->> 'primary_admin')::boolean, false),
    coalesce(v_payload -> 'permissions', '[]'::jsonb),
    coalesce(v_payload -> 'extra_role_ids', '[]'::jsonb),
    v_payload ->> 'phone',
    v_payload ->> 'address',
    v_payload ->> 'email',
    coalesce((v_payload ->> 'email_notifications')::boolean, false),
    nullif(v_payload ->> 'pin_length', '')::integer,
    coalesce((v_payload ->> 'debe_cambiar_password')::boolean, false),
    v_negocio_id,
    false,
    v_extra,
    coalesce((v_payload ->> 'active')::boolean, true),
    coalesce(nullif(v_payload ->> 'created_at', '')::timestamptz, now()),
    now()
  )
  returning to_jsonb(u.*) into v_saved;
  return v_saved;
end;
$$;

create or replace function public.push_user_profiles(p_rows jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  item jsonb;
  saved jsonb := '[]'::jsonb;
begin
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' then
    raise exception 'Envía un lote de usuarios.';
  end if;
  if jsonb_array_length(p_rows) > 5 then
    raise exception 'El lote de usuarios es demasiado grande.';
  end if;
  for item in select value from jsonb_array_elements(p_rows)
  loop
    saved := saved || jsonb_build_array(public.push_user_profile(item));
  end loop;
  return saved;
end;
$$;

revoke all on function public.push_user_profile(jsonb) from public;
grant execute on function public.push_user_profile(jsonb) to authenticated;
revoke all on function public.push_user_profiles(jsonb) from public;
grant execute on function public.push_user_profiles(jsonb) to authenticated;

create or replace function public.employee_must_change_password(p_identifier text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_user public.users%rowtype;
begin
  if trim(coalesce(p_identifier, '')) = '' or trim(coalesce(p_pin, '')) = '' then
    raise exception 'Escribe el usuario o correo y el PIN.';
  end if;
  for v_user in
    select *
    from public.users as u
    where u.active is not false
      and (
        lower(trim(u.username)) = lower(trim(p_identifier))
        or lower(replace(u.username, ' ', '')) = lower(replace(trim(p_identifier), ' ', ''))
        or (u.email is not null and lower(trim(u.email)) = lower(trim(p_identifier)))
      )
    order by u.updated_at desc nulls last, u.primary_admin desc
  loop
    if public.ferrepos_login_secret_ok(
      trim(p_pin),
      v_user.pin_hash,
      v_user.pin_salt,
      v_user.extra_data ->> 'pin_hash',
      v_user.extra_data ->> 'pin_salt'
    ) then
      return jsonb_build_object(
        'id', v_user.id,
        'username', v_user.username,
        'email', v_user.email,
        'debe_cambiar_password', coalesce(v_user.debe_cambiar_password, false)
      );
    end if;
  end loop;
  raise exception 'Usuario o PIN incorrecto.';
end;
$$;

revoke all on function public.employee_must_change_password(text, text) from public;
grant execute on function public.employee_must_change_password(text, text) to anon, authenticated;

create table if not exists public.password_reset_challenges (
  email text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.password_reset_challenges enable row level security;

create or replace function public.strip_user_recoverable(p_extra jsonb)
returns jsonb
language sql
immutable
as $$
  select coalesce(p_extra, '{}'::jsonb) - 'temp_password' - 'access_pin' - 'recoverable_password' - 'recoverable_pin';
$$;

create or replace function public.protect_user_login_secrets()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and current_setting('ferrepos.allow_secret_write', true) is distinct from '1' then
    new.password_hash := old.password_hash;
    new.password_salt := old.password_salt;
    new.pin_hash := old.pin_hash;
    new.pin_salt := old.pin_salt;
    new.extra_data := public.strip_user_recoverable(coalesce(new.extra_data, '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt')
      || jsonb_strip_nulls(jsonb_build_object(
        'password_hash', old.extra_data -> 'password_hash',
        'password_salt', old.extra_data -> 'password_salt',
        'pin_hash', old.extra_data -> 'pin_hash',
        'pin_salt', old.extra_data -> 'pin_salt',
        'recoverable_password', old.extra_data -> 'recoverable_password',
        'recoverable_pin', old.extra_data -> 'recoverable_pin'
      ));
  end if;
  return new;
end;
$$;

drop trigger if exists protect_user_login_secrets on public.users;
create trigger protect_user_login_secrets
before update on public.users
for each row
execute procedure public.protect_user_login_secrets();

create or replace function public.register_password_reset_challenge(p_email text, p_code_hash text)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
begin
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'Escribe el correo de la cuenta.';
  end if;
  if coalesce(trim(p_code_hash), '') = '' then
    raise exception 'No se pudo preparar el código de recuperación.';
  end if;
  if not exists (
    select 1 from public.users as u
    where u.active is not false
      and u.email is not null
      and lower(trim(u.email)) = v_email
  ) then
    raise exception 'No encontramos una cuenta con ese correo.';
  end if;
  insert into public.password_reset_challenges as c (email, code_hash, expires_at, attempts, created_at)
  values (v_email, trim(p_code_hash), now() + interval '10 minutes', 0, now())
  on conflict (email) do update
    set code_hash = excluded.code_hash,
        expires_at = excluded.expires_at,
        attempts = 0,
        created_at = now();
  return jsonb_build_object('ok', true, 'email', v_email);
end;
$$;

create or replace function public.reset_password_with_code(p_email text, p_code text, p_new_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_email text := lower(trim(coalesce(p_email, '')));
  v_challenge public.password_reset_challenges%rowtype;
  v_user public.users%rowtype;
  v_password_hash text;
  v_code_hash text;
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  if v_email = '' or trim(coalesce(p_code, '')) = '' then
    raise exception 'Escribe el correo y el código de 6 dígitos.';
  end if;
  select * into v_challenge
  from public.password_reset_challenges as c
  where c.email = v_email;
  if v_challenge.email is null or v_challenge.expires_at <= now() then
    raise exception 'El código venció. Solicita uno nuevo.';
  end if;
  if v_challenge.attempts >= 5 then
    raise exception 'Demasiados intentos. Solicita un código nuevo.';
  end if;
  v_code_hash := encode(extensions.digest(trim(p_code), 'sha256'), 'hex');
  if v_challenge.code_hash is distinct from v_code_hash then
    update public.password_reset_challenges as c
    set attempts = c.attempts + 1
    where c.email = v_email;
    raise exception 'El código es incorrecto.';
  end if;
  select * into v_user
  from public.users as u
  where u.active is not false
    and u.email is not null
    and lower(trim(u.email)) = v_email
  order by u.updated_at desc nulls last, u.primary_admin desc
  limit 1;
  if v_user.id is null then
    raise exception 'No encontramos una cuenta con ese correo.';
  end if;
  v_password_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
  perform set_config('ferrepos.allow_secret_write', '1', true);
  update public.users as u
  set password_hash = v_password_hash,
      password_salt = 'bcrypt',
      debe_cambiar_password = false,
      extra_data = (coalesce(u.extra_data, '{}'::jsonb) - 'temp_password')
        || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', v_password_hash),
      updated_at = now()
  where u.id = v_user.id;
  delete from public.password_reset_challenges as c where c.email = v_email;
  if (select u.password_hash from public.users as u where u.id = v_user.id)
     is distinct from extensions.crypt(trim(p_new_password), v_password_hash) then
    raise exception 'La nube no pudo verificar la contraseña recién guardada.';
  end if;
  return jsonb_build_object(
    'ok', true,
    'email', v_email,
    'username', v_user.username,
    'password_hash', v_password_hash,
    'password_salt', 'bcrypt',
    'debe_cambiar_password', false
  );
end;
$$;

revoke all on function public.register_password_reset_challenge(text, text) from public;
grant execute on function public.register_password_reset_challenge(text, text) to anon, authenticated;
revoke all on function public.reset_password_with_code(text, text, text) from public;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'roles', 'capital_moves', 'payroll_employees', 'payroll_payments', 'leave_requests',
    'delivery_zones', 'vehicles', 'delivery_pickups', 'supplier_payments',
    'combos', 'warranties', 'campaigns', 'users', 'settings'
  ]
  loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then
      null;
    end;
  end loop;
end $$;

-- 0054: credenciales recuperables. El archivo supabase/0054-permissions-and-credentials.sql
-- reemplaza estas funciones; si reaplicas el esquema completo, vuelve a ejecutar ese SQL.

notify pgrst, 'reload schema';

-- Después de crear tu usuario en Authentication, autoriza su sincronización:
-- insert into public.sync_members (user_id) values ('UUID-DEL-USUARIO');
