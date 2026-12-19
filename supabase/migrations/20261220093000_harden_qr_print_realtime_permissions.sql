-- Harden the QR Print private Realtime authorization boundary.
-- This is additive: it replaces the public-schema authorization helper with
-- a private-schema helper and removes direct execution rights from the trigger.
-- It does not alter QR Print jobs, users, stations, or attendance data.

create schema if not exists private;

revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Replace the public helper only after removing its dependent policy.
drop policy if exists "QR Print operators receive only their counter broadcasts"
  on realtime.messages;

drop function if exists public.can_receive_qr_print_counter_broadcast();

create or replace function private.can_receive_qr_print_counter_broadcast()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.qr_print_users as u
    where u.auth_user_id = (select auth.uid())
      and u.active is true
      and ('qr-print-counter:' || u.station_id::text) = (select realtime.topic())
  );
$$;

revoke all on function private.can_receive_qr_print_counter_broadcast()
  from public, anon;
grant execute on function private.can_receive_qr_print_counter_broadcast()
  to authenticated;

create policy "QR Print operators receive only their counter broadcasts"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and private.can_receive_qr_print_counter_broadcast()
);

-- Trigger functions are invoked by PostgreSQL triggers, not by API clients.
-- Remove default PUBLIC execution and all client-role execution privileges.
revoke all on function public.broadcast_qr_print_counter_signal()
  from public, anon, authenticated;

comment on function private.can_receive_qr_print_counter_broadcast() is
  'Private authorization helper: an authenticated user may subscribe only to the QR Print counter assigned to their active operator record.';

comment on function public.broadcast_qr_print_counter_signal() is
  'Trigger-only function that emits minimal QR Print counter invalidation signals; direct client execution is revoked.';
