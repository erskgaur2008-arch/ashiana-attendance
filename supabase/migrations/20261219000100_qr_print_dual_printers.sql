-- Separate physical printers for monochrome and colour QR print jobs.
-- Existing selected_printer is retained for backwards compatibility with older agents/admin views.
alter table public.qr_print_stations
  add column if not exists selected_bw_printer text,
  add column if not exists selected_color_printer text;
