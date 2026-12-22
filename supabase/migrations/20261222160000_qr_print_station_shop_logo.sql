-- Counter-scoped shop logo storage path for PrintSetu profile.
-- Actual logo bytes remain in the existing private qr-print-files bucket.
alter table public.qr_print_stations
  add column if not exists shop_logo_path text;

notify pgrst, 'reload schema';
