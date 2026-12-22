-- Move default document expiry + export file name prefix/suffix from the shared
-- qr_print_settings row to per-counter columns on qr_print_stations, so each
-- counter has its own values instead of one shared across all counters.
alter table public.qr_print_stations
  add column if not exists default_expire_minutes integer,
  add column if not exists export_prefix text not null default '',
  add column if not exists export_suffix text not null default '';
alter table public.qr_print_stations drop constraint if exists qr_print_station_default_expire_chk;
alter table public.qr_print_stations add constraint qr_print_station_default_expire_chk
  check (default_expire_minutes is null or default_expire_minutes in (0, 60, 360, 1440, 10080));

-- Carry over any value an admin had already set shop-wide, as a starting point per counter.
update public.qr_print_stations s
set default_expire_minutes = g.default_expire_minutes,
    export_prefix = g.export_prefix,
    export_suffix = g.export_suffix
from public.qr_print_settings g
where g.id = true and (g.default_expire_minutes is not null or g.export_prefix <> '' or g.export_suffix <> '');

alter table public.qr_print_settings drop column if exists default_expire_minutes;
alter table public.qr_print_settings drop column if exists export_prefix;
alter table public.qr_print_settings drop column if exists export_suffix;
