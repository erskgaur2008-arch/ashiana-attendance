-- PrintSetu Counter: token/queue numbers, shop open/closed status, print rating,
-- operator attribution, and an atomic per-station-per-day token counter.
-- Additive only; existing jobs, counters and stations are preserved.

alter table public.qr_print_stations
  add column if not exists is_open boolean not null default true;

alter table public.qr_print_jobs
  add column if not exists token_no int4,
  add column if not exists token_date date,
  add column if not exists rating int2 check (rating is null or (rating between 1 and 5)),
  add column if not exists printed_by text;

create index if not exists qr_print_jobs_station_token_idx
  on public.qr_print_jobs(station_id, token_date, token_no);

create table if not exists public.qr_print_token_counters (
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  token_date date not null,
  last_no int4 not null default 0,
  primary key(station_id, token_date)
);

alter table public.qr_print_token_counters enable row level security;
revoke all on public.qr_print_token_counters from anon, authenticated;

create or replace function public.qr_print_next_token(p_station_id uuid, p_date date)
returns int4
language sql
security definer
set search_path = public, pg_temp
as $$
  insert into public.qr_print_token_counters(station_id, token_date, last_no)
    values (p_station_id, p_date, 1)
  on conflict (station_id, token_date) do update
    set last_no = public.qr_print_token_counters.last_no + 1
  returning last_no;
$$;

revoke all on function public.qr_print_next_token(uuid, date) from public, anon, authenticated;
grant execute on function public.qr_print_next_token(uuid, date) to service_role;

comment on column public.qr_print_stations.is_open is
  'Operator-controlled: whether this counter is currently accepting new customer print requests.';
comment on column public.qr_print_jobs.printed_by is
  'Display name of the operator who marked/printed this job, for attribution in reports.';

notify pgrst, 'reload schema';
