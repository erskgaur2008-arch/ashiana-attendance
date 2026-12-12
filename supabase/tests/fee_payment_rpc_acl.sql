-- ACL regression test for the fee payment submission gateway.
-- Run after fee migrations in an isolated Supabase-compatible PostgreSQL database.
begin;

do $$
declare
  v_function regprocedure :=
    to_regprocedure('public.fee_submit_payment_by_session(text,uuid,uuid,bigint,text,text,text)');
begin
  if v_function is null then
    raise exception 'Fee payment submission RPC is missing';
  end if;

  if has_function_privilege('anon', v_function, 'EXECUTE') then
    raise exception 'Anonymous clients must not execute the fee payment submission RPC directly';
  end if;

  if has_function_privilege('authenticated', v_function, 'EXECUTE') then
    raise exception 'Authenticated clients must not execute the fee payment submission RPC directly';
  end if;

  if not has_function_privilege('service_role', v_function, 'EXECUTE') then
    raise exception 'Service role must retain RPC access for the validated fee-management gateway';
  end if;
end
$$;

rollback;
