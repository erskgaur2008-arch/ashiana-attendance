-- Persist Admin-recorded staff absences separately from IN/OUT punch events.
create table if not exists public.staff_absence_records (
  id uuid primary key default gen_random_uuid(),
  staff_id text not null references public.staff(id) on delete cascade,
  staff_name text not null,
  emp_id text not null,
  attendance_date date not null,
  marked_by uuid references auth.users(id) on delete set null,
  marked_by_email text not null default '',
  marked_by_name text not null default 'Administrator',
  marked_at timestamptz not null default now(),
  constraint staff_absence_records_staff_date_unique unique (staff_id, attendance_date)
);

create index if not exists staff_absence_records_date_idx
  on public.staff_absence_records (attendance_date, marked_at desc);

alter table public.staff_absence_records enable row level security;
revoke all on public.staff_absence_records from anon, authenticated;
grant select on public.staff_absence_records to authenticated;

drop policy if exists staff_absence_records_admin_select on public.staff_absence_records;
create policy staff_absence_records_admin_select
  on public.staff_absence_records for select to authenticated
  using ((select private.is_admin()));

drop policy if exists staff_absence_records_admin_insert on public.staff_absence_records;

create or replace function public.record_absent_staff_today()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_inserted integer := 0;
  v_actor_email text := coalesce(auth.jwt() ->> 'email', '');
begin
  if auth.uid() is null or not coalesce((select private.is_admin()), false) then
    raise exception 'ADMIN_ACCESS_REQUIRED';
  end if;

  if extract(dow from v_today) = 0 then
    raise exception 'WEEKLY_OFF';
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
    auth.uid(),
    v_actor_email,
    coalesce(nullif(v_actor_email, ''), 'Administrator')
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

revoke all on function public.record_absent_staff_today() from public, anon;
grant execute on function public.record_absent_staff_today() to authenticated;
