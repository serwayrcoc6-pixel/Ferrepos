-- FerrePOS 0055: id nunca nulo al sincronizar, y turnos de caja por usuario.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

alter table public.shifts add column if not exists user_id bigint;

create unique index if not exists products_negocio_local_uidx on public.products (negocio_id, local_id);
create unique index if not exists products_negocio_barcode_uidx on public.products (negocio_id, barcode);
create unique index if not exists sales_negocio_local_uidx on public.sales (negocio_id, local_id);
create unique index if not exists credits_negocio_local_uidx on public.credits (negocio_id, local_id);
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

grant execute on function public.push_negocio_row(text, jsonb, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
