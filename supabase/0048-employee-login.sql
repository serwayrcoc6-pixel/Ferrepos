-- FerrePOS 0048: login de empleado y guardado de hash por usuario/correo.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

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
    password_match := public.ferrepos_match_stored_secret(
      trim(p_password),
      profile.password_salt,
      profile.password_hash,
      profile.extra_data ->> 'password_salt',
      profile.extra_data ->> 'password_hash'
    );
    pin_match := public.ferrepos_match_stored_secret(
      trim(p_pin),
      profile.pin_salt,
      profile.pin_hash,
      profile.extra_data ->> 'pin_salt',
      profile.extra_data ->> 'pin_hash'
    );
    password_salt := coalesce(password_match ->> 'salt', '');
    password_hash := coalesce(password_match ->> 'hash', '');
    pin_salt := coalesce(pin_match ->> 'salt', '');
    pin_hash := coalesce(pin_match ->> 'hash', '');
    if coalesce((password_match ->> 'matched')::boolean, false)
      or (
        coalesce(profile.debe_cambiar_password, false)
        and coalesce(profile.extra_data ->> 'temp_password', '') <> ''
        and profile.extra_data ->> 'temp_password' = trim(p_password)
      )
    then
      if coalesce((password_match ->> 'matched')::boolean, false) is not true then
        password_salt := coalesce(nullif(profile.password_salt, ''), nullif(profile.extra_data ->> 'password_salt', ''), encode(gen_random_bytes(16), 'hex'));
        password_hash := 'pbkdf2$120000$' || public.ferrepos_pbkdf2_sha256(trim(p_password), password_salt, 120000);
        update public.users
        set password_salt = password_salt,
            password_hash = password_hash,
            extra_data = coalesce(extra_data, '{}'::jsonb) || jsonb_build_object(
              'password_salt', password_salt,
              'password_hash', password_hash,
              'temp_password', trim(p_password)
            ),
            updated_at = now()
        where id = profile.id;
      end if;
      if pin_hash = '' then
        raise exception 'Este usuario no tiene PIN guardado en la nube. Sincroniza desde el equipo del administrador.';
      end if;
      if coalesce((pin_match ->> 'matched')::boolean, false) is not true then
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

create or replace function public.admin_set_user_login_secrets(
  p_username text,
  p_email text,
  p_local_id bigint,
  p_password_salt text,
  p_password_hash text,
  p_pin_salt text,
  p_pin_hash text,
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
  update public.users
  set password_salt = coalesce(nullif(p_password_salt, ''), password_salt),
      password_hash = coalesce(nullif(p_password_hash, ''), password_hash),
      pin_salt = coalesce(nullif(p_pin_salt, ''), pin_salt),
      pin_hash = coalesce(nullif(p_pin_hash, ''), pin_hash),
      pin_length = coalesce(p_pin_length, pin_length),
      debe_cambiar_password = coalesce(p_debe_cambiar_password, debe_cambiar_password),
      extra_data = coalesce(extra_data, '{}'::jsonb) || coalesce(p_extra_data, '{}'::jsonb),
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

revoke all on function public.login_employee_profile(text, text, text) from public;
grant execute on function public.login_employee_profile(text, text, text) to anon, authenticated;
revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, text, text, integer, boolean, jsonb) to authenticated;

notify pgrst, 'reload schema';
