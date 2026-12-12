-- Align with the existing Ashiana school-wide policy table.
-- The production table uses school_code as its singleton key; this migration
-- remains safe when that table was provisioned before this repository migration.
create table if not exists public.staff_biometric_policy (
  school_code text primary key default 'ashiana' check (school_code = 'ashiana'),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.staff_biometric_policy
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists updated_by text;
alter table public.staff_biometric_policy enable row level security;
revoke all on public.staff_biometric_policy from public, anon, authenticated;
grant all on public.staff_biometric_policy to service_role;

-- Preserve existing behavior if no policy row exists yet.
insert into public.staff_biometric_policy (school_code, enabled)
values ('ashiana', true)
on conflict (school_code) do nothing;

comment on table public.staff_biometric_policy is
  'Administrator-controlled school-wide policy requiring staff biometric proof for attendance when enabled. Read/write only through trusted Edge Functions.';
