-- The security advisor flagged public.qr_print_token_counters as having
-- Row Level Security disabled in the public schema, with full
-- SELECT/INSERT/UPDATE/DELETE grants still present for anon and
-- authenticated. This meant anyone with the public anon API key could
-- read or tamper with per-station/day token counters directly over
-- PostgREST, bypassing the qr-print edge function entirely.
--
-- The migration that originally created this table
-- (20261225090000_printsetu_token_rating_open_operator.sql) already
-- recorded `enable row level security` in git, but that step did not
-- make it into what was actually applied to the live database at the
-- time. This migration re-applies it (idempotent) and revokes the
-- anon/authenticated grants, matching how every other PrintSetu table
-- here is locked down to service_role-only access from the edge function.

revoke all on public.qr_print_token_counters from anon, authenticated;
alter table public.qr_print_token_counters enable row level security;
