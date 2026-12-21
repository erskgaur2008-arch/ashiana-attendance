-- Keep the issued agent key so an admin can view/copy it again later (admin-only via the edge function; RLS has no policies).
alter table public.qr_print_stations add column if not exists agent_key_plain text;
