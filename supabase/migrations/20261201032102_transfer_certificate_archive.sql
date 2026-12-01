-- Keep issued Transfer Certificates in a private bucket with an Admin-only
-- metadata archive. The PDF path is bound to the metadata row's UUID.

create table public.transfer_certificates (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana'
    check (school_code = 'ashiana'),
  student_id uuid references public.student_roster(id) on delete set null,
  admission_number text not null
    check (char_length(btrim(admission_number)) between 1 and 80),
  student_name text not null
    check (char_length(btrim(student_name)) between 1 and 200),
  certificate_serial_number text
    check (certificate_serial_number is null or char_length(btrim(certificate_serial_number)) <= 80),
  issue_date date not null,
  academic_session text
    check (academic_session is null or char_length(btrim(academic_session)) <= 32),
  pdf_path text not null unique,
  issued_by_email text not null
    check (char_length(btrim(issued_by_email)) between 3 and 320),
  created_at timestamptz not null default now(),
  constraint transfer_certificates_pdf_path_matches_id
    check (pdf_path = 'ashiana/' || id::text || '.pdf')
);

create index transfer_certificates_archive_idx
  on public.transfer_certificates (school_code, created_at desc, id asc);

create index transfer_certificates_student_id_idx
  on public.transfer_certificates (student_id);

alter table public.transfer_certificates enable row level security;
revoke all on table public.transfer_certificates from public, anon, authenticated;
grant select, insert on table public.transfer_certificates to authenticated;

drop policy if exists transfer_certificates_admin_select on public.transfer_certificates;
create policy transfer_certificates_admin_select
  on public.transfer_certificates
  for select to authenticated
  using (school_code = 'ashiana' and (select private.is_admin()));

drop policy if exists transfer_certificates_admin_insert on public.transfer_certificates;
create policy transfer_certificates_admin_insert
  on public.transfer_certificates
  for insert to authenticated
  with check (
    school_code = 'ashiana'
    and (select private.is_admin())
    and lower(issued_by_email) = lower(coalesce((select auth.jwt() ->> 'email'), ''))
    and (
      student_id is null
      or exists (
        select 1 from public.student_roster s
        where s.id = student_id and s.school_code = 'ashiana'
      )
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'transfer-certificates',
  'transfer-certificates',
  false,
  10485760,
  array['application/pdf']::text[]
)
on conflict (id) do update
set name = excluded.name,
    public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists transfer_certificates_storage_admin_select on storage.objects;
create policy transfer_certificates_storage_admin_select
  on storage.objects
  for select to authenticated
  using (bucket_id = 'transfer-certificates' and (select private.is_admin()));

drop policy if exists transfer_certificates_storage_admin_insert on storage.objects;
create policy transfer_certificates_storage_admin_insert
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'transfer-certificates'
    and (select private.is_admin())
    and name ~ '^ashiana/[0-9a-f-]{36}\.pdf$'
  );

-- Allows the issue flow to clean up an uploaded object if metadata insert fails.
-- No delete action is exposed in the certificate archive UI.
drop policy if exists transfer_certificates_storage_admin_delete on storage.objects;
create policy transfer_certificates_storage_admin_delete
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'transfer-certificates'
    and (select private.is_admin())
    and name ~ '^ashiana/[0-9a-f-]{36}\.pdf$'
    and not exists (
      select 1 from public.transfer_certificates c where c.pdf_path = name
    )
  );

notify pgrst, 'reload schema';
