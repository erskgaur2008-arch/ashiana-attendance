-- Allow administrators to remove an issued certificate and its private PDF.
-- The PDF is deleted through the Storage API before its archive row is removed.

grant delete on table public.transfer_certificates to authenticated;

drop policy if exists transfer_certificates_admin_delete
  on public.transfer_certificates;
create policy transfer_certificates_admin_delete
  on public.transfer_certificates
  for delete to authenticated
  using (school_code = 'ashiana' and (select private.is_admin()));

drop policy if exists transfer_certificates_storage_admin_delete_archived
  on storage.objects;
create policy transfer_certificates_storage_admin_delete_archived
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'transfer-certificates'
    and (select private.is_admin())
    and name ~ '^ashiana/[0-9a-f-]{36}\.pdf$'
    and exists (
      select 1
      from public.transfer_certificates c
      where c.pdf_path = name
        and c.school_code = 'ashiana'
    )
  );

notify pgrst, 'reload schema';
