create table if not exists public.admission_leads (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana',
  guardian_name text not null check (length(btrim(guardian_name)) between 2 and 160),
  phone text not null check (length(btrim(phone)) between 5 and 40),
  email text check (email is null or length(email) <= 254),
  guardian_address text check (guardian_address is null or length(guardian_address) <= 500),
  child_name text check (child_name is null or length(child_name) <= 160),
  requested_class text check (requested_class is null or length(requested_class) <= 80),
  academic_session text check (academic_session is null or length(academic_session) <= 30),
  source_platform text not null default 'OTHER' check (source_platform in ('INSTAGRAM','FACEBOOK','META','WHATSAPP','PHONE','WALK_IN','REFERRAL','WEBSITE','OTHER')),
  source_campaign text check (source_campaign is null or length(source_campaign) <= 200),
  source_ad text check (source_ad is null or length(source_ad) <= 200),
  source_detail text check (source_detail is null or length(source_detail) <= 500),
  meta_lead_id text,
  meta_page_id text,
  meta_form_id text,
  meta_ad_id text,
  meta_adset_id text,
  meta_campaign_id text,
  status text not null default 'NEW' check (status in ('NEW','CONTACTED','FOLLOW_UP','VISIT_SCHEDULED','APPLIED','ADMITTED','NOT_INTERESTED','INVALID')),
  assigned_to text check (assigned_to is null or length(assigned_to) <= 254),
  next_follow_up_at timestamptz,
  inquiry_notes text check (inquiry_notes is null or length(inquiry_notes) <= 4000),
  created_by uuid,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (school_code, meta_lead_id)
);

create index if not exists admission_leads_school_status_created_idx
  on public.admission_leads (school_code, status, created_at desc);
create index if not exists admission_leads_school_follow_up_idx
  on public.admission_leads (school_code, next_follow_up_at)
  where next_follow_up_at is not null;
create index if not exists admission_leads_school_phone_idx
  on public.admission_leads (school_code, phone);

create table if not exists public.admission_lead_activities (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.admission_leads(id) on delete cascade,
  action text not null check (action in ('CREATED','UPDATED','NOTE')),
  details jsonb not null default '{}'::jsonb,
  actor_id uuid,
  actor_label text not null default 'System',
  created_at timestamptz not null default now(),
  check (jsonb_typeof(details) = 'object')
);
create index if not exists admission_lead_activities_lead_created_idx
  on public.admission_lead_activities (lead_id, created_at desc);

create table if not exists public.admission_meta_form_mappings (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana',
  meta_form_id text not null,
  source_platform text not null check (source_platform in ('INSTAGRAM','FACEBOOK')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (school_code, meta_form_id)
);

alter table public.role_portal_module_permissions
  drop constraint if exists role_portal_module_permissions_module_key_check;
alter table public.role_portal_module_permissions
  add constraint role_portal_module_permissions_module_key_check check (module_key in (
    'punch','history','students','communication','leave','profile','biometric','mentor','classmates','notice','attendance','report-card','fees','homework','timetable','calendar','id-card','event-photos','messages','tasks',
    'admin_student_portal','admin_report_cards','admin_exam_admit_cards','admin_students','admin_issue_certificate','admin_certificate_archive','admin_faculty','admin_staff_tasks','admin_role_permissions','admin_live_location','admin_student_attendance','admin_attendance_report','admin_analytics','admin_report','admin_working_days','admin_push_monitor','admin_attendance_rules','admin_leaves','admin_corrections','admin_fees_management','admin_transport','admin_school_settings','admin_communication','admin_parent_messages','admin_my_vcard','admin_event_gallery','admin_payroll','admin_admission_leads'
  ));

insert into public.role_portal_module_permissions (role, module_key, enabled)
select r, 'admin_admission_leads', false
from unnest(array['STAFF','TEACHER','PRINCIPAL','IT_ADMINISTRATOR','OFFICE_ADMIN','ADMINISTRATION','ACCOUNTANT','RECEPTIONIST','LIBRARIAN','TRANSPORT_MANAGER']) as roles(r)
on conflict (role, module_key) do nothing;

create or replace function private.has_admission_leads_access()
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_email text := lower(coalesce((select auth.jwt()->>'email'),''));
  v_role text;
begin
  if (select auth.uid()) is null or v_email = '' then return false; end if;
  if (select private.is_admin()) then return true; end if;

  select private.payroll_role_key(s.role) into v_role
  from public.staff s
  where lower(s.email) = v_email
    and upper(coalesce(s.status,'ACTIVE')) = 'ACTIVE'
  limit 1;

  return coalesce(v_role is not null and exists (
    select 1 from public.role_portal_module_permissions p
    where p.role = v_role
      and p.module_key = 'admin_admission_leads'
      and p.enabled = true
  ), false);
end;
$function$;
revoke all on function private.has_admission_leads_access() from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.has_admission_leads_access() to authenticated;

create or replace function private.set_admission_lead_audit_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor uuid := (select auth.uid());
  v_email text := nullif((select auth.jwt()->>'email'),'');
begin
  if tg_op = 'INSERT' then
    if v_actor is not null then new.created_by := v_actor; end if;
    new.updated_at := now();
    if v_email is not null then new.updated_by := v_email; end if;
  else
    new.created_by := old.created_by;
    new.created_at := old.created_at;
    new.updated_at := now();
    if v_email is not null then new.updated_by := v_email; end if;
  end if;
  return new;
end;
$function$;

create or replace function private.record_admission_lead_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_changes jsonb := '{}'::jsonb;
  v_actor_label text := coalesce(nullif((select auth.jwt()->>'email'),''),'Meta lead webhook');
begin
  if tg_op = 'INSERT' then
    insert into public.admission_lead_activities(lead_id,action,details,actor_id,actor_label)
    values(new.id,'CREATED',jsonb_build_object('source_platform',new.source_platform),auth.uid(),v_actor_label);
    return new;
  end if;
  if new.status is distinct from old.status then v_changes := v_changes || jsonb_build_object('status', jsonb_build_object('from',old.status,'to',new.status)); end if;
  if new.assigned_to is distinct from old.assigned_to then v_changes := v_changes || jsonb_build_object('assigned_to', jsonb_build_object('from',old.assigned_to,'to',new.assigned_to)); end if;
  if new.next_follow_up_at is distinct from old.next_follow_up_at then v_changes := v_changes || jsonb_build_object('next_follow_up_at', jsonb_build_object('from',old.next_follow_up_at,'to',new.next_follow_up_at)); end if;
  if new.inquiry_notes is distinct from old.inquiry_notes then v_changes := v_changes || jsonb_build_object('inquiry_notes','updated'); end if;
  if new.guardian_name is distinct from old.guardian_name then v_changes := v_changes || jsonb_build_object('guardian_name','updated'); end if;
  if new.phone is distinct from old.phone then v_changes := v_changes || jsonb_build_object('phone','updated'); end if;
  if new.email is distinct from old.email then v_changes := v_changes || jsonb_build_object('email','updated'); end if;
  if new.guardian_address is distinct from old.guardian_address then v_changes := v_changes || jsonb_build_object('guardian_address','updated'); end if;
  if new.child_name is distinct from old.child_name then v_changes := v_changes || jsonb_build_object('child_name','updated'); end if;
  if new.requested_class is distinct from old.requested_class then v_changes := v_changes || jsonb_build_object('requested_class','updated'); end if;
  if new.academic_session is distinct from old.academic_session then v_changes := v_changes || jsonb_build_object('academic_session','updated'); end if;
  if new.source_platform is distinct from old.source_platform then v_changes := v_changes || jsonb_build_object('source_platform','updated'); end if;
  if v_changes <> '{}'::jsonb then
    insert into public.admission_lead_activities(lead_id,action,details,actor_id,actor_label)
    values(new.id,'UPDATED',v_changes,auth.uid(),v_actor_label);
  end if;
  return new;
end;
$function$;

create or replace function private.set_admission_activity_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  new.actor_id := (select auth.uid());
  new.actor_label := coalesce(
    nullif((select auth.jwt()->>'email'),''),
    case when (select auth.role()) = 'service_role' then 'Meta lead webhook' else 'School user' end
  );
  new.created_at := now();
  return new;
end;
$function$;

drop trigger if exists admission_leads_set_audit_fields on public.admission_leads;
create trigger admission_leads_set_audit_fields before insert or update on public.admission_leads
for each row execute function private.set_admission_lead_audit_fields();
drop trigger if exists admission_leads_record_activity on public.admission_leads;
create trigger admission_leads_record_activity after insert or update on public.admission_leads
for each row execute function private.record_admission_lead_activity();
drop trigger if exists admission_lead_activities_set_actor on public.admission_lead_activities;
create trigger admission_lead_activities_set_actor before insert on public.admission_lead_activities
for each row execute function private.set_admission_activity_actor();
revoke all on function private.set_admission_lead_audit_fields() from public, anon, authenticated;
revoke all on function private.record_admission_lead_activity() from public, anon, authenticated;
revoke all on function private.set_admission_activity_actor() from public, anon, authenticated;

alter table public.admission_leads enable row level security;
alter table public.admission_lead_activities enable row level security;
alter table public.admission_meta_form_mappings enable row level security;
revoke all on public.admission_leads, public.admission_lead_activities, public.admission_meta_form_mappings from public, anon;
grant select, insert, update on public.admission_leads to authenticated;
grant select, insert on public.admission_lead_activities to authenticated;
grant select, insert, update, delete on public.admission_meta_form_mappings to authenticated;

drop policy if exists admission_leads_read on public.admission_leads;
create policy admission_leads_read on public.admission_leads for select to authenticated
  using (school_code = 'ashiana' and (select private.has_admission_leads_access()));
drop policy if exists admission_leads_insert on public.admission_leads;
create policy admission_leads_insert on public.admission_leads for insert to authenticated
  with check (school_code = 'ashiana' and (select private.has_admission_leads_access()));
drop policy if exists admission_leads_update on public.admission_leads;
create policy admission_leads_update on public.admission_leads for update to authenticated
  using (school_code = 'ashiana' and (select private.has_admission_leads_access()))
  with check (school_code = 'ashiana' and (select private.has_admission_leads_access()));

drop policy if exists admission_lead_activities_read on public.admission_lead_activities;
create policy admission_lead_activities_read on public.admission_lead_activities for select to authenticated
  using ((select private.has_admission_leads_access()));
drop policy if exists admission_lead_activities_note_insert on public.admission_lead_activities;
create policy admission_lead_activities_note_insert on public.admission_lead_activities for insert to authenticated
  with check (
    action = 'NOTE' and actor_id = (select auth.uid())
    and length(coalesce(details->>'note','')) between 1 and 2000
    and details ? 'note' and details - 'note' = '{}'::jsonb
    and exists (select 1 from public.admission_leads l where l.id = lead_id and l.school_code = 'ashiana')
    and (select private.has_admission_leads_access())
  );

drop policy if exists admission_meta_form_mappings_read on public.admission_meta_form_mappings;
create policy admission_meta_form_mappings_read on public.admission_meta_form_mappings for select to authenticated
  using (school_code = 'ashiana' and (select private.has_admission_leads_access()));
drop policy if exists admission_meta_form_mappings_write on public.admission_meta_form_mappings;
create policy admission_meta_form_mappings_write on public.admission_meta_form_mappings for all to authenticated
  using (school_code = 'ashiana' and (select private.has_admission_leads_access()))
  with check (school_code = 'ashiana' and (select private.has_admission_leads_access()));

notify pgrst, 'reload schema';
