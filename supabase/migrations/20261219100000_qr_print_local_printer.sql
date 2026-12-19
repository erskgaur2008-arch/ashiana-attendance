-- The printer is chosen on the PC that runs the print agent; admin only sees it.
alter table public.qr_print_stations add column if not exists printer_local boolean not null default false;
