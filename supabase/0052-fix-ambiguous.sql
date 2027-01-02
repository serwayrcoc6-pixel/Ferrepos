-- FerrePOS 0052: corrige local_id ambiguo (42702) al guardar o sincronizar usuarios.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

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
  update public.users as u
  set password_salt = case when v_password_hash is null then u.password_salt else 'bcrypt' end,
      password_hash = coalesce(v_password_hash, u.password_hash),
      pin_salt = case when v_pin_hash is null then u.pin_salt else 'bcrypt' end,
      pin_hash = coalesce(v_pin_hash, u.pin_hash),
      pin_length = coalesce(p_pin_length, u.pin_length),
      debe_cambiar_password = coalesce(p_debe_cambiar_password, u.debe_cambiar_password),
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
    'debe_cambiar_password', v_remote.debe_cambiar_password,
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
  v_profile jsonb;
  v_user_id uuid;
  v_password_hash text;
  v_remote public.users%rowtype;
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  v_profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  v_user_id := nullif(v_profile ->> 'id', '')::uuid;
  if v_user_id is null then
    raise exception 'No encontramos tu usuario para guardar la contraseña.';
  end if;
  v_password_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
  update public.users as u
  set password_hash = v_password_hash,
      password_salt = 'bcrypt',
      debe_cambiar_password = false,
      extra_data = (coalesce(u.extra_data, '{}'::jsonb) - 'temp_password')
        || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', v_password_hash),
      updated_at = now()
  where u.id = v_user_id;
  select * into v_remote from public.users as u where u.id = v_user_id;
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

create or replace function public.push_negocio_row(p_table text, p_row jsonb, p_identifier text, p_password text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public
set statement_timeout = '30s'
as $$
declare
  v_profile jsonb;
  v_assigned uuid;
  v_allowed text[] := array[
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
begin
  if not (p_table = any(v_allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  v_profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  v_assigned := nullif(v_profile ->> 'negocio_id', '')::uuid;
  if v_assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  v_payload := coalesce(p_row, '{}'::jsonb) || jsonb_build_object('negocio_id', v_assigned, 'pendiente_sincronizar', false, 'updated_at', now());
  if p_table = 'settings' then
    v_payload := v_payload || jsonb_build_object('id', coalesce(nullif(v_payload ->> 'id', ''), v_assigned::text));
    delete from public.settings as s where s.id = v_payload ->> 'id' or s.negocio_id = v_assigned;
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
    where u.negocio_id = v_assigned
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
  if v_local_id is not null then
    execute format('delete from public.%I where negocio_id = $1 and local_id = $2', p_table) using v_assigned, v_local_id;
  end if;
  execute format(
    'insert into public.%I select * from jsonb_populate_record(null::public.%I, $1) returning to_jsonb(%I.*)',
    p_table, p_table, p_table
  ) into v_saved using v_payload;
  return coalesce(v_saved, v_payload);
end;
$$;

revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.employee_change_own_password(text, text, text, text) from public;
grant execute on function public.employee_change_own_password(text, text, text, text) to anon, authenticated;
revoke all on function public.push_user_profile(jsonb) from public;
grant execute on function public.push_user_profile(jsonb) to authenticated;
revoke all on function public.employee_must_change_password(text, text) from public;
grant execute on function public.employee_must_change_password(text, text) to anon, authenticated;
revoke all on function public.push_negocio_row(text, jsonb, text, text, text) from public;
grant execute on function public.push_negocio_row(text, jsonb, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
