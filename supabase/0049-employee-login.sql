-- FerrePOS 0049: bcrypt único para guardar y verificar el acceso del empleado.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

create extension if not exists pgcrypto with schema extensions;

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
set statement_timeout = '20s'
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
          'pin_hash', pin_hash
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
  raise exception 'La contraseña no coincide. Si es temporal, cópiala de nuevo desde Usuarios y permisos.';
end;
$$;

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
as $$
declare
  assigned uuid;
  updated_count integer := 0;
  remote public.users%rowtype;
  next_password_hash text;
  next_pin_hash text;
begin
  if auth.uid() is null then
    raise exception 'Inicia sesión para guardar el acceso.';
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
    raise exception 'Solo un administrador puede guardar la contraseña y el PIN.';
  end if;
  if coalesce(trim(p_password), '') <> '' then
    next_password_hash := extensions.crypt(trim(p_password), extensions.gen_salt('bf'));
  end if;
  if coalesce(trim(p_pin), '') <> '' then
    next_pin_hash := extensions.crypt(trim(p_pin), extensions.gen_salt('bf'));
  end if;
  update public.users
  set password_salt = case when next_password_hash is null then password_salt else 'bcrypt' end,
      password_hash = coalesce(next_password_hash, password_hash),
      pin_salt = case when next_pin_hash is null then pin_salt else 'bcrypt' end,
      pin_hash = coalesce(next_pin_hash, pin_hash),
      pin_length = coalesce(p_pin_length, pin_length),
      debe_cambiar_password = coalesce(p_debe_cambiar_password, debe_cambiar_password),
      extra_data = (coalesce(extra_data, '{}'::jsonb) - 'temp_password' - 'access_pin')
        || coalesce(p_extra_data, '{}'::jsonb)
        || jsonb_build_object(
          'password_salt', case when next_password_hash is null then coalesce(extra_data ->> 'password_salt', password_salt) else 'bcrypt' end,
          'password_hash', coalesce(next_password_hash, password_hash),
          'pin_salt', case when next_pin_hash is null then coalesce(extra_data ->> 'pin_salt', pin_salt) else 'bcrypt' end,
          'pin_hash', coalesce(next_pin_hash, pin_hash)
        ),
      updated_at = now()
  where negocio_id = assigned
    and (
      (p_username is not null and lower(trim(username)) = lower(trim(p_username)))
      or (p_email is not null and email is not null and lower(trim(email)) = lower(trim(p_email)))
      or (p_local_id is not null and local_id = p_local_id)
    );
  get diagnostics updated_count = row_count;
  if updated_count = 0 then
    raise exception 'No encontramos ese usuario en la nube para guardar el acceso.';
  end if;
  select * into remote
  from public.users
  where negocio_id = assigned
    and (
      (p_email is not null and email is not null and lower(trim(email)) = lower(trim(p_email)))
      or (p_username is not null and lower(trim(username)) = lower(trim(p_username)))
      or (p_local_id is not null and local_id = p_local_id)
    )
  order by updated_at desc nulls last
  limit 1;
  if next_password_hash is not null and remote.password_hash is distinct from extensions.crypt(trim(p_password), remote.password_hash) then
    raise exception 'La nube no pudo verificar la contraseña recién guardada.';
  end if;
  if next_pin_hash is not null and remote.pin_hash is distinct from extensions.crypt(trim(p_pin), remote.pin_hash) then
    raise exception 'La nube no pudo verificar el PIN recién guardado.';
  end if;
  return jsonb_build_object(
    'updated', updated_count,
    'username', remote.username,
    'email', remote.email,
    'password_hash', remote.password_hash,
    'password_salt', remote.password_salt,
    'pin_hash', remote.pin_hash,
    'pin_salt', remote.pin_salt,
    'debe_cambiar_password', remote.debe_cambiar_password,
    'extra_data', remote.extra_data
  );
end;
$$;

-- Si la ficha anterior dejó la temporal o el PIN en extra_data, se reescriben con bcrypt.
update public.users
set
  password_hash = case
    when coalesce(extra_data ->> 'temp_password', '') <> '' then extensions.crypt(extra_data ->> 'temp_password', extensions.gen_salt('bf'))
    else password_hash
  end,
  password_salt = case
    when coalesce(extra_data ->> 'temp_password', '') <> '' then 'bcrypt'
    else password_salt
  end,
  pin_hash = case
    when coalesce(extra_data ->> 'access_pin', '') ~ '^\d{4}(\d{2})?$' then extensions.crypt(extra_data ->> 'access_pin', extensions.gen_salt('bf'))
    else pin_hash
  end,
  pin_salt = case
    when coalesce(extra_data ->> 'access_pin', '') ~ '^\d{4}(\d{2})?$' then 'bcrypt'
    else pin_salt
  end,
  extra_data = coalesce(extra_data, '{}'::jsonb) - 'temp_password' - 'access_pin',
  updated_at = now()
where coalesce(extra_data ->> 'temp_password', '') <> ''
   or coalesce(extra_data ->> 'access_pin', '') ~ '^\d{4}(\d{2})?$';

revoke all on function public.login_employee_profile(text, text, text) from public;
grant execute on function public.login_employee_profile(text, text, text) to anon, authenticated;
revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.ferrepos_login_secret_ok(text, text, text, text, text) from public;

notify pgrst, 'reload schema';
