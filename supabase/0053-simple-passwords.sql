-- FerrePOS 0053: contraseñas simples y hashes protegidos.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

create table if not exists public.password_reset_challenges (
  email text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts integer not null default 0,
  created_at timestamptz not null default now()
);

alter table public.password_reset_challenges enable row level security;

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
    new.extra_data := (coalesce(new.extra_data, '{}'::jsonb) - 'password_hash' - 'password_salt' - 'pin_hash' - 'pin_salt')
      || jsonb_strip_nulls(jsonb_build_object(
        'password_hash', old.extra_data -> 'password_hash',
        'password_salt', old.extra_data -> 'password_salt',
        'pin_hash', old.extra_data -> 'pin_hash',
        'pin_salt', old.extra_data -> 'pin_salt'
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
  select * into v_remote from public.users as u where u.id = v_user_id;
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

update public.users as u
set debe_cambiar_password = false
where u.debe_cambiar_password is true;

revoke all on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) from public;
grant execute on function public.admin_set_user_login_secrets(text, text, bigint, text, text, integer, boolean, jsonb) to authenticated;
revoke all on function public.employee_change_own_password(text, text, text, text) from public;
grant execute on function public.employee_change_own_password(text, text, text, text) to anon, authenticated;
revoke all on function public.register_password_reset_challenge(text, text) from public;
grant execute on function public.register_password_reset_challenge(text, text) to anon, authenticated;
revoke all on function public.reset_password_with_code(text, text, text) from public;
grant execute on function public.reset_password_with_code(text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
