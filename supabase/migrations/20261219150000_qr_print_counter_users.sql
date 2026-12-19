-- Separate QR se Print counter operator accounts. Auth is managed only by the qr-print Edge Function.
create table if not exists public.qr_print_users (
  id uuid primary key default gen_random_uuid(),
  auth_user_id uuid not null unique references auth.users(id) on delete cascade,
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  email text not null,
  station_id uuid not null references public.qr_print_stations(id) on delete restrict,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qr_print_users_station_idx on public.qr_print_users(station_id, active);
alter table public.qr_print_users enable row level security;
revoke all on public.qr_print_users from anon, authenticated;
comment on table public.qr_print_users is 'QR se Print counter operator identities. Managed and queried only by the qr-print Edge Function.';
notify pgrst, 'reload schema';
