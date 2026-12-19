-- QR se Print: several independent print counters ("stations"), each with its own
-- QR code, agent key, printer, auto-print setting and queue. Existing single-printer
-- settings become the "Main counter" so an already running agent keeps working.
-- All access remains behind the qr-print Edge Function (RLS on, no policies).

create table if not exists public.qr_print_stations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 60),
  enabled boolean not null default true,
  selected_printer text,
  auto_print boolean not null default false,
  printers jsonb not null default '[]'::jsonb,
  agent_key_hash text,
  agent_last_seen timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists qr_print_stations_key_idx
  on public.qr_print_stations (agent_key_hash) where agent_key_hash is not null;

alter table public.qr_print_stations enable row level security;
revoke all on public.qr_print_stations from anon, authenticated;
comment on table public.qr_print_stations is 'QR se Print counters (one per PC/printer). Edge Function only.';

-- Existing configuration becomes the first counter.
insert into public.qr_print_stations (name, enabled, selected_printer, auto_print, printers, agent_key_hash, agent_last_seen)
select 'Main counter', true, s.selected_printer, s.auto_print, s.printers, s.agent_key_hash, s.agent_last_seen
from public.qr_print_settings s
where s.id and not exists (select 1 from public.qr_print_stations);

alter table public.qr_print_jobs
  add column if not exists station_id uuid references public.qr_print_stations(id) on delete set null,
  add column if not exists station_name text;
alter table public.qr_print_events
  add column if not exists station_name text;

update public.qr_print_jobs j
set station_id = st.id, station_name = st.name
from (select id, name from public.qr_print_stations order by created_at limit 1) st
where j.station_id is null and j.station_name is null;

update public.qr_print_events e
set station_name = j.station_name
from public.qr_print_jobs j
where e.job_id = j.id and e.station_name is null;

create index if not exists qr_print_jobs_station_idx
  on public.qr_print_jobs (station_id, status, created_at);

alter table public.qr_print_events drop constraint if exists qr_print_events_event_check;
alter table public.qr_print_events add constraint qr_print_events_event_check
  check (event in ('UPLOADED', 'RELEASED', 'STARTED', 'PRINTED', 'FAILED', 'REPRINT', 'MARKED_PRINTED', 'DELETED', 'FILE_DELETED', 'MOVED'));

notify pgrst, 'reload schema';
