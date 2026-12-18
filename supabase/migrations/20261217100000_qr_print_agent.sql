-- QR se Print: automatic printing through a local print agent + status log.
-- Adds job statuses/columns, a one-row settings table and an event log.
-- All access stays behind the qr-print Edge Function (RLS on, no policies).

alter table public.qr_print_jobs drop constraint if exists qr_print_jobs_status_check;
alter table public.qr_print_jobs add constraint qr_print_jobs_status_check
  check (status in ('UPLOADING', 'PENDING', 'PRINTING', 'PRINTED', 'FAILED'));

alter table public.qr_print_jobs
  add column if not exists printer_name text,
  add column if not exists error_message text,
  add column if not exists attempts integer not null default 0,
  add column if not exists release boolean not null default false,
  add column if not exists started_at timestamptz;

create table if not exists public.qr_print_settings (
  id boolean primary key default true check (id),
  selected_printer text,
  auto_print boolean not null default false,
  printers jsonb not null default '[]'::jsonb,
  agent_key_hash text,
  agent_last_seen timestamptz,
  updated_at timestamptz not null default now()
);
insert into public.qr_print_settings (id) values (true) on conflict (id) do nothing;

create table if not exists public.qr_print_events (
  id bigint generated always as identity primary key,
  job_id uuid references public.qr_print_jobs(id) on delete set null,
  customer_name text,
  file_name text,
  event text not null check (event in ('UPLOADED', 'RELEASED', 'STARTED', 'PRINTED', 'FAILED', 'REPRINT', 'MARKED_PRINTED', 'DELETED')),
  printer_name text,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists qr_print_events_created_idx on public.qr_print_events (created_at desc);

alter table public.qr_print_settings enable row level security;
alter table public.qr_print_events enable row level security;
revoke all on public.qr_print_settings, public.qr_print_events from anon, authenticated;

comment on table public.qr_print_settings is 'Single-row QR se Print settings (selected printer, auto-print, agent key hash). Edge Function only.';
comment on table public.qr_print_events is 'Audit log of QR se Print job events. Edge Function only.';

notify pgrst, 'reload schema';
