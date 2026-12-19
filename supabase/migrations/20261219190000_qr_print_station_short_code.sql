-- Use a text column for the public 8-character counter code.
-- qr_print_stations.id is UUID; LIKE on UUID is not supported by PostgreSQL/PostgREST.
alter table public.qr_print_stations
  add column if not exists short_code text
  generated always as (left(id::text, 8)) stored;

create unique index if not exists qr_print_stations_short_code_uidx
  on public.qr_print_stations (short_code);

notify pgrst, 'reload schema';
