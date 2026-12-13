-- Admin-managed term / exam / class / subject assignments for report cards.
-- Existing exam and marks data are retained; unselected assignments are deactivated,
-- never deleted. Submitted or approved class results cannot be reconfigured.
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
    ), '[]'::jsonb)
  );
end
$function$;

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
  if p_term not in ('Term I', 'Term II', 'Other') then
    raise exception 'Select a valid term';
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

    -- Deactivate prior subject selections for this class / exam. Keep rows and
    -- marks intact so a later reassignment can restore the same subject rows.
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

revoke all on function public.report_card_assignment_options() from public, anon;
revoke all on function public.report_card_assign_exam_subjects(uuid, text, jsonb, uuid[], numeric, text) from public, anon;
grant execute on function public.report_card_assignment_options() to authenticated;
grant execute on function public.report_card_assign_exam_subjects(uuid, text, jsonb, uuid[], numeric, text) to authenticated;

notify pgrst, 'reload schema';
