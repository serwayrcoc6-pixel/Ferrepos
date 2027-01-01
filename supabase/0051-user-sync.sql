-- FerrePOS 0051: sincronizacion de usuarios sin timeout y sin reescribir hashes.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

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
  payload jsonb;
  local_id bigint;
  saved jsonb;
  existing public.users%rowtype;
  incoming_extra jsonb;
begin
  if not (p_table = any(allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  if assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  payload := coalesce(p_row, '{}'::jsonb) || jsonb_build_object('negocio_id', assigned, 'pendiente_sincronizar', false, 'updated_at', now());
  if p_table = 'settings' then
    payload := payload || jsonb_build_object('id', coalesce(nullif(payload ->> 'id', ''), assigned::text));
    delete from public.settings where id = payload ->> 'id' or negocio_id = assigned;
    insert into public.settings select * from jsonb_populate_record(null::public.settings, payload)
    returning to_jsonb(public.settings.*) into saved;
    return coalesce(saved, payload);
  end if;
  local_id := nullif(payload ->> 'local_id', '')::bigint;
  if p_table = 'users' then
    payload := payload - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt';
    incoming_extra := coalesce(payload -> 'extra_data', '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt' - 'temp_password' - 'access_pin';
    select * into existing
    from public.users
    where negocio_id = assigned
      and (
        (local_id is not null and public.users.local_id = local_id)
        or (payload ->> 'username' is not null and lower(username) = lower(payload ->> 'username'))
      )
    order by updated_at desc nulls last
    limit 1;
    if existing.id is not null then
      update public.users
      set name = coalesce(nullif(payload ->> 'name', ''), name),
          role = coalesce(nullif(payload ->> 'role', ''), role),
          role_id = coalesce(nullif(payload ->> 'role_id', '')::bigint, role_id),
          role_name = coalesce(payload ->> 'role_name', role_name),
          permissions = coalesce(payload -> 'permissions', permissions),
          extra_role_ids = coalesce(payload -> 'extra_role_ids', extra_role_ids),
          active = coalesce((payload ->> 'active')::boolean, active),
          phone = coalesce(payload ->> 'phone', phone),
          address = coalesce(payload ->> 'address', address),
          email = coalesce(payload ->> 'email', email),
          email_notifications = coalesce((payload ->> 'email_notifications')::boolean, email_notifications),
          pin_length = coalesce(nullif(payload ->> 'pin_length', '')::integer, pin_length),
          debe_cambiar_password = coalesce((payload ->> 'debe_cambiar_password')::boolean, debe_cambiar_password),
          extra_data = (coalesce(extra_data, '{}'::jsonb) || incoming_extra)
            || jsonb_strip_nulls(jsonb_build_object(
              'password_hash', extra_data -> 'password_hash',
              'password_salt', extra_data -> 'password_salt',
              'pin_hash', extra_data -> 'pin_hash',
              'pin_salt', extra_data -> 'pin_salt'
            )),
          pendiente_sincronizar = false,
          updated_at = now()
      where id = existing.id
      returning to_jsonb(public.users.*) into saved;
      return coalesce(saved, payload);
    end if;
    payload := payload || jsonb_build_object('extra_data', incoming_extra);
  end if;
  if local_id is not null then
    execute format('delete from public.%I where negocio_id = $1 and local_id = $2', p_table) using assigned, local_id;
  end if;
  execute format(
    'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(%I.*)',
    p_table, p_table, p_table
  ) into saved using payload;
  return coalesce(saved, payload);
end;
$$;

create or replace function public.push_user_profile(p_row jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  assigned uuid;
  payload jsonb;
  local_id bigint;
  existing public.users%rowtype;
  incoming_extra jsonb;
  saved jsonb;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para guardar el usuario.';
  end if;
  assigned := public.current_negocio_id();
  if assigned is null then
    raise exception 'No se encontró el negocio de esta sesión.';
  end if;
  if not exists (
    select 1
    from public.users
    where negocio_id = assigned
      and active is not false
      and (primary_admin or role = 'admin')
      and email is not null
      and lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  ) then
    raise exception 'Solo un administrador puede guardar usuarios.';
  end if;
  payload := coalesce(p_row, '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt';
  payload := payload || jsonb_build_object('negocio_id', assigned, 'pendiente_sincronizar', false, 'updated_at', now());
  incoming_extra := coalesce(payload -> 'extra_data', '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt' - 'temp_password' - 'access_pin';
  local_id := nullif(payload ->> 'local_id', '')::bigint;
  select * into existing
  from public.users
  where negocio_id = assigned
    and (
      (local_id is not null and public.users.local_id = local_id)
      or (payload ->> 'email' is not null and email is not null and lower(email) = lower(payload ->> 'email'))
      or (payload ->> 'username' is not null and lower(username) = lower(payload ->> 'username'))
    )
  order by updated_at desc nulls last
  limit 1;
  if existing.id is not null then
    update public.users
    set local_id = coalesce(nullif(payload ->> 'local_id', '')::bigint, local_id),
        name = coalesce(nullif(payload ->> 'name', ''), name),
        username = coalesce(nullif(payload ->> 'username', ''), username),
        role = coalesce(nullif(payload ->> 'role', ''), role),
        role_id = coalesce(nullif(payload ->> 'role_id', '')::bigint, role_id),
        role_name = coalesce(payload ->> 'role_name', role_name),
        primary_admin = coalesce((payload ->> 'primary_admin')::boolean, primary_admin),
        permissions = coalesce(payload -> 'permissions', permissions),
        extra_role_ids = coalesce(payload -> 'extra_role_ids', extra_role_ids),
        active = coalesce((payload ->> 'active')::boolean, active),
        phone = coalesce(payload ->> 'phone', phone),
        address = coalesce(payload ->> 'address', address),
        email = coalesce(payload ->> 'email', email),
        email_notifications = coalesce((payload ->> 'email_notifications')::boolean, email_notifications),
        pin_length = coalesce(nullif(payload ->> 'pin_length', '')::integer, pin_length),
        debe_cambiar_password = coalesce((payload ->> 'debe_cambiar_password')::boolean, debe_cambiar_password),
        extra_data = (coalesce(extra_data, '{}'::jsonb) || incoming_extra)
          || jsonb_strip_nulls(jsonb_build_object(
            'password_hash', extra_data -> 'password_hash',
            'password_salt', extra_data -> 'password_salt',
            'pin_hash', extra_data -> 'pin_hash',
            'pin_salt', extra_data -> 'pin_salt'
          )),
        pendiente_sincronizar = false,
        updated_at = now()
    where id = existing.id
    returning to_jsonb(public.users.*) into saved;
    return saved;
  end if;
  insert into public.users (
    local_id, name, username, role, role_id, role_name, primary_admin, permissions, extra_role_ids,
    phone, address, email, email_notifications, pin_length, debe_cambiar_password, negocio_id,
    pendiente_sincronizar, extra_data, active, created_at, updated_at
  ) values (
    local_id,
    coalesce(nullif(payload ->> 'name', ''), payload ->> 'username', 'Usuario'),
    coalesce(nullif(payload ->> 'username', ''), 'usuario'),
    coalesce(nullif(payload ->> 'role', ''), 'employee'),
    nullif(payload ->> 'role_id', '')::bigint,
    payload ->> 'role_name',
    coalesce((payload ->> 'primary_admin')::boolean, false),
    coalesce(payload -> 'permissions', '[]'::jsonb),
    coalesce(payload -> 'extra_role_ids', '[]'::jsonb),
    payload ->> 'phone',
    payload ->> 'address',
    payload ->> 'email',
    coalesce((payload ->> 'email_notifications')::boolean, false),
    nullif(payload ->> 'pin_length', '')::integer,
    coalesce((payload ->> 'debe_cambiar_password')::boolean, false),
    assigned,
    false,
    incoming_extra,
    coalesce((payload ->> 'active')::boolean, true),
    coalesce(nullif(payload ->> 'created_at', '')::timestamptz, now()),
    now()
  )
  returning to_jsonb(public.users.*) into saved;
  return saved;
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

revoke all on function public.push_negocio_row(text, jsonb, text, text, text) from public;
grant execute on function public.push_negocio_row(text, jsonb, text, text, text) to anon, authenticated;
revoke all on function public.push_user_profile(jsonb) from public;
grant execute on function public.push_user_profile(jsonb) to authenticated;
revoke all on function public.push_user_profiles(jsonb) from public;
grant execute on function public.push_user_profiles(jsonb) to authenticated;

notify pgrst, 'reload schema';
