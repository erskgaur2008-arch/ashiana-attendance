-- Rate-limit all parent/family messaging write paths.
-- Reuses the existing private.student_login_rate_limits bucket store and
-- private.bump_rate_limit primitive; no production data/table migration needed.
-- Limits are per student or authenticated staff user, not per browser session.

create or replace function private.parent_message_rate_limit(
  p_actor_key text,
  p_max_attempts integer,
  p_window_seconds integer,
  p_cost integer default 1
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_result jsonb;
  v_i integer;
begin
  if nullif(btrim(p_actor_key), '') is null or length(p_actor_key) > 200
     or p_max_attempts is null or p_max_attempts < 1 or p_max_attempts > 1000
     or p_window_seconds is null or p_window_seconds < 1 or p_window_seconds > 86400
     or p_cost is null or p_cost < 1 or p_cost > 25 then
    return jsonb_build_object('allowed', false, 'retry_after_seconds', 600);
  end if;

  for v_i in 1..p_cost loop
    v_result := private.bump_rate_limit(p_actor_key, p_max_attempts, p_window_seconds);
    if not coalesce((v_result ->> 'allowed')::boolean, false) then
      return jsonb_build_object(
        'allowed', false,
        'retry_after_seconds', greatest(coalesce((v_result ->> 'retry_after_seconds')::integer, 600), 1)
      );
    end if;
  end loop;

  return coalesce(v_result, jsonb_build_object('allowed', false, 'retry_after_seconds', 600));
end;
$function$;

revoke all on function private.parent_message_rate_limit(text, integer, integer, integer)
  from public, anon, authenticated;

create or replace function public.parent_messages_student_create(
  p_token text, p_recipient_type text, p_recipient_staff_id text, p_subject text, p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_student_id uuid;
  v_student public.student_roster%rowtype;
  v_thread_id uuid;
  v_rate_limit jsonb;
begin
  v_student_id := public.student_session_student_id(p_token);
  if v_student_id is null then
    return jsonb_build_object('success', false, 'code', 'STUDENT_SESSION_EXPIRED');
  end if;

  if p_recipient_type is null or p_recipient_type not in ('TEACHER', 'PRINCIPAL', 'SCHOOL_ADMINISTRATION')
     or nullif(btrim(p_subject), '') is null or length(btrim(p_subject)) > 160
     or nullif(btrim(p_body), '') is null or length(btrim(p_body)) > 4000 then
    return jsonb_build_object('success', false, 'code', 'INVALID_MESSAGE');
  end if;
  if (p_recipient_type = 'TEACHER' and nullif(btrim(p_recipient_staff_id), '') is null)
     or (p_recipient_type <> 'TEACHER' and p_recipient_staff_id is not null) then
    return jsonb_build_object('success', false, 'code', 'INVALID_RECIPIENT');
  end if;

  select * into v_student from public.student_roster s
   where s.id = v_student_id and s.school_code = 'ashiana'
     and upper(coalesce(s.status, '')) = 'ACTIVE';
  if not found then
    return jsonb_build_object('success', false, 'code', 'STUDENT_SESSION_EXPIRED');
  end if;

  if p_recipient_type = 'TEACHER' and not exists (
    select 1 from public.staff st
     where st.id = p_recipient_staff_id and upper(coalesce(st.status, '')) = 'ACTIVE'
       and (
         exists (select 1 from public.student_class_assignments a
           where a.school_code = v_student.school_code and a.class_name = v_student.class_name
             and a.section = v_student.section and a.active is true
             and lower(btrim(a.teacher_email)) = lower(btrim(st.email)))
         or exists (select 1 from public.student_subject_assignments a
           where a.school_code = v_student.school_code and a.class_name = v_student.class_name
             and a.section = v_student.section and a.active is true
             and lower(btrim(a.teacher_email)) = lower(btrim(st.email)))
         or exists (select 1 from public.student_timetable tt
           where tt.school_code = v_student.school_code and tt.class_name = v_student.class_name
             and tt.section = v_student.section and tt.active is true
             and lower(btrim(tt.teacher_name)) = lower(btrim(st.name))
             and (select count(*) from public.staff matched
               where upper(coalesce(matched.status, '')) = 'ACTIVE'
                 and lower(btrim(matched.name)) = lower(btrim(tt.teacher_name))) = 1)
       )
  ) then
    return jsonb_build_object('success', false, 'code', 'TEACHER_NOT_ASSIGNED');
  end if;

  if p_recipient_type = 'PRINCIPAL' and not exists (
    select 1 from public.staff st where upper(coalesce(st.status, '')) = 'ACTIVE'
      and lower(btrim(st.role)) in ('principal', 'vice principal')
  ) then
    return jsonb_build_object('success', false, 'code', 'PRINCIPAL_NOT_AVAILABLE');
  end if;
  if p_recipient_type = 'SCHOOL_ADMINISTRATION'
     and not (exists (select 1 from public.admin_users a where a.active)
       or exists (select 1 from public.staff st where upper(coalesce(st.status, '')) = 'ACTIVE' and lower(btrim(st.role)) = 'admin')) then
    return jsonb_build_object('success', false, 'code', 'ADMINISTRATION_NOT_AVAILABLE');
  end if;

  -- A student may create/reply to at most 10 messages in a rolling 10-minute bucket.
  v_rate_limit := private.parent_message_rate_limit(
    'parent-message:student:' || v_student_id::text, 10, 600, 1
  );
  if not coalesce((v_rate_limit ->> 'allowed')::boolean, false) then
    return jsonb_build_object(
      'success', false, 'code', 'RATE_LIMITED',
      'retry_after_seconds', greatest(coalesce((v_rate_limit ->> 'retry_after_seconds')::integer, 600), 1)
    );
  end if;

  insert into public.parent_message_threads (
    student_id, recipient_type, recipient_staff_id, subject,
    last_parent_message_at, parent_last_read_at
  ) values (
    v_student_id, p_recipient_type,
    case when p_recipient_type = 'TEACHER' then p_recipient_staff_id else null end,
    btrim(p_subject), now(), now()
  ) returning id into v_thread_id;

  insert into public.parent_message_messages (thread_id, sender_type, sender_name, body)
  values (
    v_thread_id, 'PARENT_GUARDIAN', 'Family of ' || v_student.student_name, btrim(p_body)
  );

  return jsonb_build_object('success', true, 'thread_id', v_thread_id);
end;
$function$;

create or replace function public.parent_messages_student_reply(p_token text, p_thread_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_student_id uuid;
  v_student_name text;
  v_rate_limit jsonb;
begin
  v_student_id := public.student_session_student_id(p_token);
  if v_student_id is null then
    return jsonb_build_object('success', false, 'code', 'STUDENT_SESSION_EXPIRED');
  end if;
  if nullif(btrim(p_body), '') is null or length(btrim(p_body)) > 4000 then
    return jsonb_build_object('success', false, 'code', 'INVALID_MESSAGE');
  end if;

  select s.student_name into v_student_name
    from public.parent_message_threads t
    join public.student_roster s on s.id = t.student_id
   where t.id = p_thread_id and t.student_id = v_student_id
     and t.school_code = 'ashiana' and t.status <> 'CLOSED'
     and upper(coalesce(s.status, '')) = 'ACTIVE';
  if not found then
    return jsonb_build_object('success', false, 'code', 'THREAD_NOT_FOUND_OR_CLOSED');
  end if;

  -- Shared student bucket covers both new conversations and replies.
  v_rate_limit := private.parent_message_rate_limit(
    'parent-message:student:' || v_student_id::text, 10, 600, 1
  );
  if not coalesce((v_rate_limit ->> 'allowed')::boolean, false) then
    return jsonb_build_object(
      'success', false, 'code', 'RATE_LIMITED',
      'retry_after_seconds', greatest(coalesce((v_rate_limit ->> 'retry_after_seconds')::integer, 600), 1)
    );
  end if;

  insert into public.parent_message_messages (thread_id, sender_type, sender_name, body)
  values (p_thread_id, 'PARENT_GUARDIAN', 'Family of ' || v_student_name, btrim(p_body));
  return jsonb_build_object('success', true, 'thread_id', p_thread_id);
end;
$function$;

create or replace function public.parent_messages_staff_reply(p_thread_id uuid, p_body text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_name text;
  v_sender_type text;
  v_rate_limit jsonb;
begin
  if auth.uid() is null or nullif(v_email, '') is null or (
    not coalesce((select private.is_admin()), false)
    and not exists (select 1 from public.staff st where lower(st.email) = v_email and upper(coalesce(st.status, '')) = 'ACTIVE')
  ) then
    raise exception 'School staff access required.' using errcode = '42501';
  end if;
  if nullif(btrim(p_body), '') is null or length(btrim(p_body)) > 4000 then
    return jsonb_build_object('success', false, 'code', 'INVALID_MESSAGE');
  end if;
  if not private.parent_message_staff_can_access_thread(p_thread_id) then
    raise exception 'You cannot reply to this family conversation.' using errcode = '42501';
  end if;
  if exists (select 1 from public.parent_message_threads t where t.id = p_thread_id and t.status = 'CLOSED') then
    return jsonb_build_object('success', false, 'code', 'THREAD_CLOSED');
  end if;

  -- Staff and Admin share a per-authenticated-user bucket.
  v_rate_limit := private.parent_message_rate_limit(
    'parent-message:staff-reply:' || auth.uid()::text, 30, 600, 1
  );
  if not coalesce((v_rate_limit ->> 'allowed')::boolean, false) then
    return jsonb_build_object(
      'success', false, 'code', 'RATE_LIMITED',
      'retry_after_seconds', greatest(coalesce((v_rate_limit ->> 'retry_after_seconds')::integer, 600), 1)
    );
  end if;

  if coalesce((select private.is_admin()), false) then
    v_sender_type := 'ADMIN';
    v_name := 'School Administration';
  else
    v_sender_type := 'STAFF';
    select st.name into v_name from public.staff st
     where lower(st.email) = v_email and upper(coalesce(st.status, '')) = 'ACTIVE'
     limit 1;
  end if;

  insert into public.parent_message_messages (thread_id, sender_type, sender_name, body)
  values (p_thread_id, v_sender_type, coalesce(nullif(btrim(v_name), ''), 'School Staff'), btrim(p_body));
  return jsonb_build_object('success', true, 'thread_id', p_thread_id);
end;
$function$;

create or replace function public.parent_messages_teacher_send(
  p_student_ids uuid[], p_subject text, p_body text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(btrim(coalesce((select auth.jwt() ->> 'email'), '')));
  v_staff_id text;
  v_staff_name text;
  v_student_id uuid;
  v_thread_id uuid;
  v_count integer := 0;
  v_unique_count integer;
  v_rate_limit jsonb;
  v_cost integer;
begin
  if auth.uid() is null or nullif(v_email, '') is null then
    raise exception 'Teacher sign-in required.' using errcode = '42501';
  end if;
  if nullif(btrim(p_subject), '') is null or length(btrim(p_subject)) > 160
     or nullif(btrim(p_body), '') is null or length(btrim(p_body)) > 4000 then
    return jsonb_build_object('success', false, 'code', 'INVALID_MESSAGE');
  end if;
  if p_student_ids is null or cardinality(p_student_ids) = 0
     or cardinality(p_student_ids) > 200 then
    return jsonb_build_object('success', false, 'code', 'INVALID_RECIPIENTS');
  end if;

  select st.id, st.name into v_staff_id, v_staff_name
    from public.staff st
   where lower(btrim(st.email)) = v_email
     and upper(coalesce(st.status, '')) = 'ACTIVE'
   limit 1;
  if v_staff_id is null then
    raise exception 'Active teacher account not found.' using errcode = '42501';
  end if;

  select count(distinct requested.student_id)::integer into v_unique_count
    from unnest(p_student_ids) as requested(student_id);
  if v_unique_count <> cardinality(p_student_ids) then
    return jsonb_build_object('success', false, 'code', 'DUPLICATE_RECIPIENTS');
  end if;

  -- Validate the complete recipient set before writing any message.
  if exists (
    select 1 from unnest(p_student_ids) as requested(student_id)
     where not private.parent_message_teacher_can_target_student(requested.student_id, v_staff_id, v_email)
  ) then
    raise exception 'One or more students are outside your active teaching assignments.' using errcode = '42501';
  end if;

  -- Charge one rate-limit unit per up-to-10 recipients: 500 recipients per 10 minutes.
  -- A 200-recipient send costs 20 units and cannot be repeated continuously.
  v_cost := greatest(1, ceil(cardinality(p_student_ids)::numeric / 10)::integer);
  v_rate_limit := private.parent_message_rate_limit(
    'parent-message:teacher-bulk:' || auth.uid()::text, 50, 600, v_cost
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
      v_student_id, 'TEACHER', v_staff_id, btrim(p_subject), now(), now()
    ) returning id into v_thread_id;

    insert into public.parent_message_messages (
      thread_id, sender_type, sender_name, body
    ) values (
      v_thread_id, 'STAFF', coalesce(nullif(btrim(v_staff_name), ''), 'Teacher'), btrim(p_body)
    );
    v_count := v_count + 1;
  end loop;

  return jsonb_build_object('success', true, 'created_count', v_count);
end;
$function$;

notify pgrst, 'reload schema';
