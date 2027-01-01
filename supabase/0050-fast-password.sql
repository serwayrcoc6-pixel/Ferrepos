-- FerrePOS 0050: guardado rápido de contraseña del empleado.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

alter function public.login_employee_profile(text, text, text) set statement_timeout = '30s';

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
  assigned uuid;
  updated_count integer := 0;
  remote public.users%rowtype;
  target_id uuid;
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
    next_password_hash := extensions.crypt(trim(p_password), extensions.gen_salt('bf', 8));
  end if;
  if coalesce(trim(p_pin), '') <> '' then
    next_pin_hash := extensions.crypt(trim(p_pin), extensions.gen_salt('bf', 8));
  end if;
  select id into target_id
  from public.users
  where negocio_id = assigned
    and (
      (p_email is not null and email is not null and lower(trim(email)) = lower(trim(p_email)))
      or (p_username is not null and lower(trim(username)) = lower(trim(p_username)))
      or (p_local_id is not null and local_id = p_local_id)
    )
  order by updated_at desc nulls last
  limit 1;
  if target_id is null then
    raise exception 'No encontramos ese usuario en la nube para guardar el acceso.';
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
  where id = target_id;
  get diagnostics updated_count = row_count;
  if updated_count = 0 then
    raise exception 'No encontramos ese usuario en la nube para guardar el acceso.';
  end if;
  select * into remote from public.users where id = target_id;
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
  profile jsonb;
  target_id uuid;
  next_hash text;
  remote public.users%rowtype;
begin
  if length(trim(coalesce(p_new_password, ''))) < 6 then
    raise exception 'La contraseña debe tener al menos 6 caracteres.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  target_id := nullif(profile ->> 'id', '')::uuid;
  if target_id is null then
    raise exception 'No encontramos tu usuario para guardar la contraseña.';
  end if;
  next_hash := extensions.crypt(trim(p_new_password), extensions.gen_salt('bf', 8));
  update public.users
  set password_hash = next_hash,
      password_salt = 'bcrypt',
      debe_cambiar_password = false,
      extra_data = (coalesce(extra_data, '{}'::jsonb) - 'temp_password')
        || jsonb_build_object('password_salt', 'bcrypt', 'password_hash', next_hash),
      updated_at = now()
  where id = target_id;
  select * into remote from public.users where id = target_id;
  if remote.password_hash is distinct from extensions.crypt(trim(p_new_password), remote.password_hash) then
    raise exception 'La nube no pudo verificar la contraseña recién guardada.';
  end if;
  return jsonb_build_object(
    'id', remote.id,
    'username', remote.username,
    'email', remote.email,
    'password_hash', remote.password_hash,
    'password_salt', remote.password_salt,
    'debe_cambiar_password', false
  );
end;
$$;

revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.employee_change_own_password(text, text, text, text) from public;
grant execute on function public.employee_change_own_password(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
