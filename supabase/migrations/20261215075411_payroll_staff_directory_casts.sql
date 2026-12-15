-- Match the declared text result columns to the existing varchar staff columns.
create or replace function private.payroll_staff_directory()
returns table(staff_id text,emp_id text,full_name text,department text,status text)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_view') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  return query
    select s.id::text,s.emp_id::text,s.name::text,s.department::text,s.status::text
    from public.staff s order by s.name;
end;
$function$;

notify pgrst,'reload schema';
