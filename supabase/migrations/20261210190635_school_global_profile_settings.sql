-- Canonical school identity settings, shared throughout Ashiana Attendance.
create table if not exists public.school_profile_settings (
  school_code text primary key default 'ashiana' check (school_code = 'ashiana'),
  school_name text not null default 'Ashiana Public School',
  school_address text not null default 'Sector 46-A, Chandigarh',
  phone_number text not null default '',
  email_address text not null default '',
  tagline text not null default '',
  logo_path text,
  academic_session_id uuid references public.academic_sessions(id) on delete set null,
  updated_at timestamptz not null default now(),
  updated_by text
);
alter table public.school_profile_settings enable row level security;
grant select, insert, update, delete on public.school_profile_settings to authenticated;
grant select on public.school_profile_settings to anon, authenticated;
drop policy if exists school_profile_settings_admin_select on public.school_profile_settings;
drop policy if exists school_profile_settings_public_select on public.school_profile_settings;
create policy school_profile_settings_public_select on public.school_profile_settings
  for select to anon, authenticated using (school_code = 'ashiana');
drop policy if exists school_profile_settings_admin_insert on public.school_profile_settings;
create policy school_profile_settings_admin_insert on public.school_profile_settings
  for insert to authenticated with check (private.is_admin() and school_code = 'ashiana');
drop policy if exists school_profile_settings_admin_update on public.school_profile_settings;
create policy school_profile_settings_admin_update on public.school_profile_settings
  for update to authenticated using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');
drop policy if exists school_profile_settings_admin_delete on public.school_profile_settings;
create policy school_profile_settings_admin_delete on public.school_profile_settings
  for delete to authenticated using (private.is_admin() and school_code = 'ashiana');
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-profile-assets', 'school-profile-assets', true, 5242880, array['image/jpeg','image/png','image/webp','image/svg+xml'])
on conflict (id) do update set public = true, file_size_limit = 5242880,
  allowed_mime_types = array['image/jpeg','image/png','image/webp','image/svg+xml'];
drop policy if exists school_profile_assets_admin_select on storage.objects;
drop policy if exists school_profile_assets_admin_insert on storage.objects;
drop policy if exists school_profile_assets_admin_update on storage.objects;
drop policy if exists school_profile_assets_admin_delete on storage.objects;
create policy school_profile_assets_admin_select on storage.objects for select to authenticated
  using (bucket_id = 'school-profile-assets' and private.is_admin() and name like 'ashiana/profile/%');
create policy school_profile_assets_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'school-profile-assets' and private.is_admin() and name like 'ashiana/profile/%');
create policy school_profile_assets_admin_update on storage.objects for update to authenticated
  using (bucket_id = 'school-profile-assets' and private.is_admin() and name like 'ashiana/profile/%')
  with check (bucket_id = 'school-profile-assets' and private.is_admin() and name like 'ashiana/profile/%');
create policy school_profile_assets_admin_delete on storage.objects for delete to authenticated
  using (bucket_id = 'school-profile-assets' and private.is_admin() and name like 'ashiana/profile/%');
comment on table public.school_profile_settings is
  'Canonical administrator-managed school identity and active academic session for Ashiana Attendance.';
