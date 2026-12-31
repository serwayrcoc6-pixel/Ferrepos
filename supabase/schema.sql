-- FerrePOS · esquema completo para el SQL Editor de Supabase
-- Se puede ejecutar más de una vez: crea lo que falte y agrega columnas nuevas.
-- La app funciona sin Supabase. La sincronización solo acepta una sesión autenticada
-- cuyo UUID esté en public.sync_members.
-- Los PIN y las contraseñas en texto no se guardan. En users solo viajan hashes del PIN para el acceso multi-dispositivo.

create extension if not exists "pgcrypto";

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
  active boolean not null default true,
  created_at timestamptz not null default now()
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

-- Después de crear tu usuario en Authentication, autoriza su sincronización:
-- insert into public.sync_members (user_id) values ('UUID-DEL-USUARIO');
