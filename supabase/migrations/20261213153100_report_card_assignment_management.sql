-- Admin management for exam / subject assignments and submitted marks entries.
-- Assignment deletion is a reversible soft-delete; existing marks are preserved.
-- Marks-entry deletion removes only the selected subject's marks. A submitted
-- publication is returned to DRAFT; approved results are immutable.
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
    'terms', jsonb_build_array('Term I', 'Term II', 'Other'),
    'exams', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'name', e.exam_name, 'type', e.exam_type,
        'term', e.exam_header, 'session_id', e.academic_session_id,
        'session', a.label, 'status', e.status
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

create or replace function public.report_card_admin_update_assignment(
  p_assignment_id uuid,
  p_max_marks numeric,
  p_grading_mode text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment public.exam_class_subjects%rowtype;
  v_status text;
  v_exam public.school_exams%rowtype;
  v_config jsonb;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if p_grading_mode is null or p_grading_mode not in ('marks', 'grade') then
    raise exception 'Choose Marks or Grade';
  end if;
  if p_grading_mode = 'marks' and (p_max_marks is null or p_max_marks <= 0 or p_max_marks > 1000) then
    raise exception 'Maximum marks must be greater than 0 and no more than 1000';
  end if;
  if p_grading_mode = 'grade' then p_max_marks := 100; end if;

  select * into v_assignment
    from public.exam_class_subjects c
   where c.id = p_assignment_id and c.school_code = 'ashiana' and c.active
   for update;
  if not found then raise exception 'Active assignment not found'; end if;

  select p.status into v_status
    from public.exam_publications p
   where p.exam_id = v_assignment.exam_id
     and p.class_name = v_assignment.class_name
     and p.section = v_assignment.section
   for update;
  if v_status in ('SUBMITTED', 'APPROVED') then
    raise exception 'Return the report card for correction before editing this assignment';
  end if;

  select * into v_exam from public.school_exams e where e.id = v_assignment.exam_id;
  v_config := case when p_grading_mode = 'grade'
    then jsonb_build_array(jsonb_build_object('key','grade','label','Grade','kind','grade'))
    else jsonb_build_array(jsonb_build_object('key',v_exam.exam_type,'label',v_exam.exam_name,'term',v_exam.exam_header,'kind','marks'))
  end;

  update public.exam_class_subjects
     set max_marks = p_max_marks,
         grading_mode = p_grading_mode,
         assessment_config = v_config,
         updated_at = now()
   where id = p_assignment_id;

  return jsonb_build_object('success', true, 'assignment_id', p_assignment_id);
end
$function$;

create or replace function public.report_card_admin_delete_assignment(p_assignment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_assignment public.exam_class_subjects%rowtype;
  v_status text;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;

  select * into v_assignment
    from public.exam_class_subjects c
   where c.id = p_assignment_id and c.school_code = 'ashiana' and c.active
   for update;
  if not found then raise exception 'Active assignment not found'; end if;

  select p.status into v_status
    from public.exam_publications p
   where p.exam_id = v_assignment.exam_id
     and p.class_name = v_assignment.class_name
     and p.section = v_assignment.section
   for update;
  if v_status in ('SUBMITTED', 'APPROVED') then
    raise exception 'Return the report card for correction before deleting this assignment';
  end if;

  update public.exam_class_subjects
     set active = false, updated_at = now()
   where id = p_assignment_id;

  return jsonb_build_object('success', true, 'assignment_id', p_assignment_id, 'marks_preserved', true);
end
$function$;

create or replace function public.report_card_admin_delete_marks(
  p_exam_id uuid,
  p_class text,
  p_section text,
  p_subject_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_status text;
  v_deleted integer := 0;
  v_withdrawn boolean := false;
begin
  if auth.uid() is null or not coalesce(private.is_admin(), false) then
    raise exception 'Admin access required' using errcode = '42501';
  end if;
  if not exists (
    select 1 from public.exam_class_subjects c
     where c.exam_id = p_exam_id and c.class_name = p_class
       and c.section = p_section and c.subject_id = p_subject_id
       and c.school_code = 'ashiana'
  ) then
    raise exception 'Subject is not configured for this class and exam';
  end if;

  select p.status into v_status
    from public.exam_publications p
   where p.exam_id = p_exam_id and p.class_name = p_class and p.section = p_section
   for update;
  if v_status = 'APPROVED' then
    raise exception 'Approved report-card marks cannot be deleted';
  end if;

  delete from public.exam_marks m
   using public.student_roster r
   where m.student_id = r.id
     and m.exam_id = p_exam_id
     and m.subject_id = p_subject_id
     and r.school_code = 'ashiana'
     and r.class_name = p_class
     and r.section = p_section;
  get diagnostics v_deleted = row_count;

  if v_status = 'SUBMITTED' then
    update public.exam_publications
       set status = 'DRAFT',
           submitted_by = null,
           submitted_at = null,
           reviewed_by = null,
           reviewed_at = null,
           review_note = null,
           updated_at = now()
     where exam_id = p_exam_id and class_name = p_class and section = p_section;
    v_withdrawn := true;
  end if;

  return jsonb_build_object('success', true, 'deleted', v_deleted, 'submission_withdrawn', v_withdrawn);
end
$function$;

revoke all on function public.report_card_assignment_options() from public, anon;
revoke all on function public.report_card_assign_exam_subjects(uuid, text, jsonb, uuid[], numeric, text) from public, anon;
revoke all on function public.report_card_admin_update_assignment(uuid, numeric, text) from public, anon;
revoke all on function public.report_card_admin_delete_assignment(uuid) from public, anon;
revoke all on function public.report_card_admin_delete_marks(uuid, text, text, uuid) from public, anon;
grant execute on function public.report_card_assignment_options() to authenticated;
grant execute on function public.report_card_assign_exam_subjects(uuid, text, jsonb, uuid[], numeric, text) to authenticated;
grant execute on function public.report_card_admin_update_assignment(uuid, numeric, text) to authenticated;
grant execute on function public.report_card_admin_delete_assignment(uuid) to authenticated;
grant execute on function public.report_card_admin_delete_marks(uuid, text, text, uuid) to authenticated;

notify pgrst, 'reload schema';
