-- FerrePOS 0056: el empleado sincroniza por RPC, sin upsert directo ni 42501.
-- Idempotente. Ejecutar en el SQL Editor de Supabase.

create or replace function public.delete_negocio_row(p_table text, p_local_id bigint, p_identifier text, p_password text, p_pin text)
returns void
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
    'combos', 'warranties', 'campaigns'
  ];
begin
  if not (p_table = any(allowed)) then
    raise exception 'Tabla no permitida.';
  end if;
  profile := public.login_employee_profile(p_identifier, p_password, p_pin);
  assigned := nullif(profile ->> 'negocio_id', '')::uuid;
  if assigned is null then
    raise exception 'El empleado no tiene un negocio asignado.';
  end if;
  execute format('delete from public.%I where negocio_id = $1 and local_id = $2', p_table)
    using assigned, p_local_id;
end;
$$;

revoke all on function public.delete_negocio_row(text, bigint, text, text, text) from public;
grant execute on function public.delete_negocio_row(text, bigint, text, text, text) to anon, authenticated;
grant execute on function public.push_negocio_row(text, jsonb, text, text, text) to anon, authenticated;
grant execute on function public.pull_negocio_rows(text, text, text, text) to anon, authenticated;

notify pgrst, 'reload schema';
