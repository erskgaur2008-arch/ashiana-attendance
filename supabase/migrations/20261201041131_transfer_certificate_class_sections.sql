-- Return only the distinct class/section options needed by the Admin TC picker.
-- Student rows remain protected by the existing student_roster RLS policies.
create or replace function public.admin_transfer_certificate_class_sections(
  p_school_code text default 'ashiana'
)
returns table(class_name text, section text)
language sql
stable
security invoker
set search_path = ''
as $function$
  select distinct
    nullif(btrim(s.class_name), ''),
    nullif(btrim(s.section), '')
  from public.student_roster as s
  where p_school_code = 'ashiana'
    and s.school_code = p_school_code
    and nullif(btrim(s.class_name), '') is not null
    and nullif(btrim(s.section), '') is not null
  order by 1, 2;
$function$;

revoke all on function public.admin_transfer_certificate_class_sections(text)
  from public, anon;
grant execute on function public.admin_transfer_certificate_class_sections(text)
  to authenticated;

notify pgrst, 'reload schema';
