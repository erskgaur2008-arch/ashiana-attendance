-- QR se Print: choose what happens to uploaded files after they are printed.
-- NOW = delete right after printing, DAYS_7 / DAYS_30 = delete after that many days
-- (reprint possible until then), KEEP = keep until an admin deletes the request.
-- Job rows and the activity log are always kept for the report.

alter table public.qr_print_settings
  add column if not exists file_retention text not null default 'DAYS_7'
  check (file_retention in ('NOW', 'DAYS_7', 'DAYS_30', 'KEEP'));

alter table public.qr_print_jobs
  add column if not exists file_deleted_at timestamptz;

create index if not exists qr_print_jobs_cleanup_idx
  on public.qr_print_jobs (printed_at)
  where status = 'PRINTED' and file_deleted_at is null;

alter table public.qr_print_events drop constraint if exists qr_print_events_event_check;
alter table public.qr_print_events add constraint qr_print_events_event_check
  check (event in ('UPLOADED', 'RELEASED', 'STARTED', 'PRINTED', 'FAILED', 'REPRINT', 'MARKED_PRINTED', 'DELETED', 'FILE_DELETED'));

notify pgrst, 'reload schema';
