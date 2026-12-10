-- School logo is public branding; profile data is non-sensitive school contact information.
drop policy if exists school_profile_settings_admin_select on public.school_profile_settings;
drop policy if exists school_profile_settings_public_select on public.school_profile_settings;
create policy school_profile_settings_public_select on public.school_profile_settings
  for select to anon, authenticated using (school_code = 'ashiana');
grant select on public.school_profile_settings to anon, authenticated;
update storage.buckets set public = true where id = 'school-profile-assets';
