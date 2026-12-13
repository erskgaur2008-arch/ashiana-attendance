-- Admin-to-parent messaging: all active students in this school, with database-side authorization.
-- No data is changed until an authenticated Admin explicitly submits a message.

create or replace function public.parent_messages_admin_targets()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_students jsonb;
begin
  if auth.uid() is null or not coalesce((select private.is_admin()), false) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'student_id', s.id,
    'student_name', s.student_name,
    'class_name', s.class_name,
    'section', s.section
  ) order by s.class_name, s.section, s.student_name), '[]'::jsonb)
    into v_students
    from public.student_roster s
   where s.school_code = 'ashiana'
     and upper(coalesce(s.status, '')) = 'ACTIVE';

  return jsonb_build_object('success', true, 'students', v_students);
end;
$function$;

create or replace function public.parent_messages_admin_send(
  p_student_ids uuid[], p_subject text, p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_student_id uuid;
  v_thread_id uuid;
  v_count integer := 0;
  v_unique_count integer;
  v_rate_limit jsonb;
  v_cost integer;
begin
  if auth.uid() is null or not coalesce((select private.is_admin()), false) then
    raise exception 'Administrator access required.' using errcode = '42501';
  end if;

  if nullif(btrim(p_subject), '') is null or length(btrim(p_subject)) > 160
     or nullif(btrim(p_body), '') is null or length(btrim(p_body)) > 4000 then
    return jsonb_build_object('success', false, 'code', 'INVALID_MESSAGE');
  end if;
  if p_student_ids is null or cardinality(p_student_ids) = 0
     or cardinality(p_student_ids) > 200 then
    return jsonb_build_object('success', false, 'code', 'INVALID_RECIPIENTS');
  end if;

  select count(distinct requested.student_id)::integer into v_unique_count
    from unnest(p_student_ids) as requested(student_id);
  if v_unique_count <> cardinality(p_student_ids) then
    return jsonb_build_object('success', false, 'code', 'DUPLICATE_RECIPIENTS');
  end if;

  -- Validate every recipient before any write; only active students in Ashiana may be targeted.
  if exists (
    select 1
      from unnest(p_student_ids) as requested(student_id)
     where not exists (
       select 1 from public.student_roster s
        where s.id = requested.student_id
          and s.school_code = 'ashiana'
          and upper(coalesce(s.status, '')) = 'ACTIVE'
     )
  ) then
    raise exception 'One or more recipients are not active students in this school.' using errcode = '42501';
  end if;

  -- Shared staff/admin reply quota: 50 weighted units per 10 minutes,
  -- one unit per up-to-10 recipients.
  v_cost := greatest(1, ceil(cardinality(p_student_ids)::numeric / 10)::integer);
  v_rate_limit := private.parent_message_rate_limit(
    'parent-message:admin-bulk:' || auth.uid()::text, 50, 600, v_cost
  );
  if not coalesce((v_rate_limit ->> 'allowed')::boolean, false) then
    return jsonb_build_object(
      'success', false, 'code', 'RATE_LIMITED',
      'retry_after_seconds', greatest(coalesce((v_rate_limit ->> 'retry_after_seconds')::integer, 600), 1)
    );
  end if;

  foreach v_student_id in array p_student_ids loop
    insert into public.parent_message_threads (
      student_id, recipient_type, recipient_staff_id, subject,
      last_staff_message_at, staff_last_read_at
    ) values (
      v_student_id, 'SCHOOL_ADMINISTRATION', null, btrim(p_subject), now(), now()
    ) returning id into v_thread_id;

    insert into public.parent_message_messages (
      thread_id, sender_type, sender_name, body
    ) values (
      v_thread_id, 'ADMIN', 'School Administration', btrim(p_body)
    );
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'created_count', v_count);
end;
$function$;

revoke all on function public.parent_messages_admin_targets() from public, anon, authenticated;
revoke all on function public.parent_messages_admin_send(uuid[], text, text) from public, anon, authenticated;
grant execute on function public.parent_messages_admin_targets() to authenticated;
grant execute on function public.parent_messages_admin_send(uuid[], text, text) to authenticated;

notify pgrst, 'reload schema';
