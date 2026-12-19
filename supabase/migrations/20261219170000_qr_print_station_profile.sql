-- Optional shop identity details for each QR se Print station.
-- Values are nullable so existing counters continue to work unchanged.
alter table public.qr_print_stations
  add column if not exists shop_name text,
  add column if not exists shop_address text;

notify pgrst, 'reload schema';
