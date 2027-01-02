-- FerrePOS 0054: credenciales recuperables solo para el administrador.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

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

create or replace function public.ferrepos_admin_negocio(p_identifier text, p_password text, p_pin text)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_negocio uuid;
  v_user public.users%rowtype;
begin
  if auth.uid() is not null then
    v_negocio := public.current_negocio_id();
    if v_negocio is not null and exists (
      select 1 from public.users as u
      where u.negocio_id = v_negocio
        and u.active is not false
        and (u.primary_admin or u.role = 'admin')
        and u.email is not null
        and lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
    ) then
      return v_negocio;
    end if;
  end if;
  if trim(coalesce(p_identifier, '')) = '' or trim(coalesce(p_password, '')) = '' or trim(coalesce(p_pin, '')) = '' then
    raise exception 'Solo un administrador puede ver la contraseña y el PIN.';
  end if;
  for v_user in
    select * from public.users as u
    where u.active is not false
      and (u.primary_admin or u.role = 'admin')
      and (
        lower(trim(u.username)) = lower(trim(p_identifier))
        or (u.email is not null and lower(trim(u.email)) = lower(trim(p_identifier)))
      )
  loop
    if public.ferrepos_login_secret_ok(trim(p_password), v_user.password_hash, v_user.password_salt, v_user.extra_data ->> 'password_hash', v_user.extra_data ->> 'password_salt')
       and public.ferrepos_login_secret_ok(trim(p_pin), v_user.pin_hash, v_user.pin_salt, v_user.extra_data ->> 'pin_hash', v_user.extra_data ->> 'pin_salt') then
      return v_user.negocio_id;
    end if;
  end loop;
  raise exception 'Solo un administrador puede ver la contraseña y el PIN.';
end;
$$;

create or replace function public.admin_get_user_credentials(p_identifier text default null, p_password text default null, p_pin text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_negocio uuid;
begin
  v_negocio := public.ferrepos_admin_negocio(p_identifier, p_password, p_pin);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'local_id', u.local_id,
      'username', u.username,
      'email', u.email,
      'password', coalesce(u.extra_data ->> 'recoverable_password', ''),
      'pin', coalesce(u.extra_data ->> 'recoverable_pin', '')
    ) order by u.username)
    from public.users as u
    where u.negocio_id = v_negocio
  ), '[]'::jsonb);
end;
$$;

create or replace function public.admin_set_user_login_secrets(
  p_username text, p_email text, p_local_id bigint, p_password text, p_pin text, p_pin_length integer, p_debe_cambiar_password boolean, p_extra_data jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_negocio_id uuid;
  v_user_id uuid;
  v_password_hash text;
  v_pin_hash text;
  v_remote public.users%rowtype;
begin
  v_negocio_id := public.ferrepos_admin_negocio(null, null, null);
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
      extra_data = public.strip_user_recoverable(coalesce(u.extra_data, '{}'::jsonb) || coalesce(p_extra_data, '{}'::jsonb))
        || jsonb_strip_nulls(jsonb_build_object(
          'password_salt', case when v_password_hash is null then coalesce(u.extra_data ->> 'password_salt', u.password_salt) else 'bcrypt' end,
          'password_hash', coalesce(v_password_hash, u.password_hash),
          'pin_salt', case when v_pin_hash is null then coalesce(u.extra_data ->> 'pin_salt', u.pin_salt) else 'bcrypt' end,
          'pin_hash', coalesce(v_pin_hash, u.pin_hash),
          'recoverable_password', case when v_password_hash is null then u.extra_data ->> 'recoverable_password' else trim(p_password) end,
          'recoverable_pin', case when v_pin_hash is null then u.extra_data ->> 'recoverable_pin' else trim(p_pin) end
        )),
      updated_at = now()
  where u.id = v_user_id;
  select * into v_remote from public.users as u where u.id = v_user_id;
  if v_password_hash is not null and v_remote.password_hash is distinct from extensions.crypt(trim(p_password), v_remote.password_hash) then
    raise exception 'La nube no pudo verificar la contraseña recién guardada.';
  end if;
  if v_pin_hash is not null and v_remote.pin_hash is distinct from extensions.crypt(trim(p_pin), v_remote.pin_hash) then
    raise exception 'La nube no pudo verificar el PIN recién guardado.';
  end if;
  return jsonb_build_object(
    'updated', 1, 'username', v_remote.username, 'email', v_remote.email,
    'password_hash', v_remote.password_hash, 'password_salt', v_remote.password_salt,
    'pin_hash', v_remote.pin_hash, 'pin_salt', v_remote.pin_salt, 'debe_cambiar_password', false
  );
end;
$$;

create or replace function public.employee_change_own_password(p_identifier text, p_password text, p_pin text, p_new_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
set statement_timeout = '30s'
as $$
declare
  v_user public.users%rowtype;
  v_password_hash text;
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  for v_user in
    select * from public.users as u
    where u.active is not false
      and (
        lower(trim(u.username)) = lower(trim(p_identifier))
        or (u.email is not null and lower(trim(u.email)) = lower(trim(p_identifier)))
      )
  loop
    if public.ferrepos_login_secret_ok(trim(p_password), v_user.password_hash, v_user.password_salt, v_user.extra_data ->> 'password_hash', v_user.extra_data ->> 'password_salt') then
      if trim(coalesce(p_pin, '')) <> '' and not public.ferrepos_login_secret_ok(trim(p_pin), v_user.pin_hash, v_user.pin_salt, v_user.extra_data ->> 'pin_hash', v_user.extra_data ->> 'pin_salt') then
        raise exception 'El PIN no coincide.';
      end if;
      v_password_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
      perform set_config('ferrepos.allow_secret_write', '1', true);
      update public.users as u
      set password_hash = v_password_hash, password_salt = 'bcrypt', debe_cambiar_password = false,
          extra_data = public.strip_user_recoverable(u.extra_data) || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', v_password_hash, 'recoverable_password', trim(p_new_password), 'recoverable_pin', coalesce(u.extra_data ->> 'recoverable_pin', '')),
          updated_at = now()
      where u.id = v_user.id;
      return jsonb_build_object('username', v_user.username, 'email', v_user.email, 'password_hash', v_password_hash, 'password_salt', 'bcrypt', 'debe_cambiar_password', false);
    end if;
  end loop;
  raise exception 'La contraseña actual no coincide.';
end;
$$;

create or replace function public.employee_set_own_pin(p_identifier text, p_password text, p_pin text, p_new_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_user public.users%rowtype;
  v_pin_hash text;
begin
  if trim(coalesce(p_new_pin, '')) !~ '^\d{4}(\d{2})?$' then
    raise exception 'El PIN debe tener 4 o 6 dígitos.';
  end if;
  for v_user in
    select * from public.users as u
    where u.active is not false
      and (
        lower(trim(u.username)) = lower(trim(p_identifier))
        or (u.email is not null and lower(trim(u.email)) = lower(trim(p_identifier)))
      )
  loop
    if public.ferrepos_login_secret_ok(trim(p_password), v_user.password_hash, v_user.password_salt, v_user.extra_data ->> 'password_hash', v_user.extra_data ->> 'password_salt')
       and public.ferrepos_login_secret_ok(trim(p_pin), v_user.pin_hash, v_user.pin_salt, v_user.extra_data ->> 'pin_hash', v_user.extra_data ->> 'pin_salt') then
      v_pin_hash := extensions.crypt(trim(p_new_pin), extensions.gen_salt('bf', 8));
      perform set_config('ferrepos.allow_secret_write', '1', true);
      update public.users as u
      set pin_hash = v_pin_hash, pin_salt = 'bcrypt', pin_length = length(trim(p_new_pin)),
          extra_data = public.strip_user_recoverable(u.extra_data) || jsonb_build_object('pin_salt', 'bcrypt', 'pin_hash', v_pin_hash, 'recoverable_pin', trim(p_new_pin), 'recoverable_password', coalesce(u.extra_data ->> 'recoverable_password', '')),
          updated_at = now()
      where u.id = v_user.id;
      return jsonb_build_object('username', v_user.username, 'pin_hash', v_pin_hash, 'pin_salt', 'bcrypt');
    end if;
  end loop;
  raise exception 'La contraseña o el PIN actual no coinciden.';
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
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  select * into v_challenge from public.password_reset_challenges as c where c.email = v_email;
  if v_challenge.email is null or v_challenge.expires_at <= now() then
    raise exception 'El código venció. Solicita uno nuevo.';
  end if;
  if v_challenge.attempts >= 5 then
    raise exception 'Demasiados intentos. Solicita un código nuevo.';
  end if;
  if v_challenge.code_hash is distinct from encode(extensions.digest(trim(p_code), 'sha256'), 'hex') then
    update public.password_reset_challenges as c set attempts = c.attempts + 1 where c.email = v_email;
    raise exception 'El código es incorrecto.';
  end if;
  select * into v_user from public.users as u
  where u.active is not false and u.email is not null and lower(trim(u.email)) = v_email
  order by u.updated_at desc nulls last, u.primary_admin desc limit 1;
  if v_user.id is null then
    raise exception 'No encontramos una cuenta con ese correo.';
  end if;
  v_password_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
  perform set_config('ferrepos.allow_secret_write', '1', true);
  update public.users as u
  set password_hash = v_password_hash, password_salt = 'bcrypt', debe_cambiar_password = false,
      extra_data = public.strip_user_recoverable(u.extra_data) || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', v_password_hash, 'recoverable_password', trim(p_new_password), 'recoverable_pin', coalesce(u.extra_data ->> 'recoverable_pin', '')),
      updated_at = now()
  where u.id = v_user.id;
  delete from public.password_reset_challenges as c where c.email = v_email;
  return jsonb_build_object('ok', true, 'email', v_email, 'username', v_user.username, 'password_hash', v_password_hash, 'password_salt', 'bcrypt', 'debe_cambiar_password', false);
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
begin
  if trim(coalesce(p_identifier, '')) = '' or trim(coalesce(p_password, '')) = '' or trim(coalesce(p_pin, '')) = '' then
    raise exception 'Escribe tu usuario o correo, la contraseña y el PIN.';
  end if;
  for profile in
    select * from public.users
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
    if public.ferrepos_login_secret_ok(trim(p_password), profile.password_hash, profile.password_salt, profile.extra_data ->> 'password_hash', profile.extra_data ->> 'password_salt') then
      if pin_hash = '' then
        raise exception 'Este usuario no tiene PIN guardado en la nube. Sincroniza desde el equipo del administrador.';
      end if;
      if not public.ferrepos_login_secret_ok(trim(p_pin), profile.pin_hash, profile.pin_salt, profile.extra_data ->> 'pin_hash', profile.extra_data ->> 'pin_salt') then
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
          'extra_data', public.strip_user_recoverable(profile.extra_data)
        );
    end if;
  end loop;
  if not exists (
    select 1 from public.users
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

revoke all on function public.admin_get_user_credentials(text, text, text) from public;
grant execute on function public.admin_get_user_credentials(text, text, text) to anon, authenticated;
revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.employee_change_own_password(text, text, text, text) from public;
grant execute on function public.employee_change_own_password(text, text, text, text) to anon, authenticated;
revoke all on function public.employee_set_own_pin(text, text, text, text) from public;
grant execute on function public.employee_set_own_pin(text, text, text, text) to anon, authenticated;
revoke all on function public.reset_password_with_code(text, text, text) from public;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;
revoke all on function public.pull_negocio_rows(text, text, text, text) from public;
grant execute on function public.pull_negocio_rows(text, text, text, text) to anon, authenticated;
revoke all on function public.login_employee_profile(text, text, text) from public;
grant execute on function public.login_employee_profile(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
