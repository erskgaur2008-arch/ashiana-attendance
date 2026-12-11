-- Academic session rollover for Ashiana Attendance.
-- Keep student identity stable and retain class/section/roll values by session.

begin;

alter table public.academic_sessions
  drop constraint if exists academic_sessions_label_check;
alter table public.academic_sessions
  add constraint academic_sessions_label_check
  check (label ~ '^[0-9]{4}-([0-9]{2}|[0-9]{4})$');

-- The existing 2026-27 session row was scoped to Sep 14–29, while its matching
-- fee year covers the full academic year. Use the fee-year dates where labels
-- identify the same year so attendance backfill and next-year defaults align.
update public.academic_sessions s
   set starts_on = y.starts_on,
       ends_on = y.ends_on
  from public.fee_academic_years y
 where s.school_code = y.school_code
   and left(s.label, 4) || '-' || case when length(split_part(s.label, '-', 2)) = 2
         then left(s.label, 2) || split_part(s.label, '-', 2)
         else split_part(s.label, '-', 2) end =
       left(y.label, 4) || '-' || case when length(split_part(y.label, '-', 2)) = 2
         then left(y.label, 2) || split_part(y.label, '-', 2)
         else split_part(y.label, '-', 2) end
   and (s.starts_on <> y.starts_on or s.ends_on <> y.ends_on);

create table if not exists public.student_academic_enrollments (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  academic_session_id uuid not null references public.academic_sessions(id) on delete restrict,
  student_id uuid not null references public.student_roster(id) on delete restrict,
  student_name text not null,
  enroll_no text not null,
  class_name text,
  section text,
  roll_no text,
  enrollment_status text not null check (enrollment_status in ('ENROLLED', 'PASSOUT', 'LEFT')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (academic_session_id, student_id),
  check (
    (enrollment_status = 'ENROLLED' and length(btrim(coalesce(class_name, ''))) > 0
      and length(btrim(coalesce(section, ''))) > 0)
    or enrollment_status in ('PASSOUT', 'LEFT')
  )
);
create index if not exists student_academic_enrollments_session_class_idx
  on public.student_academic_enrollments (academic_session_id, class_name, section, enrollment_status);
create index if not exists student_academic_enrollments_student_idx
  on public.student_academic_enrollments (student_id, academic_session_id desc);
alter table public.student_academic_enrollments enable row level security;
revoke all on public.student_academic_enrollments from public, anon, authenticated;
grant select on public.student_academic_enrollments to authenticated;
drop policy if exists student_academic_enrollments_admin_select on public.student_academic_enrollments;
create policy student_academic_enrollments_admin_select
  on public.student_academic_enrollments for select to authenticated
  using (school_code = 'ashiana' and private.is_admin());

create table if not exists public.academic_session_rollover_audit (
  id bigint generated always as identity primary key,
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  source_session_id uuid not null references public.academic_sessions(id) on delete restrict,
  target_session_id uuid not null references public.academic_sessions(id) on delete restrict,
  actor_id uuid not null references auth.users(id) on delete restrict,
  enrolled_count integer not null default 0 check (enrolled_count >= 0),
  passout_count integer not null default 0 check (passout_count >= 0),
  left_count integer not null default 0 check (left_count >= 0),
  copied_exam_config_count integer not null default 0 check (copied_exam_config_count >= 0),
  copied_fee_structure_count integer not null default 0 check (copied_fee_structure_count >= 0),
  created_at timestamptz not null default now(),
  unique (source_session_id, target_session_id)
);
alter table public.academic_session_rollover_audit enable row level security;
revoke all on public.academic_session_rollover_audit from public, anon, authenticated;
grant select on public.academic_session_rollover_audit to authenticated;
drop policy if exists academic_session_rollover_audit_admin_select on public.academic_session_rollover_audit;
create policy academic_session_rollover_audit_admin_select
  on public.academic_session_rollover_audit for select to authenticated
  using (school_code = 'ashiana' and private.is_admin());

alter table public.student_attendance
  add column if not exists academic_session_id uuid
  references public.academic_sessions(id) on delete set null;
create index if not exists student_attendance_session_date_idx
  on public.student_attendance (academic_session_id, attendance_date);

-- Backfill only attendance rows whose dates match exactly one configured year.
update public.student_attendance a
   set academic_session_id = s.id
  from public.academic_sessions s
 where a.academic_session_id is null
   and a.attendance_date between s.starts_on and s.ends_on
   and not exists (
     select 1 from public.academic_sessions other_session
      where other_session.school_code = s.school_code
        and other_session.id <> s.id
        and a.attendance_date between other_session.starts_on and other_session.ends_on
   );

create or replace function private.tag_student_attendance_academic_session()
returns trigger language plpgsql security definer set search_path = ''
as $function$
begin
  if new.academic_session_id is null then
    select s.id into new.academic_session_id
      from public.academic_sessions s
     where s.school_code = new.school_code
       and new.attendance_date between s.starts_on and s.ends_on
     order by s.is_active desc, s.starts_on desc
     limit 1;
  end if;
  return new;
end;
$function$;
revoke all on function private.tag_student_attendance_academic_session() from public, anon, authenticated;
drop trigger if exists student_attendance_tag_academic_session on public.student_attendance;
create trigger student_attendance_tag_academic_session
  before insert or update of attendance_date, academic_session_id on public.student_attendance
  for each row execute function private.tag_student_attendance_academic_session();

create or replace function private.sync_student_active_academic_enrollment()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare v_session_id uuid;
begin
  select s.id into v_session_id
    from public.academic_sessions s
   where s.school_code = new.school_code and s.is_active
   limit 1;
  if v_session_id is null then return new; end if;

  if new.status = 'ACTIVE' then
    insert into public.student_academic_enrollments (
      school_code, academic_session_id, student_id, student_name, enroll_no,
      class_name, section, roll_no, enrollment_status
    ) values (
      new.school_code, v_session_id, new.id, new.student_name, new.enroll_no,
      new.class_name, new.section, new.roll_no, 'ENROLLED'
    )
    on conflict (academic_session_id, student_id) do update
      set student_name = excluded.student_name,
          enroll_no = excluded.enroll_no,
          class_name = excluded.class_name,
          section = excluded.section,
          roll_no = excluded.roll_no,
          enrollment_status = 'ENROLLED',
          updated_at = now();
  else
    update public.student_academic_enrollments
       set student_name = new.student_name,
           enroll_no = new.enroll_no,
           enrollment_status = case when enrollment_status = 'LEFT' then 'LEFT' else 'PASSOUT' end,
           updated_at = now()
     where academic_session_id = v_session_id and student_id = new.id;
  end if;
  return new;
end;
$function$;
revoke all on function private.sync_student_active_academic_enrollment() from public, anon, authenticated;
drop trigger if exists student_roster_sync_active_academic_enrollment on public.student_roster;
create trigger student_roster_sync_active_academic_enrollment
  after insert or update of student_name, enroll_no, class_name, section, roll_no, status
  on public.student_roster for each row
  execute function private.sync_student_active_academic_enrollment();

-- Seed an already-configured active session without replacing its existing snapshots.
insert into public.student_academic_enrollments (
  school_code, academic_session_id, student_id, student_name, enroll_no,
  class_name, section, roll_no, enrollment_status
)
select s.school_code, a.id, s.id, s.student_name, s.enroll_no,
       s.class_name, s.section, s.roll_no,
       case when s.status = 'ACTIVE' then 'ENROLLED' else 'PASSOUT' end
  from public.academic_sessions a
  join public.student_roster s on s.school_code = a.school_code
 where a.is_active
on conflict (academic_session_id, student_id) do nothing;

create or replace function public.admin_create_academic_session(
  p_label text, p_starts_on date, p_ends_on date, p_make_active boolean default true
) returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_session_id uuid;
  v_fee_year_id uuid;
  v_normalized_label text;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Administrator permission required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(726041, 1);
  if coalesce(trim(p_label), '') !~ '^[0-9]{4}-([0-9]{2}|[0-9]{4})$'
     or p_starts_on is null or p_ends_on is null or p_starts_on > p_ends_on then
    raise exception 'Enter a valid academic session label and date range';
  end if;
  if exists (select 1 from public.academic_sessions s
              where s.school_code = 'ashiana'
                and left(s.label, 4) || '-' || case when length(split_part(s.label, '-', 2)) = 2
                  then left(s.label, 2) || split_part(s.label, '-', 2)
                  else split_part(s.label, '-', 2) end =
                    left(trim(p_label), 4) || '-' || case when length(split_part(trim(p_label), '-', 2)) = 2
                      then left(trim(p_label), 2) || split_part(trim(p_label), '-', 2)
                      else split_part(trim(p_label), '-', 2) end) then
    raise exception 'That academic session already exists. Refresh and select it.';
  end if;
  v_normalized_label := left(trim(p_label), 4) || '-' ||
    case when length(split_part(trim(p_label), '-', 2)) = 2
      then left(trim(p_label), 2) || split_part(trim(p_label), '-', 2)
      else split_part(trim(p_label), '-', 2) end;
  if p_make_active then
    update public.academic_sessions set is_active = false
     where school_code = 'ashiana' and is_active;
    update public.fee_academic_years set is_active = false
     where school_code = 'ashiana' and is_active;
  end if;

  insert into public.academic_sessions (school_code, label, starts_on, ends_on, is_active, created_by)
  values ('ashiana', trim(p_label), p_starts_on, p_ends_on, p_make_active, v_actor::text)
  returning id into v_session_id;

  select y.id into v_fee_year_id from public.fee_academic_years y
   where y.school_code = 'ashiana'
     and left(y.label, 4) || '-' || case when length(split_part(y.label, '-', 2)) = 2
       then left(y.label, 2) || split_part(y.label, '-', 2)
       else split_part(y.label, '-', 2) end = v_normalized_label
   order by y.starts_on desc limit 1 for update;
  if v_fee_year_id is null then
    insert into public.fee_academic_years (school_code, label, starts_on, ends_on, is_active, created_by)
    values ('ashiana', trim(p_label), p_starts_on, p_ends_on, p_make_active, v_actor)
    returning id into v_fee_year_id;
  elsif exists (
    select 1 from public.student_fee_accounts a
     where a.academic_year_id = v_fee_year_id
  ) and exists (
    select 1 from public.fee_academic_years y
     where y.id = v_fee_year_id
       and (y.starts_on <> p_starts_on or y.ends_on <> p_ends_on)
  ) then
    raise exception 'This fee year already has student accounts and different dates. Update the session dates to match it, or resolve the fee year first.';
  else
    update public.fee_academic_years
       set starts_on = p_starts_on, ends_on = p_ends_on, is_active = p_make_active
     where id = v_fee_year_id;
  end if;

  if p_make_active then
    insert into public.student_academic_enrollments (
      school_code, academic_session_id, student_id, student_name, enroll_no,
      class_name, section, roll_no, enrollment_status
    )
    select s.school_code, v_session_id, s.id, s.student_name, s.enroll_no,
           s.class_name, s.section, s.roll_no, 'ENROLLED'
      from public.student_roster s
     where s.school_code = 'ashiana' and s.status = 'ACTIVE'
    on conflict (academic_session_id, student_id) do nothing;
  end if;
  return v_session_id;
end;
$function$;

create or replace function public.admin_set_active_academic_session(p_session_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_session public.academic_sessions%rowtype;
  v_fee_year_id uuid;
  v_normalized_label text;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Administrator permission required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(726041, 1);
  select * into v_session from public.academic_sessions s
   where s.id = p_session_id and s.school_code = 'ashiana' for update;
  if not found then raise exception 'Academic session not found'; end if;

  update public.academic_sessions set is_active = false
   where school_code = 'ashiana' and is_active;
  update public.academic_sessions set is_active = true where id = v_session.id;
  update public.fee_academic_years set is_active = false
   where school_code = 'ashiana' and is_active;

  v_normalized_label := left(v_session.label, 4) || '-' ||
    case when length(split_part(v_session.label, '-', 2)) = 2
      then left(v_session.label, 2) || split_part(v_session.label, '-', 2)
      else split_part(v_session.label, '-', 2) end;
  select y.id into v_fee_year_id from public.fee_academic_years y
   where y.school_code = 'ashiana'
     and left(y.label, 4) || '-' || case when length(split_part(y.label, '-', 2)) = 2
       then left(y.label, 2) || split_part(y.label, '-', 2)
       else split_part(y.label, '-', 2) end = v_normalized_label
   order by y.starts_on desc limit 1 for update;
  if v_fee_year_id is null then
    insert into public.fee_academic_years (school_code, label, starts_on, ends_on, is_active, created_by)
    values ('ashiana', v_session.label, v_session.starts_on, v_session.ends_on, true, v_actor)
    returning id into v_fee_year_id;
  else
    update public.fee_academic_years set is_active = true where id = v_fee_year_id;
  end if;

  insert into public.student_academic_enrollments (
    school_code, academic_session_id, student_id, student_name, enroll_no,
    class_name, section, roll_no, enrollment_status
  )
  select s.school_code, v_session.id, s.id, s.student_name, s.enroll_no,
         s.class_name, s.section, s.roll_no,
         case when s.status = 'ACTIVE' then 'ENROLLED' else 'PASSOUT' end
    from public.student_roster s where s.school_code = 'ashiana'
  on conflict (academic_session_id, student_id) do nothing;
  return v_session.id;
end;
$function$;

create or replace function public.admin_rollover_academic_session(
  p_source_session_id uuid,
  p_target_label text,
  p_target_starts_on date,
  p_target_ends_on date,
  p_student_moves jsonb,
  p_copy_exam_setup boolean default true,
  p_copy_fee_structures boolean default true
) returns jsonb
language plpgsql security definer set search_path = ''
as $function$
declare
  v_actor uuid := auth.uid();
  v_source public.academic_sessions%rowtype;
  v_target_id uuid;
  v_source_fee_year_id uuid;
  v_target_fee_year_id uuid;
  v_source_label_normalized text;
  v_target_label_normalized text;
  v_active_count integer;
  v_move_count integer;
  v_enrolled_count integer;
  v_passout_count integer;
  v_left_count integer;
  v_exam_setup_count integer := 0;
  v_fee_structure_count integer := 0;
begin
  if v_actor is null or not private.is_admin() then
    raise exception 'Administrator permission required';
  end if;
  perform pg_catalog.pg_advisory_xact_lock(726041, 1);
  if p_source_session_id is null then raise exception 'Choose the current academic session'; end if;
  if coalesce(trim(p_target_label), '') !~ '^[0-9]{4}-([0-9]{2}|[0-9]{4})$'
     or p_target_starts_on is null or p_target_ends_on is null
     or p_target_starts_on > p_target_ends_on then
    raise exception 'Enter a valid new session label and date range';
  end if;
  if coalesce(jsonb_typeof(p_student_moves), '') <> 'array' then
    raise exception 'Student promotion data is missing';
  end if;

  select * into v_source from public.academic_sessions s
   where s.id = p_source_session_id and s.school_code = 'ashiana' for update;
  if not found or not v_source.is_active then
    raise exception 'The selected source session is no longer active. Refresh and try again.';
  end if;
  if p_target_starts_on <= v_source.ends_on then
    raise exception 'The new session must start after the current session ends';
  end if;
  -- Keep the roster stable between validation, snapshotting, and promotion.
  lock table public.student_roster in share row exclusive mode;
  if exists (select 1 from public.academic_sessions s
              where s.school_code = 'ashiana'
                and left(s.label, 4) || '-' || case when length(split_part(s.label, '-', 2)) = 2
                  then left(s.label, 2) || split_part(s.label, '-', 2)
                  else split_part(s.label, '-', 2) end =
                    left(trim(p_target_label), 4) || '-' || case when length(split_part(trim(p_target_label), '-', 2)) = 2
                      then left(trim(p_target_label), 2) || split_part(trim(p_target_label), '-', 2)
                      else split_part(trim(p_target_label), '-', 2) end) then
    raise exception 'That target academic session already exists';
  end if;

  drop table if exists pg_temp._academic_session_rollover_moves;
  create temporary table _academic_session_rollover_moves (
    student_id uuid primary key,
    expected_class_name text,
    expected_section text,
    expected_roll_no text,
    class_name text,
    section text,
    enrollment_status text not null
  ) on commit drop;
  insert into pg_temp._academic_session_rollover_moves (
    student_id, expected_class_name, expected_section, expected_roll_no,
    class_name, section, enrollment_status
  )
  select m.student_id, m.expected_class_name, m.expected_section, m.expected_roll_no,
         nullif(btrim(m.class_name), ''), nullif(btrim(m.section), ''), upper(btrim(m.enrollment_status))
    from jsonb_to_recordset(p_student_moves) as m(
       student_id uuid, expected_class_name text, expected_section text,
       expected_roll_no text, class_name text, section text, enrollment_status text
    );

  select count(*)::integer into v_active_count from public.student_roster s
   where s.school_code = 'ashiana' and s.status = 'ACTIVE';
  select count(*)::integer into v_move_count from pg_temp._academic_session_rollover_moves;
  if v_move_count <> v_active_count
     or exists (
       select 1 from public.student_roster s
        where s.school_code = 'ashiana' and s.status = 'ACTIVE'
          and not exists (select 1 from pg_temp._academic_session_rollover_moves m where m.student_id = s.id)
     )
     or exists (
       select 1 from pg_temp._academic_session_rollover_moves m
        where not exists (select 1 from public.student_roster s
                           where s.id = m.student_id and s.school_code = 'ashiana' and s.status = 'ACTIVE')
      )
      or exists (
        select 1 from pg_temp._academic_session_rollover_moves m
        join public.student_roster s on s.id = m.student_id and s.school_code = 'ashiana'
         where s.class_name is distinct from m.expected_class_name
            or s.section is distinct from m.expected_section
            or s.roll_no is distinct from m.expected_roll_no
     ) then
    raise exception 'The student roster changed after preview. Refresh and review all students again.';
  end if;
  if exists (
    select 1 from pg_temp._academic_session_rollover_moves m
     where m.enrollment_status is null
        or m.enrollment_status not in ('ENROLLED', 'PASSOUT', 'LEFT')
        or (m.enrollment_status = 'ENROLLED' and (
          m.class_name is null or length(m.class_name) > 40
          or m.section is null or length(m.section) > 20
        ))
  ) then
    raise exception 'Each continuing student needs a valid class and section';
  end if;

  -- Snapshot current roster values before changing any live class assignments.
  insert into public.student_academic_enrollments (
    school_code, academic_session_id, student_id, student_name, enroll_no,
    class_name, section, roll_no, enrollment_status
  )
  select s.school_code, v_source.id, s.id, s.student_name, s.enroll_no,
         s.class_name, s.section, s.roll_no,
         case when s.status = 'ACTIVE' then 'ENROLLED' else 'PASSOUT' end
    from public.student_roster s where s.school_code = 'ashiana'
  on conflict (academic_session_id, student_id) do update
    set student_name = excluded.student_name, enroll_no = excluded.enroll_no,
        class_name = excluded.class_name, section = excluded.section,
        roll_no = excluded.roll_no, enrollment_status = excluded.enrollment_status,
        updated_at = now();

  insert into public.academic_sessions (school_code, label, starts_on, ends_on, is_active, created_by)
  values ('ashiana', trim(p_target_label), p_target_starts_on, p_target_ends_on, false, v_actor::text)
  returning id into v_target_id;

  drop table if exists pg_temp._academic_session_rollover_sections;
  create temporary table _academic_session_rollover_sections (
    old_class_name text, old_section text, new_class_name text, new_section text,
    primary key (old_class_name, old_section, new_class_name, new_section)
  ) on commit drop;
  insert into pg_temp._academic_session_rollover_sections (
    old_class_name, old_section, new_class_name, new_section
  )
  select distinct old_enrollment.class_name, old_enrollment.section, m.class_name, m.section
    from public.student_academic_enrollments old_enrollment
    join pg_temp._academic_session_rollover_moves m on m.student_id = old_enrollment.student_id
   where old_enrollment.academic_session_id = v_source.id
     and old_enrollment.enrollment_status = 'ENROLLED'
     and m.enrollment_status = 'ENROLLED';

  if p_copy_exam_setup then
    insert into public.school_exams (
      school_code, academic_session_id, exam_name, exam_type,
      starts_on, ends_on, status, created_by
    )
    select e.school_code, v_target_id, e.exam_name, e.exam_type,
           null, null, 'Draft', v_actor::text
      from public.school_exams e
     where e.school_code = 'ashiana' and e.academic_session_id = v_source.id
    on conflict (school_code, academic_session_id, exam_name) do nothing;

    insert into public.exam_class_subjects (
      school_code, exam_id, academic_session_id, class_name, section,
      subject_id, teacher_email, class_teacher_email, max_marks, grading_mode,
      report_card_format, assessment_config, active
    )
    select ecs.school_code, target_exam.id, v_target_id,
           section_move.new_class_name, section_move.new_section,
           ecs.subject_id, ecs.teacher_email, ecs.class_teacher_email,
           ecs.max_marks, ecs.grading_mode, ecs.report_card_format,
           ecs.assessment_config, ecs.active
      from public.exam_class_subjects ecs
      join public.school_exams source_exam
        on source_exam.id = ecs.exam_id and source_exam.academic_session_id = v_source.id
      join public.school_exams target_exam
        on target_exam.academic_session_id = v_target_id
       and target_exam.school_code = source_exam.school_code
       and target_exam.exam_name = source_exam.exam_name
      join pg_temp._academic_session_rollover_sections section_move
        on section_move.old_class_name = ecs.class_name
       and section_move.old_section = ecs.section
     where ecs.school_code = 'ashiana'
    on conflict (exam_id, class_name, section, subject_id) do nothing;
    get diagnostics v_exam_setup_count = row_count;

    insert into public.report_card_optional_language_assignments (
      school_code, academic_session_id, class_name, section, language,
      created_by, updated_by
    )
    select old_language.school_code, v_target_id,
           section_move.new_class_name, section_move.new_section,
           min(old_language.language), v_actor::text, v_actor::text
      from public.report_card_optional_language_assignments old_language
      join pg_temp._academic_session_rollover_sections section_move
        on section_move.old_class_name = old_language.class_name
       and section_move.old_section = old_language.section
     where old_language.school_code = 'ashiana'
       and old_language.academic_session_id = v_source.id
       and upper(btrim(section_move.new_class_name)) in ('IV', 'V', 'VI', 'VII', 'VIII')
     group by old_language.school_code, section_move.new_class_name, section_move.new_section
    having count(distinct old_language.language) = 1
    on conflict (school_code, academic_session_id, class_name, section) do nothing;
  end if;

  v_source_label_normalized := left(v_source.label, 4) || '-' ||
    case when length(split_part(v_source.label, '-', 2)) = 2
      then left(v_source.label, 2) || split_part(v_source.label, '-', 2)
      else split_part(v_source.label, '-', 2) end;
  v_target_label_normalized := left(trim(p_target_label), 4) || '-' ||
    case when length(split_part(trim(p_target_label), '-', 2)) = 2
      then left(trim(p_target_label), 2) || split_part(trim(p_target_label), '-', 2)
      else split_part(trim(p_target_label), '-', 2) end;

  select y.id into v_source_fee_year_id from public.fee_academic_years y
   where y.school_code = 'ashiana'
     and left(y.label, 4) || '-' || case when length(split_part(y.label, '-', 2)) = 2
       then left(y.label, 2) || split_part(y.label, '-', 2)
       else split_part(y.label, '-', 2) end = v_source_label_normalized
   order by y.is_active desc, y.starts_on desc limit 1 for update;

  select y.id into v_target_fee_year_id from public.fee_academic_years y
   where y.school_code = 'ashiana'
     and left(y.label, 4) || '-' || case when length(split_part(y.label, '-', 2)) = 2
       then left(y.label, 2) || split_part(y.label, '-', 2)
       else split_part(y.label, '-', 2) end = v_target_label_normalized
   order by y.starts_on desc limit 1 for update;
  if v_target_fee_year_id is not null and exists (
    select 1 from public.student_fee_accounts a where a.academic_year_id = v_target_fee_year_id
  ) then
    raise exception 'The target fee year already has student accounts; rollover stopped to protect its financial records';
  end if;
  if v_target_fee_year_id is null then
    insert into public.fee_academic_years (school_code, label, starts_on, ends_on, is_active, created_by)
    values ('ashiana', trim(p_target_label), p_target_starts_on, p_target_ends_on, false, v_actor)
    returning id into v_target_fee_year_id;
  else
    update public.fee_academic_years set starts_on = p_target_starts_on,
           ends_on = p_target_ends_on, is_active = false
     where id = v_target_fee_year_id;
  end if;

  if p_copy_fee_structures and v_source_fee_year_id is not null then
    insert into public.fee_structures (
      school_code, academic_year_id, class_name, fee_name, amount_paise,
      is_mandatory, due_date, created_by
    )
    select 'ashiana', v_target_fee_year_id, section_move.new_class_name, fs.fee_name,
           fs.amount_paise, fs.is_mandatory, null, v_actor
      from public.fee_structures fs
      join (select distinct old_class_name, new_class_name
              from pg_temp._academic_session_rollover_sections) section_move
        on section_move.old_class_name = fs.class_name
     where fs.academic_year_id = v_source_fee_year_id and fs.school_code = 'ashiana'
    on conflict (academic_year_id, class_name, fee_name) do nothing;
    get diagnostics v_fee_structure_count = row_count;
  end if;

  -- Switch the active session before roster updates so the roster trigger writes
  -- only to the new session. All of this is one database transaction.
  update public.academic_sessions set is_active = false
   where school_code = 'ashiana' and is_active;
  update public.academic_sessions set is_active = true where id = v_target_id;
  update public.fee_academic_years set is_active = false
   where school_code = 'ashiana' and is_active;
  update public.fee_academic_years set is_active = true where id = v_target_fee_year_id;

  -- Add the target enrollment snapshot with fresh roll numbers for each new class/section.
  with numbered_moves as (
    select m.student_id, m.class_name, m.section, m.enrollment_status,
           row_number() over (
             partition by m.class_name, m.section
             order by old.class_name, old.section,
                case when old.roll_no ~ '^[0-9]+$' then old.roll_no::numeric else 999999::numeric end,
               old.student_name, old.enroll_no
           )::integer as new_roll_no
      from pg_temp._academic_session_rollover_moves m
      join public.student_academic_enrollments old
        on old.academic_session_id = v_source.id and old.student_id = m.student_id
     where m.enrollment_status = 'ENROLLED'
  )
  insert into public.student_academic_enrollments (
    school_code, academic_session_id, student_id, student_name, enroll_no,
    class_name, section, roll_no, enrollment_status
  )
  select s.school_code, v_target_id, s.id, s.student_name, s.enroll_no,
         coalesce(nm.class_name, s.class_name), coalesce(nm.section, s.section),
         case when m.enrollment_status = 'ENROLLED' then nm.new_roll_no::text else s.roll_no end,
         m.enrollment_status
    from pg_temp._academic_session_rollover_moves m
    join public.student_roster s on s.id = m.student_id
    left join numbered_moves nm on nm.student_id = m.student_id
  on conflict (academic_session_id, student_id) do nothing;

  -- Free the old roll-number namespace before promotion to avoid transient
  -- collisions when whole classes move into one another's previous classes.
  update public.student_roster s set roll_no = null
   where s.school_code = 'ashiana' and s.status <> 'ACTIVE'
     and exists (
       select 1 from pg_temp._academic_session_rollover_moves m
        where m.enrollment_status = 'ENROLLED'
          and m.class_name = s.class_name and m.section = s.section
     );
  update public.student_roster s set roll_no = null
   where s.school_code = 'ashiana' and s.status = 'ACTIVE';

  with numbered_moves as (
    select m.student_id, m.class_name, m.section, m.enrollment_status,
           row_number() over (
             partition by m.class_name, m.section
             order by old.class_name, old.section,
                case when old.roll_no ~ '^[0-9]+$' then old.roll_no::numeric else 999999::numeric end,
               old.student_name, old.enroll_no
           )::integer as new_roll_no
      from pg_temp._academic_session_rollover_moves m
      join public.student_academic_enrollments old
        on old.academic_session_id = v_source.id and old.student_id = m.student_id
     where m.enrollment_status = 'ENROLLED'
  )
  update public.student_roster s
     set class_name = coalesce(m.class_name, s.class_name),
         section = coalesce(m.section, s.section),
         roll_no = case when m.enrollment_status = 'ENROLLED' then nm.new_roll_no::text else null end,
         status = case when m.enrollment_status = 'ENROLLED' then 'ACTIVE' else 'INACTIVE_PASSOUT' end
    from pg_temp._academic_session_rollover_moves m
    left join numbered_moves nm on nm.student_id = m.student_id
   where s.id = m.student_id and s.school_code = 'ashiana';

  select count(*) filter (where enrollment_status = 'ENROLLED')::integer,
         count(*) filter (where enrollment_status = 'PASSOUT')::integer,
         count(*) filter (where enrollment_status = 'LEFT')::integer
    into v_enrolled_count, v_passout_count, v_left_count
    from pg_temp._academic_session_rollover_moves;
  insert into public.academic_session_rollover_audit (
    source_session_id, target_session_id, actor_id, enrolled_count,
    passout_count, left_count, copied_exam_config_count, copied_fee_structure_count
  ) values (v_source.id, v_target_id, v_actor, v_enrolled_count,
            v_passout_count, v_left_count, v_exam_setup_count, v_fee_structure_count);

  return jsonb_build_object(
    'success', true, 'source_session_id', v_source.id, 'source_label', v_source.label,
    'target_session_id', v_target_id, 'target_label', trim(p_target_label),
    'enrolled_count', v_enrolled_count, 'passout_count', v_passout_count,
    'left_count', v_left_count, 'copied_exam_config_count', v_exam_setup_count,
    'copied_fee_structure_count', v_fee_structure_count,
    'fee_accounts_copied', false, 'old_attendance_and_fee_ledger_preserved', true
  );
end;
$function$;

revoke all on function public.admin_create_academic_session(text, date, date, boolean) from public, anon, authenticated;
grant execute on function public.admin_create_academic_session(text, date, date, boolean) to authenticated;
revoke all on function public.admin_set_active_academic_session(uuid) from public, anon, authenticated;
grant execute on function public.admin_set_active_academic_session(uuid) to authenticated;
revoke all on function public.admin_rollover_academic_session(uuid, text, date, date, jsonb, boolean, boolean) from public, anon, authenticated;
grant execute on function public.admin_rollover_academic_session(uuid, text, date, date, jsonb, boolean, boolean) to authenticated;

commit;
