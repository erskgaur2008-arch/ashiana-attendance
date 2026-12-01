-- Keep a certificate's PDF immutable after it has been referenced by an
-- archive record. Orphaned uploads can still be cleaned up after insert errors.

drop policy if exists transfer_certificates_storage_admin_insert on storage.objects;
create policy transfer_certificates_storage_admin_insert
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'transfer-certificates'
    and (select private.is_admin())
    and name ~ '^ashiana/[0-9a-f-]{36}\.pdf$'
  );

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
