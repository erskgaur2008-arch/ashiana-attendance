-- School-wide control for staff WebAuthn biometric attendance.
-- Default TRUE preserves the existing staff passkey behavior until an Admin changes it.
create table if not exists public.staff_biometric_policy (
  policy_id smallint primary key default 1 check (policy_id = 1),
  enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.staff_biometric_policy (policy_id, enabled)
values (1, true)
on conflict (policy_id) do nothing;

alter table public.staff_biometric_policy enable row level security;
revoke all on public.staff_biometric_policy from public, anon, authenticated;
grant all on public.staff_biometric_policy to service_role;

comment on table public.staff_biometric_policy is
  'Singleton school-wide staff biometric attendance policy. Read/write only through authorized service-role Edge Functions.';
