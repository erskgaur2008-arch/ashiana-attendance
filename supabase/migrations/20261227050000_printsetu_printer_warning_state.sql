-- Allow driver-reported low-consumable warnings to persist in PrintSetu telemetry.
-- Additive and data-preserving: retain all existing states and rows.
alter table public.qr_print_printer_status
  drop constraint if exists qr_print_printer_status_state_check;

alter table public.qr_print_printer_status
  add constraint qr_print_printer_status_state_check
  check (state in ('READY','PRINTING','WARNING','PAUSED','OFFLINE','ERROR','UNKNOWN'));

comment on column public.qr_print_printer_status.state is
  'WARNING means the printer is usable but has a driver-reported low consumable warning; it is never eligible for automatic load balancing.';
