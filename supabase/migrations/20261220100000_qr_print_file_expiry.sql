alter table public.qr_print_jobs add column if not exists expire_minutes integer;
alter table public.qr_print_jobs add column if not exists expires_at timestamptz;
create index if not exists qr_print_jobs_expires_at_idx on public.qr_print_jobs (expires_at) where file_deleted_at is null and expires_at is not null;
