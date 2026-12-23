-- PrintSetu Operations & Customer Experience foundation.
-- Additive only: existing jobs, counters, users and storage objects are preserved.
-- All new tables are accessed through the qr-print Edge Function (service role only).

alter table public.qr_print_stations
  add column if not exists auto_balance_enabled boolean not null default false,
  add column if not exists selected_bw_printers text[] not null default '{}',
  add column if not exists selected_color_printers text[] not null default '{}',
  add column if not exists notifications_whatsapp_enabled boolean not null default false,
  add column if not exists notifications_sms_enabled boolean not null default false;

alter table public.qr_print_jobs
  add column if not exists source_type text not null default 'CUSTOMER_UPLOAD'
    check (source_type in ('CUSTOMER_UPLOAD','COUNTER_PHOTOCOPY')),
  add column if not exists idempotency_key text,
  add column if not exists service_options jsonb not null default '[]'::jsonb,
  add column if not exists subtotal_paise bigint not null default 0 check (subtotal_paise >= 0),
  add column if not exists discount_paise bigint not null default 0 check (discount_paise >= 0),
  add column if not exists total_paise bigint not null default 0 check (total_paise >= 0),
  add column if not exists pricing_snapshot jsonb not null default '{}'::jsonb,
  add column if not exists notification_status text not null default 'NOT_REQUESTED'
    check (notification_status in ('NOT_REQUESTED','QUEUED','SENT','FAILED','SKIPPED'));

create unique index if not exists qr_print_jobs_station_idempotency_idx
  on public.qr_print_jobs(station_id, idempotency_key)
  where idempotency_key is not null;

create table if not exists public.qr_print_services (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  service_key text not null check (service_key in ('LAMINATION','SPIRAL_BINDING','STAPLING')),
  label text not null check (char_length(btrim(label)) between 2 and 60),
  enabled boolean not null default false,
  price_paise bigint not null default 0 check (price_paise >= 0),
  price_unit text not null default 'ORDER' check (price_unit in ('ORDER','COPY','PAGE')),
  sort_order integer not null default 0,
  updated_at timestamptz not null default now(),
  unique(station_id, service_key)
);
create index if not exists qr_print_services_station_enabled_idx
  on public.qr_print_services(station_id, enabled, sort_order);

create table if not exists public.qr_print_pricing_rules (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  rule_key text not null check (rule_key in ('BULK_DISCOUNT','LOYALTY')),
  enabled boolean not null default false,
  config jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  unique(station_id, rule_key)
);

create table if not exists public.qr_print_loyalty_accounts (
  id uuid primary key default gen_random_uuid(),
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  phone_hash text not null,
  eligible_print_count integer not null default 0 check (eligible_print_count >= 0),
  free_prints_earned integer not null default 0 check (free_prints_earned >= 0),
  free_prints_redeemed integer not null default 0 check (free_prints_redeemed >= 0),
  updated_at timestamptz not null default now(),
  unique(station_id, phone_hash)
);
create index if not exists qr_print_loyalty_station_updated_idx
  on public.qr_print_loyalty_accounts(station_id, updated_at desc);

create table if not exists public.qr_print_printer_status (
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  printer_name text not null,
  state text not null default 'UNKNOWN'
    check (state in ('READY','PRINTING','PAUSED','OFFLINE','ERROR','UNKNOWN')),
  paper_level_percent integer check (paper_level_percent between 0 and 100),
  toner_level_percent integer check (toner_level_percent between 0 and 100),
  supplies jsonb not null default '{}'::jsonb,
  status_detail text,
  queue_length integer not null default 0 check (queue_length >= 0),
  checked_at timestamptz not null default now(),
  primary key(station_id, printer_name)
);
create index if not exists qr_print_printer_status_checked_idx
  on public.qr_print_printer_status(station_id, checked_at desc);

create table if not exists public.qr_print_notification_outbox (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.qr_print_jobs(id) on delete cascade,
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  channel text not null check (channel in ('WHATSAPP','SMS')),
  recipient text not null check (char_length(recipient) between 5 and 30),
  template_key text not null default 'PRINT_READY',
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'QUEUED' check (status in ('QUEUED','SENDING','SENT','FAILED')),
  attempts integer not null default 0 check (attempts >= 0),
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  unique(job_id, channel)
);
create index if not exists qr_print_notification_outbox_due_idx
  on public.qr_print_notification_outbox(status, next_attempt_at)
  where status in ('QUEUED','FAILED');

alter table public.qr_print_services enable row level security;
alter table public.qr_print_pricing_rules enable row level security;
alter table public.qr_print_loyalty_accounts enable row level security;
alter table public.qr_print_printer_status enable row level security;
alter table public.qr_print_notification_outbox enable row level security;

revoke all on public.qr_print_services, public.qr_print_pricing_rules,
  public.qr_print_loyalty_accounts, public.qr_print_printer_status,
  public.qr_print_notification_outbox from anon, authenticated;

comment on table public.qr_print_services is
  'Per-counter extra services and prices; accessed only by qr-print Edge Function.';
comment on table public.qr_print_pricing_rules is
  'Per-counter bulk discount and loyalty rules; config is validated by the Edge Function.';
comment on table public.qr_print_loyalty_accounts is
  'Per-counter loyalty balances keyed by a one-way hash of the customer phone number.';
comment on table public.qr_print_printer_status is
  'Best-effort local print-agent telemetry. Missing supply data remains NULL/unknown.';
comment on table public.qr_print_notification_outbox is
  'Transactional outbox for print-ready WhatsApp/SMS notifications. Provider secrets stay in Edge Function secrets.';

notify pgrst, 'reload schema';
