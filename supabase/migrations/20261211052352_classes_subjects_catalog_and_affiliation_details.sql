-- Shared school class/section/subject catalogue for student, exam, report-card,
-- admit-card, and date-sheet workflows.

alter table public.school_profile_settings
  add column if not exists affiliation_details text not null default '';

update public.school_profile_settings
   set affiliation_details = tagline
 where school_code = 'ashiana'
   and affiliation_details = ''
   and btrim(coalesce(tagline, '')) <> '';

alter table public.school_subjects
  add column if not exists default_grading_mode text not null default 'marks';

alter table public.exam_class_subjects
  add column if not exists class_catalog_managed boolean not null default false;

alter table public.school_subjects
  drop constraint if exists school_subjects_default_grading_mode_check;

alter table public.school_subjects
  add constraint school_subjects_default_grading_mode_check
  check (default_grading_mode in ('marks', 'grade'));

update public.school_subjects
   set default_grading_mode = 'grade'
 where school_code = 'ashiana'
   and lower(btrim(subject_name)) in ('computer', 'art & craft', 'g.k.');

create table if not exists public.school_classes (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  class_name text not null check (length(btrim(class_name)) between 1 and 80),
  sort_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_code, class_name)
);

create table if not exists public.school_class_sections (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  class_id uuid not null references public.school_classes(id) on delete restrict,
  section text not null check (length(btrim(section)) between 1 and 20),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (class_id, section)
);

create table if not exists public.school_class_subjects (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  class_id uuid not null references public.school_classes(id) on delete restrict,
  subject_id uuid not null references public.school_subjects(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (class_id, subject_id)
);

create index if not exists school_class_sections_lookup
  on public.school_class_sections(school_code, class_id, active, section);
create index if not exists school_class_subjects_lookup
  on public.school_class_subjects(school_code, class_id, active, subject_id);

alter table public.school_classes enable row level security;
alter table public.school_class_sections enable row level security;
alter table public.school_class_subjects enable row level security;

grant select, insert, update, delete on public.school_classes to authenticated;
grant select, insert, update, delete on public.school_class_sections to authenticated;
grant select, insert, update, delete on public.school_class_subjects to authenticated;

drop policy if exists school_classes_admin_all on public.school_classes;
create policy school_classes_admin_all on public.school_classes
  for all to authenticated
  using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');

drop policy if exists school_class_sections_admin_all on public.school_class_sections;
create policy school_class_sections_admin_all on public.school_class_sections
  for all to authenticated
  using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');

drop policy if exists school_class_subjects_admin_all on public.school_class_subjects;
create policy school_class_subjects_admin_all on public.school_class_subjects
  for all to authenticated
  using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');

-- Seed the new catalogue from the roster and existing exam mappings without
-- changing any current student, report-card, or admit-card data.
insert into public.school_classes (school_code, class_name, sort_order)
select 'ashiana', classes.class_name,
       row_number() over (order by classes.class_name)::integer
  from (
    select distinct btrim(r.class_name) as class_name
      from public.student_roster r
     where r.school_code = 'ashiana' and btrim(coalesce(r.class_name, '')) <> ''
    union
    select distinct btrim(c.class_name)
      from public.exam_class_subjects c
     where c.school_code = 'ashiana' and btrim(coalesce(c.class_name, '')) <> ''
  ) classes
on conflict (school_code, class_name) do nothing;

insert into public.school_class_sections (school_code, class_id, section)
select 'ashiana', c.id, sections.section
  from (
    select distinct btrim(r.class_name) as class_name, btrim(r.section) as section
      from public.student_roster r
     where r.school_code = 'ashiana'
       and btrim(coalesce(r.class_name, '')) <> ''
       and btrim(coalesce(r.section, '')) <> ''
    union
    select distinct btrim(ecs.class_name), btrim(ecs.section)
      from public.exam_class_subjects ecs
     where ecs.school_code = 'ashiana'
       and btrim(coalesce(ecs.class_name, '')) <> ''
       and btrim(coalesce(ecs.section, '')) <> ''
  ) sections
  join public.school_classes c
    on c.school_code = 'ashiana' and c.class_name = sections.class_name
on conflict (class_id, section) do nothing;

insert into public.school_class_subjects (school_code, class_id, subject_id)
select 'ashiana', c.id, ecs.subject_id
  from public.exam_class_subjects ecs
  join public.school_classes c
    on c.school_code = ecs.school_code and c.class_name = btrim(ecs.class_name)
  join public.school_subjects s
    on s.id = ecs.subject_id and s.school_code = ecs.school_code
 where ecs.school_code = 'ashiana'
   and ecs.active
on conflict (class_id, subject_id) do nothing;

create or replace function private.sync_class_catalog_for_session(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_session_id is null then return; end if;

  insert into public.exam_class_subjects (
    school_code, exam_id, academic_session_id, class_name, section, subject_id,
    max_marks, grading_mode, report_card_format, assessment_config,
    active, class_catalog_managed, updated_at
  )
  select e.school_code, e.id, e.academic_session_id, c.class_name, scs.section,
         s.id, 100, s.default_grading_mode,
         case
           when upper(btrim(c.class_name)) in ('III', 'IV') then 'class_iii_iv_result_cum_marksheet'
           when upper(btrim(c.class_name)) = 'V' then 'class_v_result_cum_marksheet'
           when upper(btrim(c.class_name)) in ('VI', 'VII', 'VIII') then 'class_vi_viii_result_cum_marksheet'
           else 'class_specific'
         end,
         case
           when s.default_grading_mode = 'grade' then
             jsonb_build_array(jsonb_build_object('key', 'grade', 'label', 'Grade', 'kind', 'grade'))
           else jsonb_build_array(jsonb_build_object(
             'key', e.exam_type, 'label', e.exam_name,
             'term', coalesce(e.exam_header, e.exam_name), 'kind', 'marks'
           ))
         end,
         true, true, now()
    from public.school_exams e
    join public.academic_sessions session on session.id = e.academic_session_id
    join public.school_classes c on c.school_code = e.school_code and c.active
    join public.school_class_sections scs
      on scs.school_code = c.school_code and scs.class_id = c.id and scs.active
    join public.school_class_subjects scsub
      on scsub.school_code = c.school_code and scsub.class_id = c.id and scsub.active
    join public.school_subjects s
      on s.id = scsub.subject_id and s.school_code = scsub.school_code and s.active
   where e.school_code = 'ashiana'
     and e.academic_session_id = p_session_id
     and e.status <> 'Completed'
     and not exists (
       select 1 from public.exam_publications ep
        where ep.exam_id = e.id and ep.class_name = c.class_name
          and ep.section = scs.section and upper(ep.status) in ('SUBMITTED', 'APPROVED')
     )
     and not exists (
       select 1 from public.exam_marks em
       join public.student_roster roster on roster.id = em.student_id
        where em.exam_id = e.id and em.school_code = e.school_code
          and roster.class_name = c.class_name and roster.section = scs.section
     )
  on conflict (exam_id, class_name, section, subject_id) do update
    set active = true,
        max_marks = case when not public.exam_class_subjects.active then excluded.max_marks else public.exam_class_subjects.max_marks end,
        grading_mode = case when not public.exam_class_subjects.active then excluded.grading_mode else public.exam_class_subjects.grading_mode end,
        report_card_format = case when not public.exam_class_subjects.active then excluded.report_card_format else public.exam_class_subjects.report_card_format end,
        assessment_config = case when not public.exam_class_subjects.active then excluded.assessment_config else public.exam_class_subjects.assessment_config end,
        class_catalog_managed = true,
        updated_at = now()
    where not public.exam_class_subjects.active and public.exam_class_subjects.class_catalog_managed;
end
$function$;

revoke all on function private.sync_class_catalog_for_session(uuid) from public, anon, authenticated;

create or replace function private.sync_class_catalog_subject_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session_id uuid;
begin
  select id into v_session_id
    from public.academic_sessions
   where school_code = new.school_code and is_active
   limit 1;

  if tg_op = 'INSERT' and new.active then
    perform private.sync_class_catalog_for_session(v_session_id);
  elsif tg_op = 'UPDATE' and new.active and not old.active then
    perform private.sync_class_catalog_for_session(v_session_id);
  elsif tg_op = 'UPDATE' and old.active and not new.active then
    update public.exam_class_subjects ecs
       set active = false, class_catalog_managed = true, updated_at = now()
      from public.school_exams e
     where ecs.exam_id = e.id
       and e.academic_session_id = v_session_id
       and e.status <> 'Completed'
       and ecs.school_code = new.school_code
       and ecs.class_name = (select class_name from public.school_classes where id = new.class_id)
       and ecs.subject_id = new.subject_id
       and not exists (
         select 1 from public.exam_publications ep
          where ep.exam_id = ecs.exam_id and ep.class_name = ecs.class_name
            and ep.section = ecs.section and upper(ep.status) in ('SUBMITTED', 'APPROVED')
       )
       and not exists (
         select 1 from public.exam_marks em
          join public.student_roster roster on roster.id = em.student_id
          where em.exam_id = ecs.exam_id and em.subject_id = ecs.subject_id
            and em.school_code = ecs.school_code
            and roster.class_name = ecs.class_name and roster.section = ecs.section
       )
       and ecs.active;
  end if;

  return new;
end
$function$;

revoke all on function private.sync_class_catalog_subject_change() from public, anon, authenticated;

drop trigger if exists school_class_subjects_sync_exam_mappings on public.school_class_subjects;
create trigger school_class_subjects_sync_exam_mappings
  after insert or update of active on public.school_class_subjects
  for each row execute function private.sync_class_catalog_subject_change();

create or replace function private.sync_class_catalog_on_section_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_session_id uuid;
begin
  select id into v_session_id
    from public.academic_sessions
   where school_code = new.school_code and is_active
   limit 1;
  if tg_op = 'INSERT' and new.active then
    perform private.sync_class_catalog_for_session(v_session_id);
  elsif tg_op = 'UPDATE' and new.active and not old.active then
    perform private.sync_class_catalog_for_session(v_session_id);
  elsif tg_op = 'UPDATE' and old.active and not new.active then
    update public.exam_class_subjects ecs
       set active = false, class_catalog_managed = true, updated_at = now()
      from public.school_exams e
     where ecs.exam_id = e.id
       and e.academic_session_id = v_session_id
       and e.status <> 'Completed'
       and ecs.school_code = new.school_code
       and ecs.class_name = (select class_name from public.school_classes where id = new.class_id)
       and ecs.section = new.section
       and not exists (
         select 1 from public.exam_publications ep
          where ep.exam_id = ecs.exam_id and ep.class_name = ecs.class_name
            and ep.section = ecs.section and upper(ep.status) in ('SUBMITTED', 'APPROVED')
       )
       and not exists (
         select 1 from public.exam_marks em
          join public.student_roster roster on roster.id = em.student_id
          where em.exam_id = ecs.exam_id and em.school_code = ecs.school_code
            and roster.class_name = ecs.class_name and roster.section = ecs.section
       )
       and ecs.active;
  end if;
  return new;
end
$function$;

revoke all on function private.sync_class_catalog_on_section_change() from public, anon, authenticated;

drop trigger if exists school_class_sections_sync_exam_mappings on public.school_class_sections;
create trigger school_class_sections_sync_exam_mappings
  after insert or update of active on public.school_class_sections
  for each row execute function private.sync_class_catalog_on_section_change();

create or replace function private.sync_class_catalog_on_exam_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if exists (
    select 1 from public.academic_sessions
     where id = new.academic_session_id and is_active
  ) then
    perform private.sync_class_catalog_for_session(new.academic_session_id);
  end if;
  return new;
end
$function$;

revoke all on function private.sync_class_catalog_on_exam_change() from public, anon, authenticated;

drop trigger if exists school_catalog_seed_exam_subjects on public.school_exams;
create trigger school_catalog_seed_exam_subjects
  after insert on public.school_exams
  for each row execute function private.sync_class_catalog_on_exam_change();

create or replace function private.sync_class_catalog_on_session_activation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.is_active and not old.is_active then
    perform private.sync_class_catalog_for_session(new.id);
  end if;
  return new;
end
$function$;

revoke all on function private.sync_class_catalog_on_session_activation() from public, anon, authenticated;

drop trigger if exists school_catalog_seed_active_session on public.academic_sessions;
create trigger school_catalog_seed_active_session
  after update of is_active on public.academic_sessions
  for each row execute function private.sync_class_catalog_on_session_activation();

create or replace function private.sync_roster_class_catalog()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_class_id uuid;
  v_class_name text := btrim(coalesce(new.class_name, ''));
  v_section text := btrim(coalesce(new.section, ''));
begin
  if new.school_code <> 'ashiana' or v_class_name = '' or v_section = '' then return new; end if;

  insert into public.school_classes as existing_class (school_code, class_name)
  values ('ashiana', v_class_name)
  on conflict (school_code, class_name) do update set active = true
    where not existing_class.active
  returning id into v_class_id;

  if v_class_id is null then
    select id into v_class_id from public.school_classes
     where school_code = 'ashiana' and class_name = v_class_name;
  end if;

  insert into public.school_class_sections as existing_section (school_code, class_id, section)
  values ('ashiana', v_class_id, v_section)
  on conflict (class_id, section) do update set active = true
    where not existing_section.active;

  return new;
end
$function$;

revoke all on function private.sync_roster_class_catalog() from public, anon, authenticated;

drop trigger if exists student_roster_sync_class_catalog on public.student_roster;
create trigger student_roster_sync_class_catalog
  after insert or update of class_name, section, school_code on public.student_roster
  for each row execute function private.sync_roster_class_catalog();

-- Use the affiliation line already entered into Tagline once, then leave the
-- legacy column in place solely for compatibility with older app versions.
comment on column public.school_profile_settings.affiliation_details is
  'School affiliation details printed on student and staff ID cards.';
