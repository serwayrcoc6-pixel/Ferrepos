-- FerrePOS Versión 0027
-- Pega TODO este bloque en el SQL Editor de Supabase y ejecútalo una sola vez.
-- Es idempotente: crea tablas/columnas faltantes y recarga la caché de PostgREST.

create extension if not exists "pgcrypto";

create table if not exists public.negocios (
  id uuid primary key default gen_random_uuid(),
  name text not null default 'Mi Negocio',
  created_at timestamptz not null default now()
);

create table if not exists public.negocio_miembros (
  user_id uuid primary key,
  negocio_id uuid not null,
  email text,
  created_at timestamptz not null default now()
);

create table if not exists public.sync_members (
  user_id uuid primary key,
  created_at timestamptz not null default now()
);

alter table public.sync_members add column if not exists negocio_id uuid;
alter table public.negocio_miembros add column if not exists email text;
alter table public.negocio_miembros add column if not exists created_at timestamptz not null default now();
alter table public.negocios add column if not exists name text not null default 'Mi Negocio';
alter table public.negocios add column if not exists created_at timestamptz not null default now();
alter table public.negocios add column if not exists extra_data jsonb not null default '{}'::jsonb;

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
    execute format('create index if not exists %I on public.%I (negocio_id)', t || '_negocio_id_idx', t);
  end loop;
end $$;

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
alter table public.users add column if not exists negocio_id uuid;
alter table public.users add column if not exists pendiente_sincronizar boolean not null default false;
alter table public.users add column if not exists updated_at timestamptz not null default now();
alter table public.users add column if not exists extra_data jsonb not null default '{}'::jsonb;

alter table public.products add column if not exists local_id bigint;
alter table public.products add column if not exists unit text;
alter table public.products add column if not exists size text;
alter table public.products add column if not exists size_group text;
alter table public.products add column if not exists pack_size numeric(12,2) default 0;
alter table public.products add column if not exists pack_price numeric(12,2) default 0;
alter table public.products add column if not exists pack_label text default 'Caja';
alter table public.products add column if not exists warranty_days integer;
alter table public.products add column if not exists weight numeric(12,3);
alter table public.products add column if not exists weight_unit text;
alter table public.products add column if not exists photo_path text;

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

alter table public.customers add column if not exists address text;
alter table public.customers add column if not exists credit_terms jsonb;
alter table public.customers add column if not exists credit_limit numeric(12,2);
alter table public.customers add column if not exists points_expire_at bigint;
alter table public.customers add column if not exists store_credit numeric(12,2) default 0;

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

alter table public.returns add column if not exists customer_id bigint;
alter table public.returns add column if not exists condition text;
alter table public.returns add column if not exists destination text;

alter table public.credit_payments add column if not exists balance_before numeric(12,2);
alter table public.credit_payments add column if not exists balance_after numeric(12,2);
alter table public.credit_payments add column if not exists cashier_name text;

alter table public.partners add column if not exists reinvest boolean not null default false;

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

create unique index if not exists products_negocio_barcode_uidx on public.products (negocio_id, barcode);
create unique index if not exists products_negocio_local_uidx on public.products (negocio_id, local_id);
create unique index if not exists sales_negocio_local_uidx on public.sales (negocio_id, local_id);
create unique index if not exists credits_negocio_customer_uidx on public.credits (negocio_id, customer_name);
create unique index if not exists users_negocio_username_uidx on public.users (negocio_id, username);
create unique index if not exists users_negocio_local_uidx on public.users (negocio_id, local_id);
create unique index if not exists customers_negocio_local_uidx on public.customers (negocio_id, local_id);
create unique index if not exists credit_payments_negocio_local_uidx on public.credit_payments (negocio_id, local_id);
create unique index if not exists quotes_negocio_local_uidx on public.quotes (negocio_id, local_id);
create unique index if not exists returns_negocio_local_uidx on public.returns (negocio_id, local_id);
create unique index if not exists partners_negocio_local_uidx on public.partners (negocio_id, local_id);
create unique index if not exists suppliers_negocio_local_uidx on public.suppliers (negocio_id, local_id);
create unique index if not exists settings_negocio_uidx on public.settings (negocio_id);

grant select, insert, update, delete on table public.users to authenticated;
grant select, insert, update, delete on table public.products to authenticated;
grant select, insert, update, delete on table public.sales to authenticated;
grant select, insert, update, delete on table public.customers to authenticated;
grant select, insert, update, delete on table public.credits to authenticated;
grant select, insert, update, delete on table public.credit_payments to authenticated;
grant select, insert, update, delete on table public.quotes to authenticated;
grant select, insert, update, delete on table public.returns to authenticated;
grant select, insert, update, delete on table public.partners to authenticated;
grant select, insert, update, delete on table public.suppliers to authenticated;
grant select, insert, update, delete on table public.settings to authenticated;
grant select, insert, update on table public.negocios to authenticated;
grant select, insert, update on table public.negocio_miembros to authenticated;
grant select, insert, update on table public.sync_members to authenticated;

notify pgrst, 'reload schema';
