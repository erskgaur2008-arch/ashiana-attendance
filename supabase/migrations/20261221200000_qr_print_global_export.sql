-- Global QR se Print settings: default customer file expiry + exported file name prefix/suffix.
alter table public.qr_print_settings
  add column if not exists default_expire_minutes integer,
  add column if not exists export_prefix text not null default '',
  add column if not exists export_suffix text not null default '';
alter table public.qr_print_settings drop constraint if exists qr_print_default_expire_chk;
alter table public.qr_print_settings add constraint qr_print_default_expire_chk
  check (default_expire_minutes is null or default_expire_minutes in (0, 60, 360, 1440, 10080));
