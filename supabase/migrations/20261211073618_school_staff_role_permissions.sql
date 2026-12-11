-- Give the role-permission table a row per school staff category. Existing
-- table policies remain unchanged: only administrators may write permissions.
alter table public.role_portal_module_permissions
  drop constraint if exists role_portal_module_permissions_role_check;

alter table public.role_portal_module_permissions
  add constraint role_portal_module_permissions_role_check
  check (role in (
    'STAFF', 'TEACHER', 'STUDENT', 'PRINCIPAL', 'IT_ADMINISTRATOR',
    'OFFICE_ADMIN', 'ADMINISTRATION', 'ACCOUNTANT', 'RECEPTIONIST',
    'LIBRARIAN', 'TRANSPORT_MANAGER'
  ));

notify pgrst, 'reload schema';
