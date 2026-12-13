-- Regression test: browser roles cannot invoke the staff PIN write wrapper.
do $$
declare
  v_function regprocedure := 'public.set_staff_pin(text,text)'::regprocedure;
begin
  if has_function_privilege('anon', v_function, 'EXECUTE') then
    raise exception 'anon must not execute public.set_staff_pin';
  end if;

  if has_function_privilege('authenticated', v_function, 'EXECUTE') then
    raise exception 'authenticated must not execute public.set_staff_pin';
  end if;

  if has_function_privilege('service_role', v_function, 'EXECUTE') is not true then
    raise exception 'service_role must execute public.set_staff_pin';
  end if;
end;
$$;
