-- Persistent, admin-only branding and document settings for Ashiana examination admit cards.
create table if not exists public.school_admit_card_settings (
  school_code text primary key default 'ashiana' check (school_code = 'ashiana'),
  school_name text not null default 'Ashiana Public School',
  school_address text not null default 'Sector 46-A, Chandigarh',
  board_line text not null default '',
  affiliation_no text not null default '',
  school_code_display text not null default '',
  exam_title text not null default 'EXAMINATION ADMIT CARD',
  watermark text not null default 'ASHIANA PUBLIC SCHOOL',
  left_sign_label text not null default 'Class Teacher / Exam In-charge',
  right_sign_label text not null default 'Principal / Authorized Signatory',
  instructions jsonb not null default '["Report to the examination centre at the reporting time.","Carry this admit card on every examination day.","Bring permitted stationery only. Electronic devices are not allowed unless authorized.","Follow the invigilator instructions and maintain examination discipline.","Contact the school office if any detail is incorrect."]'::jsonb,
  principal_signature_path text,
  school_stamp_path text,
  updated_at timestamptz not null default now()
);

alter table public.school_admit_card_settings enable row level security;
grant select, insert, update, delete on public.school_admit_card_settings to authenticated;
drop policy if exists school_admit_card_settings_admin_select on public.school_admit_card_settings;
create policy school_admit_card_settings_admin_select on public.school_admit_card_settings
  for select to authenticated using (private.is_admin() and school_code = 'ashiana');
drop policy if exists school_admit_card_settings_admin_insert on public.school_admit_card_settings;
create policy school_admit_card_settings_admin_insert on public.school_admit_card_settings
  for insert to authenticated with check (private.is_admin() and school_code = 'ashiana');
drop policy if exists school_admit_card_settings_admin_update on public.school_admit_card_settings;
create policy school_admit_card_settings_admin_update on public.school_admit_card_settings
  for update to authenticated using (private.is_admin() and school_code = 'ashiana')
  with check (private.is_admin() and school_code = 'ashiana');
drop policy if exists school_admit_card_settings_admin_delete on public.school_admit_card_settings;
create policy school_admit_card_settings_admin_delete on public.school_admit_card_settings
  for delete to authenticated using (private.is_admin() and school_code = 'ashiana');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('school-admit-card-assets', 'school-admit-card-assets', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 2097152,
  allowed_mime_types = array['image/jpeg','image/png','image/webp'];

drop policy if exists school_admit_card_assets_admin_select on storage.objects;
create policy school_admit_card_assets_admin_select on storage.objects
  for select to authenticated using (
    bucket_id = 'school-admit-card-assets' and private.is_admin()
    and name like 'ashiana/admit-card/%'
  );
drop policy if exists school_admit_card_assets_admin_insert on storage.objects;
create policy school_admit_card_assets_admin_insert on storage.objects
  for insert to authenticated with check (
    bucket_id = 'school-admit-card-assets' and private.is_admin()
    and name like 'ashiana/admit-card/%'
  );
drop policy if exists school_admit_card_assets_admin_update on storage.objects;
create policy school_admit_card_assets_admin_update on storage.objects
  for update to authenticated using (
    bucket_id = 'school-admit-card-assets' and private.is_admin()
    and name like 'ashiana/admit-card/%'
  ) with check (
    bucket_id = 'school-admit-card-assets' and private.is_admin()
    and name like 'ashiana/admit-card/%'
  );
drop policy if exists school_admit_card_assets_admin_delete on storage.objects;
create policy school_admit_card_assets_admin_delete on storage.objects
  for delete to authenticated using (
    bucket_id = 'school-admit-card-assets' and private.is_admin()
    and name like 'ashiana/admit-card/%'
  );

comment on table public.school_admit_card_settings is
  'Administrator-managed branding and print settings for Ashiana examination admit cards. Does not contain student records.';
