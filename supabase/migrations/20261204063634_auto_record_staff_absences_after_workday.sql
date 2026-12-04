-- Automatically persist absent records after the configured school day ends.
-- Approved leave of every type and any IN/OUT punch both exclude a staff member.

create or replace function private.record_absent_staff_today(
  p_marked_by uuid,
  p_marked_by_email text,
  p_marked_by_name text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_day_of_week integer := extract(dow from (now() at time zone 'Asia/Kolkata'))::integer;
  v_day_of_month integer := extract(day from (now() at time zone 'Asia/Kolkata'))::integer;
  v_saturday_ordinal integer;
  v_calendar_status text;
  v_inserted integer := 0;
begin
  select c.calendar -> v_today::text ->> 'status'
    into v_calendar_status
  from public.monthly_working_day_calendars c
  where c.month_key = date_trunc('month', v_today)::date;

  if v_calendar_status in ('off', 'holiday') then
    return 0;
  end if;

  if v_calendar_status is distinct from 'working'
     and v_calendar_status is distinct from 'custom' then
    v_saturday_ordinal := ((v_day_of_month - 1) / 7) + 1;
    if v_day_of_week = 0 or (v_day_of_week = 6 and v_saturday_ordinal in (2, 4)) then
      return 0;
    end if;
  end if;

  insert into public.staff_absence_records (
    staff_id,
    staff_name,
    emp_id,
    attendance_date,
    marked_by,
    marked_by_email,
    marked_by_name
  )
  select
    s.id,
    coalesce(nullif(btrim(s.name), ''), 'Unknown staff'),
    coalesce(s.emp_id, ''),
    v_today,
    p_marked_by,
    coalesce(p_marked_by_email, ''),
    coalesce(nullif(btrim(p_marked_by_name), ''), 'Automatic attendance')
  from public.staff s
  where upper(coalesce(s.status, 'ACTIVE')) = 'ACTIVE'
    and not exists (
      select 1
      from public.attendance_punches p
      where p.staff_id = s.id
        and p.attendance_date = v_today
    )
    and not exists (
      select 1
      from public.leave_requests l
      where l.staff_id = s.id
        and upper(coalesce(l.status, '')) = 'APPROVED'
        and l.from_date <= v_today
        and l.to_date >= v_today
    )
  on conflict (staff_id, attendance_date) do nothing;

  get diagnostics v_inserted = row_count;
  return v_inserted;
end;
$$;

revoke all on function private.record_absent_staff_today(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function private.record_absent_staff_today(uuid, text, text) to postgres;

create or replace function public.record_absent_staff_today()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_email text := coalesce(auth.jwt() ->> 'email', '');
begin
  if auth.uid() is null or not coalesce((select private.is_admin()), false) then
    raise exception 'ADMIN_ACCESS_REQUIRED';
  end if;

  return private.record_absent_staff_today(
    auth.uid(),
    v_actor_email,
    coalesce(nullif(v_actor_email, ''), 'Administrator')
  );
end;
$$;

revoke all on function public.record_absent_staff_today() from public, anon;
grant execute on function public.record_absent_staff_today() to authenticated;

create or replace function public.auto_record_absent_staff_today_after_schedule()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamp without time zone := now() at time zone 'Asia/Kolkata';
  v_end_setting text;
  v_schedule_end time without time zone := time '14:30';
begin
  select rules ->> 'schoolScheduleEnd'
    into v_end_setting
  from public.staff_attendance_rules
  where id = 'default';

  if v_end_setting ~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
    v_schedule_end := v_end_setting::time;
  end if;

  if v_now::time < v_schedule_end then
    return 0;
  end if;

  return private.record_absent_staff_today(null, '', 'Automatic attendance');
end;
$$;

revoke all on function public.auto_record_absent_staff_today_after_schedule() from public, anon, authenticated, service_role;
grant execute on function public.auto_record_absent_staff_today_after_schedule() to postgres;

create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

do $$
declare
  v_job_id bigint;
begin
  for v_job_id in
    select jobid from cron.job where jobname = 'automatic_staff_absence_after_schedule'
  loop
    perform cron.unschedule(v_job_id);
  end loop;

  perform cron.schedule(
    'automatic_staff_absence_after_schedule',
    '*/15 * * * *',
    'select public.auto_record_absent_staff_today_after_schedule();'
  );
end;
$$;
