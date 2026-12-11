-- School-wide biometric policy for staff attendance.
-- Credential material remains in the existing staff_webauthn_credentials table.
create table if not exists public.staff_biometric_policy (
  school_code text primary key default 'ashiana' check (school_code = 'ashiana'),
  enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);

alter table public.staff_biometric_policy enable row level security;
revoke all on public.staff_biometric_policy from public, anon, authenticated;
grant all on public.staff_biometric_policy to service_role;

insert into public.staff_biometric_policy (school_code, enabled)
values ('ashiana', false)
on conflict (school_code) do nothing;

comment on table public.staff_biometric_policy is
  'Administrator-controlled school-wide policy requiring staff biometric proof for attendance when enabled. Read/write only through trusted Edge Functions.';
