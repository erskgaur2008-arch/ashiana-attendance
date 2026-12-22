-- Safe admin management helpers for the shared class/section/subject catalogue.
-- All operations are restricted to Ashiana administrators and preserve historical records.

create or replace function public.admin_rename_school_class_section(
  p_section_id uuid,
  p_new_section text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_section public.school_class_sections%rowtype;
  v_new_section text := btrim(coalesce(p_new_section, ''));
  v_class_name text;
begin
  if not private.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  if v_new_section = '' or length(v_new_section) > 20 then
    raise exception 'Section name must contain 1 to 20 characters.';
  end if;

  select * into v_section
    from public.school_class_sections
   where id = p_section_id and school_code = 'ashiana'
   for update;
  if not found then raise exception 'Section not found.'; end if;

  if exists (
    select 1 from public.school_class_sections
     where class_id = v_section.class_id
       and lower(section) = lower(v_new_section)
       and id <> v_section.id
  ) then
    raise exception 'That section already exists in this class.';
  end if;

  select class_name into v_class_name
    from public.school_classes where id = v_section.class_id and school_code = 'ashiana';

  update public.school_class_sections
     set section = v_new_section
   where id = v_section.id;

  update public.student_roster
     set section = v_new_section
   where school_code = 'ashiana'
     and class_name = v_class_name
     and section = v_section.section;

  update public.exam_class_subjects
     set section = v_new_section,
         updated_at = now()
   where school_code = 'ashiana'
     and class_name = v_class_name
     and section = v_section.section;

  update public.exam_publications
     set section = v_new_section
   where exam_id in (
     select id from public.school_exams where school_code = 'ashiana'
   )
     and class_name = v_class_name
     and section = v_section.section;
end
$function$;

create or replace function public.admin_delete_school_class_section(p_section_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_section public.school_class_sections%rowtype;
  v_class_name text;
begin
  if not private.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  select * into v_section
    from public.school_class_sections
   where id = p_section_id and school_code = 'ashiana'
   for update;
  if not found then raise exception 'Section not found.'; end if;

  select class_name into v_class_name
    from public.school_classes where id = v_section.class_id and school_code = 'ashiana';

  if exists (
    select 1 from public.student_roster
     where school_code = 'ashiana'
       and class_name = v_class_name
       and section = v_section.section
  ) then
    raise exception 'This section has students assigned. Archive it instead to preserve student records.';
  end if;

  if exists (
    select 1 from public.exam_class_subjects
     where school_code = 'ashiana'
       and class_name = v_class_name
       and section = v_section.section
  ) or exists (
    select 1 from public.exam_publications ep
    join public.school_exams e on e.id = ep.exam_id
     where e.school_code = 'ashiana'
       and ep.class_name = v_class_name
       and ep.section = v_section.section
  ) then
    raise exception 'This section is referenced by exam or publication records. Archive it instead.';
  end if;

  delete from public.school_class_sections where id = v_section.id;
end
$function$;

create or replace function public.admin_delete_school_subject(p_subject_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if not private.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  if not exists (
    select 1 from public.school_subjects
     where id = p_subject_id and school_code = 'ashiana'
  ) then
    raise exception 'Subject not found.';
  end if;

  if exists (
    select 1 from public.exam_class_subjects
     where school_code = 'ashiana' and subject_id = p_subject_id
  ) then
    raise exception 'This subject is used by examination records. Archive it instead to preserve historical marks and report cards.';
  end if;

  delete from public.school_class_subjects
   where school_code = 'ashiana' and subject_id = p_subject_id;
  delete from public.school_subjects
   where school_code = 'ashiana' and id = p_subject_id;
end
$function$;

create or replace function public.admin_assign_subject_to_classes(
  p_subject_id uuid,
  p_class_ids uuid[]
)
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  if not private.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  if p_class_ids is null or cardinality(p_class_ids) = 0 then
    raise exception 'Select at least one class.';
  end if;
  if not exists (
    select 1 from public.school_subjects
     where id = p_subject_id and school_code = 'ashiana' and active
  ) then
    raise exception 'Active subject not found.';
  end if;
  if exists (
    select 1
      from unnest(p_class_ids) as selected(id)
      left join public.school_classes c
        on c.id = selected.id and c.school_code = 'ashiana' and c.active
     where c.id is null
  ) then
    raise exception 'One or more selected classes are unavailable.';
  end if;

  insert into public.school_class_subjects (school_code, class_id, subject_id, active)
  select 'ashiana', selected.id, p_subject_id, true
    from (select distinct unnest(p_class_ids) as id) selected
  on conflict (class_id, subject_id) do update
    set active = true, updated_at = now();

  get diagnostics v_count = row_count;
  return v_count;
end
$function$;

revoke all on function public.admin_rename_school_class_section(uuid, text) from public, anon;
revoke all on function public.admin_delete_school_class_section(uuid) from public, anon;
revoke all on function public.admin_delete_school_subject(uuid) from public, anon;
revoke all on function public.admin_assign_subject_to_classes(uuid, uuid[]) from public, anon;

grant execute on function public.admin_rename_school_class_section(uuid, text) to authenticated;
grant execute on function public.admin_delete_school_class_section(uuid) to authenticated;
grant execute on function public.admin_delete_school_subject(uuid) to authenticated;
grant execute on function public.admin_assign_subject_to_classes(uuid, uuid[]) to authenticated;
