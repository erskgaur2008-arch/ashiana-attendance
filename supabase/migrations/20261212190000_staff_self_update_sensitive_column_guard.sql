-- Prevent a staff account from changing its own authorization and identity fields.
-- The existing staff_self_update policy is intentionally retained for profile edits.
-- Admins and trusted service-role Edge Functions retain their existing workflows.

create or replace function private.guard_staff_self_update_sensitive_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Authenticated non-admin users may edit personal profile fields only.
  -- Service-role requests have no auth.uid(); Admins are checked against admin_users.
  if auth.uid() is not null and not private.is_admin() then
    if new.id is distinct from old.id
       or new.emp_id is distinct from old.emp_id
       or new.name is distinct from old.name
       or new.department is distinct from old.department
       or new.role is distinct from old.role
       or new.email is distinct from old.email
       or new.pin_hash is distinct from old.pin_hash
       or new.status is distinct from old.status
       or new.created_at is distinct from old.created_at
       or new.valid_thru is distinct from old.valid_thru then
      raise exception 'Staff may update personal profile fields only'
        using errcode = '42501';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function private.guard_staff_self_update_sensitive_columns() from public, anon, authenticated;

drop trigger if exists trg_guard_staff_self_update_sensitive_columns on public.staff;
create trigger trg_guard_staff_self_update_sensitive_columns
before update on public.staff
for each row
execute function private.guard_staff_self_update_sensitive_columns();
