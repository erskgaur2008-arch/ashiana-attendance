-- Term & Exam Master for Ashiana Attendance.
-- Links Terms -> Exams -> Exam Assignments / Admit Cards / Marks Entry / Report Cards.
-- Preserves all existing school_exams and marks records.

create table if not exists public.school_terms (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana' check (school_code = 'ashiana'),
  name text not null check (length(btrim(name)) between 1 and 60),
  sort_order integer not null default 100 check (sort_order between 0 and 9999),
  active boolean not null default true,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_code, name)
);

-- Seed default terms matching existing exam_header values (idempotent).
insert into public.school_terms (school_code, name, sort_order, active)
values
  ('ashiana', 'Term I', 10, true),
  ('ashiana', 'Term II', 20, true),
  ('ashiana', 'Other', 90, true)
on conflict (school_code, name) do nothing;

-- Link school_exams to school_terms while keeping exam_header synced for existing queries.
alter table public.school_exams
  add column if not exists term_id uuid references public.school_terms(id) on delete restrict;

update public.school_exams e
   set term_id = t.id
  from public.school_terms t
 where t.school_code = e.school_code
   and t.name = e.exam_header
   and e.term_id is null;

-- Relax the hardcoded Term I / Term II / Other check so custom terms work seamlessly.
alter table public.school_exams
  drop constraint if exists school_exams_exam_header_check;

alter table public.school_exams
  add constraint school_exams_exam_header_check
  check (length(btrim(exam_header)) between 1 and 60);

create index if not exists school_terms_school_order_idx
  on public.school_terms (school_code, sort_order, name);

create index if not exists school_exams_term_id_idx
  on public.school_exams (term_id);

-- RLS on school_terms: admins manage, authenticated school users can read active terms.
alter table public.school_terms enable row level security;

drop policy if exists school_terms_admin_all on public.school_terms;
create policy school_terms_admin_all on public.school_terms
  for all to authenticated
  using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');

drop policy if exists school_terms_auth_select on public.school_terms;
create policy school_terms_auth_select on public.school_terms
  for select to authenticated
  using (school_code = 'ashiana' and active);

-- Admin RPC: create or update a Term (renaming syncs school_exams.exam_header).
create or replace function public.admin_upsert_school_term(
  p_id uuid default null,
  p_name text default null,
  p_sort_order integer default 100,
  p_active boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_sort integer := least(9999, greatest(0, coalesce(p_sort_order, 100)));
  v_active boolean := coalesce(p_active, true);
  v_row public.school_terms%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if length(v_name) < 1 or length(v_name) > 60 then
    raise exception 'Term name must be between 1 and 60 characters';
  end if;

  if p_id is null then
    insert into public.school_terms (school_code, name, sort_order, active, created_by, updated_at)
    values ('ashiana', v_name, v_sort, v_active, coalesce(auth.jwt() ->> 'email', 'admin'), now())
    returning * into v_row;
  else
    update public.school_terms
       set name = v_name,
           sort_order = v_sort,
           active = v_active,
           updated_at = now()
     where id = p_id and school_code = 'ashiana'
    returning * into v_row;
    if not found then
      raise exception 'Term not found';
    end if;

    -- Keep existing exam_header text synchronized with the term name.
    update public.school_exams
       set exam_header = v_row.name
     where term_id = v_row.id and school_code = 'ashiana';
  end if;

  return jsonb_build_object(
    'success', true,
    'term', jsonb_build_object(
      'id', v_row.id,
      'name', v_row.name,
      'sort_order', v_row.sort_order,
      'active', v_row.active
    )
  );
end
$function$;

-- Admin RPC: create or update an Exam linked to Session & Term.
create or replace function public.admin_upsert_school_exam(
  p_id uuid default null,
  p_academic_session_id uuid default null,
  p_term_id uuid default null,
  p_exam_name text default null,
  p_exam_type text default 'Other',
  p_starts_on date default null,
  p_ends_on date default null,
  p_status text default 'Draft'
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_name text := btrim(coalesce(p_exam_name, ''));
  v_type text := coalesce(nullif(btrim(p_exam_type), ''), 'Other');
  v_status text := coalesce(nullif(btrim(p_status), ''), 'Draft');
  v_term public.school_terms%rowtype;
  v_row public.school_exams%rowtype;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if length(v_name) < 1 or length(v_name) > 100 then
    raise exception 'Exam name must be between 1 and 100 characters';
  end if;
  if p_academic_session_id is null or not exists (
    select 1 from public.academic_sessions a
     where a.id = p_academic_session_id and a.school_code = 'ashiana'
  ) then
    raise exception 'Select a valid academic session';
  end if;
  select * into v_term
    from public.school_terms t
   where t.id = p_term_id and t.school_code = 'ashiana';
  if not found then
    raise exception 'Select a valid term';
  end if;
  if v_status not in ('Draft', 'Active', 'Completed') then
    raise exception 'Status must be Draft, Active, or Completed';
  end if;
  if p_starts_on is not null and p_ends_on is not null and p_ends_on < p_starts_on then
    raise exception 'End date cannot be earlier than start date';
  end if;

  if p_id is null then
    insert into public.school_exams (
      school_code, academic_session_id, term_id, exam_header,
      exam_name, exam_type, starts_on, ends_on, status, created_by
    )
    values (
      'ashiana', p_academic_session_id, v_term.id, v_term.name,
      v_name, v_type, p_starts_on, p_ends_on, v_status,
      coalesce(auth.jwt() ->> 'email', 'admin')
    )
    returning * into v_row;
  else
    update public.school_exams
       set academic_session_id = p_academic_session_id,
           term_id = v_term.id,
           exam_header = v_term.name,
           exam_name = v_name,
           exam_type = v_type,
           starts_on = p_starts_on,
           ends_on = p_ends_on,
           status = v_status
     where id = p_id and school_code = 'ashiana'
    returning * into v_row;
    if not found then
      raise exception 'Exam not found';
    end if;
  end if;

  return jsonb_build_object(
    'success', true,
    'exam', jsonb_build_object(
      'id', v_row.id,
      'name', v_row.exam_name,
      'type', v_row.exam_type,
      'term', v_row.exam_header,
      'term_id', v_row.term_id,
      'session_id', v_row.academic_session_id,
      'starts_on', v_row.starts_on,
      'ends_on', v_row.ends_on,
      'status', v_row.status
    )
  );
end
$function$;

-- Update report_card_assignment_options() to pull Terms dynamically from school_terms.
create or replace function public.report_card_assignment_options()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  return jsonb_build_object(
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object('id', a.id, 'label', a.label, 'is_active', a.is_active)
                       order by a.is_active desc, a.starts_on desc, a.label desc)
      from public.academic_sessions a where a.school_code = 'ashiana'
    ), '[]'::jsonb),
    'terms', coalesce((
      select jsonb_agg(t.name order by t.sort_order, t.name)
      from public.school_terms t
      where t.school_code = 'ashiana' and t.active
    ), jsonb_build_array('Term I', 'Term II', 'Other')),
    'term_rows', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', t.id, 'name', t.name, 'sort_order', t.sort_order, 'active', t.active,
        'exam_count', (select count(*)::integer from public.school_exams e where e.term_id = t.id or (e.term_id is null and e.exam_header = t.name))
      ) order by t.sort_order, t.name)
      from public.school_terms t
      where t.school_code = 'ashiana'
    ), '[]'::jsonb),
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.exam_name, 'type', e.exam_type,
        'term', e.exam_header, 'term_id', e.term_id,
        'session_id', e.academic_session_id, 'session', a.label,
        'starts_on', e.starts_on, 'ends_on', e.ends_on, 'status', e.status
      ) order by a.starts_on desc, e.exam_header, e.exam_name)
      from public.school_exams e
      join public.academic_sessions a on a.id = e.academic_session_id
      where e.school_code = 'ashiana'
    ), '[]'::jsonb),
    'classes', coalesce((
      select jsonb_agg(jsonb_build_object('class_name', x.class_name, 'section', x.section, 'student_count', x.student_count)
                       order by x.class_name, x.section)
      from (
        select r.class_name, r.section, count(*)::integer as student_count
        from public.student_roster r
        where r.school_code = 'ashiana' and upper(coalesce(r.status, '')) = 'ACTIVE'
        group by r.class_name, r.section
      ) x
    ), '[]'::jsonb),
    'subjects', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'code', s.subject_code, 'name', s.subject_name)
                       order by s.subject_name)
      from public.school_subjects s
      where s.school_code = 'ashiana' and s.active
    ), '[]'::jsonb),
    'assignments', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'exam_id', e.id, 'exam_name', e.exam_name,
        'term', e.exam_header, 'session', a.label,
        'class_name', c.class_name, 'section', c.section,
        'subject_id', s.id, 'subject_name', s.subject_name,
        'subject_code', s.subject_code, 'max_marks', c.max_marks,
        'grading_mode', c.grading_mode,
        'publication_status', coalesce(p.status, 'DRAFT')
      ) order by a.starts_on desc, e.exam_header, e.exam_name, c.class_name, c.section, s.subject_name)
      from public.exam_class_subjects c
      join public.school_exams e on e.id = c.exam_id
      join public.academic_sessions a on a.id = c.academic_session_id
      join public.school_subjects s on s.id = c.subject_id
      left join public.exam_publications p
        on p.exam_id = c.exam_id and p.class_name = c.class_name and p.section = c.section
      where c.school_code = 'ashiana' and c.active
    ), '[]'::jsonb)
  );
end
$function$;

-- Update report_card_assign_exam_subjects to allow any active Term from school_terms.
create or replace function public.report_card_assign_exam_subjects(
  p_exam_id uuid,
  p_term text,
  p_classes jsonb,
  p_subject_ids uuid[],
  p_max_marks numeric,
  p_grading_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_exam public.school_exams%rowtype;
  v_class jsonb;
  v_class_name text;
  v_section text;
  v_format text;
  v_subject_count integer;
  v_class_count integer := 0;
  v_saved integer := 0;
  v_status text;
  v_config jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.school_terms t
     where t.school_code = 'ashiana' and t.active and t.name = p_term
  ) and p_term not in ('Term I', 'Term II', 'Other') then
    raise exception 'Select a valid active term';
  end if;
  if coalesce(jsonb_typeof(p_classes), '') <> 'array' or jsonb_array_length(p_classes) = 0 then
    raise exception 'Select at least one class / section';
  end if;
  if coalesce(array_length(p_subject_ids, 1), 0) = 0 then
    raise exception 'Select at least one subject';
  end if;
  if p_grading_mode not in ('marks', 'grade') then
    raise exception 'Choose Marks or Grade';
  end if;
  if p_grading_mode = 'marks' and (p_max_marks is null or p_max_marks <= 0 or p_max_marks > 1000) then
    raise exception 'Maximum marks must be greater than 0 and no more than 1000';
  end if;
  if p_grading_mode = 'grade' then p_max_marks := 100; end if;

  select * into v_exam
    from public.school_exams e
   where e.id = p_exam_id and e.school_code = 'ashiana';
  if not found then raise exception 'Exam not found'; end if;
  if v_exam.exam_header is distinct from p_term then
    raise exception 'Selected term does not match this exam';
  end if;
  if v_exam.status = 'Completed' then
    raise exception 'Completed exams cannot be reconfigured';
  end if;

  select count(*) into v_subject_count
    from public.school_subjects s
   where s.school_code = 'ashiana' and s.active and s.id = any(p_subject_ids);
  if v_subject_count <> cardinality(p_subject_ids) then
    raise exception 'One or more selected subjects are inactive or invalid';
  end if;
  if (select count(distinct x) from unnest(p_subject_ids) x) <> cardinality(p_subject_ids) then
    raise exception 'Duplicate subjects are not allowed';
  end if;

  for v_class in select value from jsonb_array_elements(p_classes) loop
    v_class_name := nullif(btrim(v_class ->> 'class_name'), '');
    v_section := nullif(btrim(v_class ->> 'section'), '');
    if v_class_name is null or v_section is null then
      raise exception 'Invalid class / section selection';
    end if;
    if not exists (
      select 1 from public.student_roster r
       where r.school_code = 'ashiana' and r.class_name = v_class_name
         and r.section = v_section and upper(coalesce(r.status, '')) = 'ACTIVE'
    ) then
      raise exception 'No active students found in % - %', v_class_name, v_section;
    end if;

    select p.status into v_status
      from public.exam_publications p
     where p.exam_id = p_exam_id and p.class_name = v_class_name and p.section = v_section;
    if v_status in ('SUBMITTED', 'APPROVED') then
      raise exception 'Cannot change % - % because its report card is %', v_class_name, v_section, v_status;
    end if;

    v_format := case
      when upper(regexp_replace(v_class_name, '^CLASS[[:space:]]+', '', 'i')) in ('III','IV') then 'class_iii_iv_result_cum_marksheet'
      when upper(regexp_replace(v_class_name, '^CLASS[[:space:]]+', '', 'i')) = 'V' then 'class_v_result_cum_marksheet'
      when upper(regexp_replace(v_class_name, '^CLASS[[:space:]]+', '', 'i')) in ('VI','VII','VIII') then 'class_vi_viii_result_cum_marksheet'
      else 'class_specific'
    end;

    update public.exam_class_subjects c
       set active = false, updated_at = now()
     where c.exam_id = p_exam_id and c.class_name = v_class_name
       and c.section = v_section and c.active
       and not (c.subject_id = any(p_subject_ids));

    v_config := case when p_grading_mode = 'grade'
      then jsonb_build_array(jsonb_build_object('key','grade','label','Grade','kind','grade'))
      else jsonb_build_array(jsonb_build_object('key',v_exam.exam_type,'label',v_exam.exam_name,'term',v_exam.exam_header,'kind','marks'))
    end;

    insert into public.exam_class_subjects (
      school_code, exam_id, academic_session_id, class_name, section,
      subject_id, max_marks, grading_mode, report_card_format,
      assessment_config, active, updated_at
    )
    select 'ashiana', p_exam_id, v_exam.academic_session_id, v_class_name, v_section,
           s.id, p_max_marks, p_grading_mode, v_format, v_config, true, now()
      from public.school_subjects s
     where s.school_code = 'ashiana' and s.active and s.id = any(p_subject_ids)
    on conflict (exam_id, class_name, section, subject_id) do update
      set academic_session_id = excluded.academic_session_id,
          max_marks = excluded.max_marks,
          grading_mode = excluded.grading_mode,
          report_card_format = excluded.report_card_format,
          assessment_config = excluded.assessment_config,
          active = true,
          updated_at = now();

    get diagnostics v_saved = row_count;
    v_class_count := v_class_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'classes_saved', v_class_count,
                            'subject_assignments_saved', v_saved,
                            'exam_id', p_exam_id, 'term', p_term);
end
$function$;

revoke all on function public.admin_upsert_school_term(uuid, text, integer, boolean) from public, anon;
revoke all on function public.admin_upsert_school_exam(uuid, uuid, uuid, text, text, date, date, text) from public, anon;
grant execute on function public.admin_upsert_school_term(uuid, text, integer, boolean) to authenticated;
grant execute on function public.admin_upsert_school_exam(uuid, uuid, uuid, text, text, date, date, text) to authenticated;

notify pgrst, 'reload schema';
