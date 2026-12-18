-- Public admission PDFs are downloadable by website visitors; uploads remain Super Admin only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('admission-documents', 'admission-documents', true, 20971520, array['application/pdf'])
on conflict (id) do update
set name = excluded.name,
    public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create policy "admission_documents_super_admin_upload"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'admission-documents'
  and private.is_admin()
);

create policy "admission_documents_super_admin_update"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'admission-documents'
  and private.is_admin()
)
with check (
  bucket_id = 'admission-documents'
  and private.is_admin()
);

create policy "admission_documents_super_admin_delete"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'admission-documents'
  and private.is_admin()
);
