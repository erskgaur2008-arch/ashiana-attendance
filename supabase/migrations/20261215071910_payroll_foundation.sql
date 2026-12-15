-- Payroll foundation. Existing staff, attendance and leave tables are read-only inputs.

create table if not exists public.payroll_settings (
  school_code text primary key default 'ashiana',
  jurisdiction_code text not null default 'IN-CH',
  currency_code char(3) not null default 'INR',
  proration_basis text check (proration_basis in ('scheduled_workdays','calendar_days')),
  absence_treatment text check (absence_treatment in ('unpaid','paid','manual_review')),
  salary_jump_threshold_bps integer check (salary_jump_threshold_bps between 1 and 100000),
  overtime_rate_paise_per_hour bigint check (overtime_rate_paise_per_hour >= 0),
  max_overtime_minutes_per_period integer check (max_overtime_minutes_per_period >= 0),
  rules_version integer not null default 1 check (rules_version > 0),
  updated_at timestamptz not null default now(),
  updated_by text
);
insert into public.payroll_settings (school_code) values ('ashiana') on conflict (school_code) do nothing;

create table if not exists public.payroll_components (
  id uuid primary key default gen_random_uuid(),
  school_code text not null default 'ashiana', code text not null, label text not null,
  kind text not null check (kind in ('earning','employee_deduction','employer_contribution')),
  calculation_method text not null check (calculation_method in ('fixed_monthly','percentage','statutory','overtime','late_deduction')),
  base_component_code text, statutory_code text,
  taxable boolean not null default false,
  included_in_statutory_wage boolean not null default false,
  prorate_on_unpaid_days boolean not null default true,
  active boolean not null default true,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
  unique (school_code,code),
  check (code ~ '^[A-Z][A-Z0-9_]{1,39}$'),
  check (calculation_method <> 'percentage' or base_component_code is not null),
  check (calculation_method <> 'statutory' or statutory_code is not null),
  check (calculation_method <> 'overtime' or kind='earning'),
  check (calculation_method <> 'late_deduction' or kind='employee_deduction')
);

create table if not exists public.payroll_salary_structures (
  id uuid primary key default gen_random_uuid(), school_code text not null default 'ashiana',
  name text not null, version integer not null default 1 check (version>0),
  effective_from date not null, effective_to date, active boolean not null default true,
  created_at timestamptz not null default now(), created_by text,
  unique (school_code,name,version), check (effective_to is null or effective_to>=effective_from)
);
create table if not exists public.payroll_salary_structure_items (
  id uuid primary key default gen_random_uuid(), school_code text not null default 'ashiana',
  structure_id uuid not null references public.payroll_salary_structures(id) on delete cascade,
  component_id uuid not null references public.payroll_components(id),
  amount_paise bigint not null default 0 check (amount_paise>=0),
  rate_bps integer check (rate_bps between 0 and 100000),
  created_at timestamptz not null default now(), unique (structure_id,component_id)
);
create table if not exists public.payroll_employee_profiles (
  staff_id text primary key references public.staff(id) on delete cascade,
  payroll_enabled boolean not null default false, employment_start date, employment_end date,
  bank_account_last4 text check (bank_account_last4 is null or bank_account_last4 ~ '^[0-9]{4}$'),
  bank_ifsc text, bank_details_verified_at timestamptz, bank_details_verified_by text,
  updated_at timestamptz not null default now(), updated_by text,
  check (employment_end is null or employment_start is null or employment_end>=employment_start)
);
create table if not exists public.payroll_employee_assignments (
  id uuid primary key default gen_random_uuid(), staff_id text not null references public.staff(id) on delete restrict,
  structure_id uuid not null references public.payroll_salary_structures(id) on delete restrict,
  effective_from date not null, effective_to date, approved_by text, approved_at timestamptz,
  created_at timestamptz not null default now(), created_by text,
  check (effective_to is null or effective_to>=effective_from)
);
create index if not exists payroll_employee_assignments_staff_dates_idx
  on public.payroll_employee_assignments(staff_id,effective_from,effective_to);

create table if not exists public.payroll_leave_treatments (
  leave_type_key text primary key,
  treatment text not null check (treatment in ('paid','unpaid','half_paid','manual_review')),
  updated_at timestamptz not null default now(), updated_by text
);
create table if not exists public.payroll_statutory_rules (
  id uuid primary key default gen_random_uuid(), school_code text not null default 'ashiana',
  jurisdiction_code text not null default 'IN-CH', statutory_code text not null,
  effective_from date not null, effective_to date,
  employee_rate_bps integer not null default 0 check (employee_rate_bps between 0 and 100000),
  employer_rate_bps integer not null default 0 check (employer_rate_bps between 0 and 100000),
  wage_ceiling_paise bigint check (wage_ceiling_paise is null or wage_ceiling_paise>=0),
  rounding_mode text not null default 'nearest_paise' check (rounding_mode in ('nearest_paise','floor_paise')),
  source_reference text not null default '', reviewed_by text, reviewed_at timestamptz,
  created_at timestamptz not null default now(), check (effective_to is null or effective_to>=effective_from)
);
create index if not exists payroll_statutory_rules_lookup_idx
  on public.payroll_statutory_rules(school_code,jurisdiction_code,statutory_code,effective_from desc);

create table if not exists public.payroll_overtime_entries (
  id uuid primary key default gen_random_uuid(), staff_id text not null references public.staff(id) on delete restrict,
  overtime_date date not null, minutes integer not null check (minutes between 1 and 1440),
  status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  reason text not null, approved_by text, approved_at timestamptz, reviewed_by text, reviewed_at timestamptz, review_note text,
  created_at timestamptz not null default now(), created_by text
);
create index if not exists payroll_overtime_staff_date_idx on public.payroll_overtime_entries(staff_id,overtime_date,status);
create table if not exists public.payroll_adjustments (
  id uuid primary key default gen_random_uuid(), staff_id text not null references public.staff(id) on delete restrict,
  component_id uuid not null references public.payroll_components(id) on delete restrict,
  effective_date date not null, amount_paise bigint not null check (amount_paise>0),
  reason text not null, status text not null default 'PENDING' check (status in ('PENDING','APPROVED','REJECTED')),
  reviewed_by text, reviewed_at timestamptz, review_note text, created_at timestamptz not null default now(), created_by text
);
create index if not exists payroll_adjustments_staff_date_idx on public.payroll_adjustments(staff_id,effective_date,status);

create table if not exists public.payroll_periods (
  id uuid primary key default gen_random_uuid(), school_code text not null default 'ashiana',
  period_start date not null, period_end date not null, pay_date date not null,
  created_at timestamptz not null default now(), created_by text,
  unique (school_code,period_start,period_end), check (period_end>=period_start)
);
create table if not exists public.payroll_runs (
  id uuid primary key default gen_random_uuid(), period_id uuid not null references public.payroll_periods(id) on delete restrict,
  revision integer not null check (revision>0),
  status text not null default 'DRAFT' check (status in ('DRAFT','CALCULATED','APPROVED','LOCKED')),
  settings_version integer, source_hash text, result_hash text, calculation_version text not null default 'payroll-v1',
  calculated_at timestamptz, calculated_by text, approved_at timestamptz, approved_by text,
  locked_at timestamptz, locked_by text, created_at timestamptz not null default now(), created_by text,
  unique (period_id,revision)
);
create table if not exists public.payroll_run_employees (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references public.payroll_runs(id) on delete cascade,
  staff_id text not null references public.staff(id) on delete restrict,
  staff_name_snapshot text not null, emp_id_snapshot text not null, department_snapshot text not null,
  structure_name_snapshot text, scheduled_units numeric(8,2) not null default 0,
  present_days integer not null default 0, paid_leave_units numeric(8,2) not null default 0,
  unpaid_leave_units numeric(8,2) not null default 0, absent_days integer not null default 0,
  late_days integer not null default 0, overtime_minutes integer not null default 0, potential_overtime_minutes integer not null default 0,
  gross_paise bigint not null default 0, employee_deductions_paise bigint not null default 0,
  employer_contributions_paise bigint not null default 0, net_paise bigint not null default 0,
  unique (run_id,staff_id)
);
create table if not exists public.payroll_run_lines (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references public.payroll_runs(id) on delete cascade,
  staff_id text not null references public.staff(id) on delete restrict,
  component_code text not null, component_label text not null,
  kind text not null check (kind in ('earning','employee_deduction','employer_contribution')),
  amount_paise bigint not null, calculation_basis jsonb not null default '{}'::jsonb, created_at timestamptz not null default now()
);
create index if not exists payroll_run_lines_run_staff_idx on public.payroll_run_lines(run_id,staff_id);
create table if not exists public.payroll_exceptions (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references public.payroll_runs(id) on delete cascade,
  staff_id text references public.staff(id) on delete restrict, exception_code text not null,
  severity text not null check (severity in ('warning','blocking')), message text not null,
  resolved_at timestamptz, resolved_by text, resolution_note text, created_at timestamptz not null default now()
);
create index if not exists payroll_exceptions_run_open_idx on public.payroll_exceptions(run_id,severity) where resolved_at is null;
create table if not exists public.payroll_approvals (
  id uuid primary key default gen_random_uuid(), run_id uuid not null references public.payroll_runs(id) on delete restrict,
  decision text not null check (decision in ('APPROVED','REJECTED')),
  reviewer_email text not null, note text not null default '', created_at timestamptz not null default now()
);
create table if not exists public.payroll_audit_events (
  id bigint generated always as identity primary key, action text not null, entity_type text not null,
  entity_id text, details jsonb not null default '{}'::jsonb, actor_id uuid, actor_email text not null default '',
  created_at timestamptz not null default now()
);
create table if not exists public.payroll_role_action_permissions (
  role text not null check (role in ('STAFF','TEACHER','PRINCIPAL','IT_ADMINISTRATOR','OFFICE_ADMIN','ADMINISTRATION','ACCOUNTANT','RECEPTIONIST','LIBRARIAN','TRANSPORT_MANAGER')),
  action_key text not null check (action_key in ('payroll_view','payroll_manage_settings','payroll_manage_salary','payroll_manage_overtime','payroll_calculate','payroll_resolve_exceptions','payroll_approve','payroll_lock','payroll_export')),
  enabled boolean not null default false, updated_by text, updated_at timestamptz not null default now(),
  primary key (role,action_key)
);
insert into public.payroll_role_action_permissions(role,action_key)
select r,a from unnest(array['STAFF','TEACHER','PRINCIPAL','IT_ADMINISTRATOR','OFFICE_ADMIN','ADMINISTRATION','ACCOUNTANT','RECEPTIONIST','LIBRARIAN','TRANSPORT_MANAGER']) r
cross join unnest(array['payroll_view','payroll_manage_settings','payroll_manage_salary','payroll_manage_overtime','payroll_calculate','payroll_resolve_exceptions','payroll_approve','payroll_lock','payroll_export']) a
on conflict do nothing;

alter table public.role_portal_module_permissions drop constraint if exists role_portal_module_permissions_module_key_check;
alter table public.role_portal_module_permissions add constraint role_portal_module_permissions_module_key_check check (module_key in (
  'punch','history','students','communication','leave','profile','biometric','mentor','classmates','notice','attendance','report-card','fees','homework','timetable','calendar','id-card','event-photos','messages','tasks',
  'admin_student_portal','admin_report_cards','admin_exam_admit_cards','admin_students','admin_issue_certificate','admin_certificate_archive','admin_faculty','admin_staff_tasks','admin_role_permissions','admin_live_location','admin_student_attendance','admin_attendance_report','admin_analytics','admin_report','admin_working_days','admin_push_monitor','admin_attendance_rules','admin_leaves','admin_corrections','admin_fees_management','admin_transport','admin_school_settings','admin_communication','admin_parent_messages','admin_my_vcard','admin_event_gallery','admin_payroll'
));
insert into public.role_portal_module_permissions(role,module_key,enabled)
select r,'admin_payroll',false from unnest(array['STAFF','TEACHER','PRINCIPAL','IT_ADMINISTRATOR','OFFICE_ADMIN','ADMINISTRATION','ACCOUNTANT','RECEPTIONIST','LIBRARIAN','TRANSPORT_MANAGER']) r
on conflict(role,module_key) do nothing;

create or replace function private.payroll_role_key(p_role text)
returns text language sql immutable set search_path = '' as $function$
  select case
    when lower(coalesce(p_role,'')) ~ '(teaching staff|teacher|tgt|pgt|prt|pre[ -]?primary|special educator|pet)' then 'TEACHER'
    when lower(coalesce(p_role,'')) ~ 'principal' then 'PRINCIPAL'
    when lower(coalesce(p_role,'')) ~ '(fee clerk|accountant|accounts clerk)' then 'ACCOUNTANT'
    when lower(coalesce(p_role,'')) ~ '((it|computer|systems?).*(administrator|admin)|(administrator|admin).*(it|computer|systems?)|^(it|computer support)$)' then 'IT_ADMINISTRATOR'
    when lower(coalesce(p_role,'')) ~ '(office admin|office administrator)|^(admin|clerk)$' then 'OFFICE_ADMIN'
    when lower(coalesce(p_role,'')) ~ 'administration' then 'ADMINISTRATION'
    when lower(coalesce(p_role,'')) ~ 'receptionist' then 'RECEPTIONIST'
    when lower(coalesce(p_role,'')) ~ 'librarian' then 'LIBRARIAN'
    when lower(coalesce(p_role,'')) ~ 'transport manager' then 'TRANSPORT_MANAGER'
    else 'STAFF' end;
$function$;

create or replace function private.has_payroll_action(p_action text)
returns boolean language plpgsql stable security definer set search_path = '' as $function$
declare v_email text:=lower(coalesce((select auth.jwt()->>'email'),'')); v_role text;
begin
  if (select auth.uid()) is null or v_email='' then return false; end if;
  if (select private.is_admin()) then return true; end if;
  select private.payroll_role_key(s.role) into v_role from public.staff s
  where lower(s.email)=v_email and upper(coalesce(s.status,'ACTIVE'))='ACTIVE' limit 1;
  if v_role is null then return false; end if;
  return exists(select 1 from public.role_portal_module_permissions p
    join public.payroll_role_action_permissions a on a.role=p.role
    where p.role=v_role and p.module_key='admin_payroll' and p.enabled
      and a.action_key=p_action and a.enabled
      and exists(select 1 from public.payroll_role_action_permissions v where v.role=p.role and v.action_key='payroll_view' and v.enabled));
end;
$function$;
revoke all on function private.payroll_role_key(text) from public,anon,authenticated;
revoke all on function private.has_payroll_action(text) from public,anon,authenticated;
grant usage on schema private to authenticated;
grant execute on function private.has_payroll_action(text) to authenticated;

do $rls$
declare v_table text;
begin
  foreach v_table in array array['payroll_settings','payroll_components','payroll_salary_structures','payroll_salary_structure_items','payroll_employee_profiles','payroll_employee_assignments','payroll_leave_treatments','payroll_statutory_rules','payroll_overtime_entries','payroll_adjustments','payroll_periods','payroll_runs','payroll_run_employees','payroll_run_lines','payroll_exceptions','payroll_approvals','payroll_audit_events','payroll_role_action_permissions'] loop
    execute format('alter table public.%I enable row level security',v_table);
    execute format('revoke all on public.%I from public,anon',v_table);
    execute format('grant select,insert,update,delete on public.%I to authenticated',v_table);
  end loop;
end
$rls$;

drop policy if exists payroll_settings_read on public.payroll_settings;
create policy payroll_settings_read on public.payroll_settings for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_settings_write on public.payroll_settings;
drop policy if exists payroll_settings_insert on public.payroll_settings;
create policy payroll_settings_insert on public.payroll_settings for insert to authenticated with check ((select private.has_payroll_action('payroll_manage_settings')));
drop policy if exists payroll_settings_update on public.payroll_settings;
create policy payroll_settings_update on public.payroll_settings for update to authenticated using ((select private.has_payroll_action('payroll_manage_settings'))) with check ((select private.has_payroll_action('payroll_manage_settings')));
drop policy if exists payroll_components_read on public.payroll_components;
create policy payroll_components_read on public.payroll_components for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_components_write on public.payroll_components;
create policy payroll_components_write on public.payroll_components for all to authenticated using ((select private.has_payroll_action('payroll_manage_settings'))) with check ((select private.has_payroll_action('payroll_manage_settings')));
drop policy if exists payroll_structures_read on public.payroll_salary_structures;
create policy payroll_structures_read on public.payroll_salary_structures for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_structures_write on public.payroll_salary_structures;
create policy payroll_structures_write on public.payroll_salary_structures for all to authenticated using ((select private.has_payroll_action('payroll_manage_salary'))) with check ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_structure_items_read on public.payroll_salary_structure_items;
create policy payroll_structure_items_read on public.payroll_salary_structure_items for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_structure_items_write on public.payroll_salary_structure_items;
create policy payroll_structure_items_write on public.payroll_salary_structure_items for all to authenticated using ((select private.has_payroll_action('payroll_manage_salary'))) with check ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_profiles_read on public.payroll_employee_profiles;
create policy payroll_profiles_read on public.payroll_employee_profiles for select to authenticated using ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_profiles_write on public.payroll_employee_profiles;
create policy payroll_profiles_write on public.payroll_employee_profiles for all to authenticated using ((select private.has_payroll_action('payroll_manage_salary'))) with check ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_assignments_read on public.payroll_employee_assignments;
create policy payroll_assignments_read on public.payroll_employee_assignments for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_assignments_write on public.payroll_employee_assignments;
drop policy if exists payroll_leave_treatments_read on public.payroll_leave_treatments;
create policy payroll_leave_treatments_read on public.payroll_leave_treatments for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_leave_treatments_write on public.payroll_leave_treatments;
create policy payroll_leave_treatments_write on public.payroll_leave_treatments for all to authenticated using ((select private.has_payroll_action('payroll_manage_settings'))) with check ((select private.has_payroll_action('payroll_manage_settings')));
drop policy if exists payroll_statutory_rules_read on public.payroll_statutory_rules;
create policy payroll_statutory_rules_read on public.payroll_statutory_rules for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_statutory_rules_write on public.payroll_statutory_rules;
create policy payroll_statutory_rules_write on public.payroll_statutory_rules for all to authenticated using ((select private.has_payroll_action('payroll_manage_settings'))) with check ((select private.has_payroll_action('payroll_manage_settings')));
drop policy if exists payroll_overtime_read on public.payroll_overtime_entries;
create policy payroll_overtime_read on public.payroll_overtime_entries for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_overtime_write on public.payroll_overtime_entries;
create policy payroll_overtime_write on public.payroll_overtime_entries for insert to authenticated with check ((select private.has_payroll_action('payroll_manage_overtime')));
drop policy if exists payroll_adjustments_read on public.payroll_adjustments;
create policy payroll_adjustments_read on public.payroll_adjustments for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_adjustments_write on public.payroll_adjustments;
create policy payroll_adjustments_write on public.payroll_adjustments for insert to authenticated with check ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_periods_read on public.payroll_periods;
create policy payroll_periods_read on public.payroll_periods for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_runs_read on public.payroll_runs;
create policy payroll_runs_read on public.payroll_runs for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_run_employees_read on public.payroll_run_employees;
create policy payroll_run_employees_read on public.payroll_run_employees for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_run_lines_read on public.payroll_run_lines;
create policy payroll_run_lines_read on public.payroll_run_lines for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_exceptions_read on public.payroll_exceptions;
create policy payroll_exceptions_read on public.payroll_exceptions for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_approvals_read on public.payroll_approvals;
create policy payroll_approvals_read on public.payroll_approvals for select to authenticated using ((select private.has_payroll_action('payroll_view')));
drop policy if exists payroll_audit_read on public.payroll_audit_events;
create policy payroll_audit_read on public.payroll_audit_events for select to authenticated using ((select private.has_payroll_action('payroll_manage_salary')));
drop policy if exists payroll_permissions_admin_read on public.payroll_role_action_permissions;
create policy payroll_permissions_admin_read on public.payroll_role_action_permissions for select to authenticated using ((select private.is_admin()));
drop policy if exists payroll_permissions_admin_write on public.payroll_role_action_permissions;
create policy payroll_permissions_admin_write on public.payroll_role_action_permissions for all to authenticated using ((select private.is_admin())) with check ((select private.is_admin()));

create or replace function private.payroll_audit(p_action text,p_entity_type text,p_entity_id text,p_details jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = '' as $function$
  insert into public.payroll_audit_events(action,entity_type,entity_id,details,actor_id,actor_email)
  values(p_action,p_entity_type,p_entity_id,coalesce(p_details,'{}'::jsonb),auth.uid(),coalesce(auth.jwt()->>'email',''));
$function$;
create or replace function private.payroll_audit_row()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare v_id text; v_old jsonb; v_new jsonb;
begin
  v_id:=coalesce(to_jsonb(new)->>'id',to_jsonb(new)->>'staff_id',to_jsonb(new)->>'school_code',to_jsonb(new)->>'code');
  if tg_op<>'INSERT' then v_old:=to_jsonb(old); end if;
  if tg_op<>'DELETE' then v_new:=to_jsonb(new); end if;
  insert into public.payroll_audit_events(action,entity_type,entity_id,details,actor_id,actor_email)
  values('row_'||lower(tg_op),tg_table_name,v_id,jsonb_build_object('before',v_old,'after',v_new),auth.uid(),coalesce(auth.jwt()->>'email',''));
  if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;

create or replace function private.payroll_bump_rules_version()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare v_actor text:=coalesce(auth.jwt()->>'email','system');
begin
  update public.payroll_settings set rules_version=rules_version+1,updated_at=now(),updated_by=v_actor where school_code='ashiana';
  if tg_op='DELETE' then return old; else return new; end if;
end;
$function$;
revoke all on function private.payroll_bump_rules_version() from public,anon,authenticated;

create or replace function private.payroll_increment_settings_version()
returns trigger language plpgsql set search_path = '' as $function$
begin
  new.rules_version:=old.rules_version+1;
  new.updated_at:=now();
  return new;
end;
$function$;
revoke all on function private.payroll_increment_settings_version() from public,anon,authenticated;
create trigger payroll_increment_settings_version before update on public.payroll_settings for each row execute function private.payroll_increment_settings_version();
revoke all on function private.payroll_audit(text,text,text,jsonb) from public,anon,authenticated;
revoke all on function private.payroll_audit_row() from public,anon,authenticated;

create trigger payroll_audit_row after insert or update or delete on public.payroll_settings for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_components for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_salary_structures for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_salary_structure_items for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_employee_profiles for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_employee_assignments for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_leave_treatments for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_statutory_rules for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_overtime_entries for each row execute function private.payroll_audit_row();
create trigger payroll_audit_row after insert or update or delete on public.payroll_adjustments for each row execute function private.payroll_audit_row();

create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_components for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_salary_structures for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_salary_structure_items for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_employee_profiles for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_employee_assignments for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_leave_treatments for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_statutory_rules for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_overtime_entries for each row execute function private.payroll_bump_rules_version();
create trigger payroll_bump_rules_version after insert or update or delete on public.payroll_adjustments for each row execute function private.payroll_bump_rules_version();

create or replace function private.payroll_source_hash(p_period_start date,p_period_end date)
returns text language sql stable set search_path = '' as $function$
  select md5(jsonb_build_object(
    'period',jsonb_build_array(p_period_start,p_period_end),
    'staff',(select coalesce(jsonb_agg(jsonb_build_array(s.id,s.emp_id,s.name,s.department,s.status) order by s.id),'[]'::jsonb)
      from public.staff s join public.payroll_employee_profiles p on p.staff_id=s.id and p.payroll_enabled
      where (p.employment_start is null or p.employment_start<=p_period_end) and (p.employment_end is null or p.employment_end>=p_period_start)),
    'punches',(select coalesce(jsonb_agg(to_jsonb(ap) order by ap.staff_id,ap.attendance_date,ap.type,ap.timestamp),'[]'::jsonb)
      from public.attendance_punches ap where ap.attendance_date between p_period_start and p_period_end),
    'absences',(select coalesce(jsonb_agg(to_jsonb(ar) order by ar.staff_id,ar.attendance_date),'[]'::jsonb)
      from public.staff_absence_records ar where ar.attendance_date between p_period_start and p_period_end),
    'leaves',(select coalesce(jsonb_agg(to_jsonb(lr) order by to_jsonb(lr)::text),'[]'::jsonb)
      from public.leave_requests lr where lr.from_date<=p_period_end and lr.to_date>=p_period_start),
    'corrections',(select coalesce(jsonb_agg(to_jsonb(cr) order by to_jsonb(cr)::text),'[]'::jsonb)
      from public.attendance_punch_correction_requests cr where cr.attendance_date between p_period_start and p_period_end),
    'calendars',(select coalesce(jsonb_agg(to_jsonb(c) order by c.month_key),'[]'::jsonb)
      from public.monthly_working_day_calendars c where c.month_key between date_trunc('month',p_period_start)::date and date_trunc('month',p_period_end)::date),
    'attendance_rules',(select to_jsonb(r) from public.staff_attendance_rules r where r.id='default'),
    'overtime',(select coalesce(jsonb_agg(to_jsonb(oe) order by to_jsonb(oe)::text),'[]'::jsonb)
      from public.payroll_overtime_entries oe where oe.overtime_date between p_period_start and p_period_end),
    'adjustments',(select coalesce(jsonb_agg(to_jsonb(pa) order by to_jsonb(pa)::text),'[]'::jsonb)
      from public.payroll_adjustments pa where pa.effective_date between p_period_start and p_period_end)
  )::text);
$function$;
revoke all on function private.payroll_source_hash(date,date) from public,anon,authenticated;

create or replace function private.payroll_create_run(p_period_start date,p_period_end date,p_pay_date date)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_period_id uuid; v_run_id uuid; v_revision integer; v_existing_pay_date date; v_email text:=coalesce(auth.jwt()->>'email','');
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_calculate') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  if p_period_start is null or p_period_end<p_period_start or p_pay_date is null then raise exception 'INVALID_PAYROLL_PERIOD'; end if;
  insert into public.payroll_periods(school_code,period_start,period_end,pay_date,created_by)
  values('ashiana',p_period_start,p_period_end,p_pay_date,v_email)
  on conflict(school_code,period_start,period_end) do nothing;
  select id,pay_date into v_period_id,v_existing_pay_date from public.payroll_periods
  where school_code='ashiana' and period_start=p_period_start and period_end=p_period_end for update;
  if v_existing_pay_date<>p_pay_date then raise exception 'PAY_DATE_MISMATCH_FOR_EXISTING_PERIOD'; end if;
  select coalesce(max(revision),0)+1 into v_revision from public.payroll_runs where period_id=v_period_id;
  insert into public.payroll_runs(period_id,revision,created_by) values(v_period_id,v_revision,v_email) returning id into v_run_id;
  perform private.payroll_audit('run_created','payroll_run',v_run_id::text,jsonb_build_object('period_start',p_period_start,'period_end',p_period_end,'revision',v_revision));
  return v_run_id;
end;
$function$;

create or replace function private.payroll_assign_structure(p_staff_id text,p_structure_id uuid,p_effective_from date)
returns uuid language plpgsql security definer set search_path = '' as $function$
declare v_assignment_id uuid; v_email text:=coalesce(auth.jwt()->>'email',''); v_employment_end date;
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_manage_salary') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  if coalesce(p_staff_id,'')='' or p_structure_id is null or p_effective_from is null then raise exception 'INVALID_SALARY_ASSIGNMENT'; end if;
  if not exists(select 1 from public.staff s where s.id=p_staff_id) then raise exception 'STAFF_MEMBER_NOT_FOUND'; end if;
  if not exists(select 1 from public.payroll_salary_structures st where st.id=p_structure_id and st.school_code='ashiana' and st.active
    and st.effective_from<=p_effective_from and coalesce(st.effective_to,'infinity'::date)>=p_effective_from) then raise exception 'SALARY_STRUCTURE_NOT_EFFECTIVE_ON_DATE'; end if;
  select employment_end into v_employment_end from public.payroll_employee_profiles where staff_id=p_staff_id for update;
  if v_employment_end is not null and p_effective_from>v_employment_end then raise exception 'SALARY_ASSIGNMENT_AFTER_EMPLOYMENT_END'; end if;
  if exists(select 1 from public.payroll_employee_assignments where staff_id=p_staff_id and effective_from>=p_effective_from) then
    raise exception 'EXISTING_ASSIGNMENT_STARTS_ON_OR_AFTER_DATE';
  end if;
  update public.payroll_employee_assignments set effective_to=p_effective_from-1
    where staff_id=p_staff_id and effective_from<p_effective_from and coalesce(effective_to,'infinity'::date)>=p_effective_from;
  insert into public.payroll_employee_profiles as current_profile(staff_id,payroll_enabled,employment_start,updated_at,updated_by)
    values(p_staff_id,true,p_effective_from,now(),v_email)
    on conflict(staff_id) do update set payroll_enabled=true,
      employment_start=coalesce(current_profile.employment_start,excluded.employment_start),updated_at=now(),updated_by=v_email;
  insert into public.payroll_employee_assignments(staff_id,structure_id,effective_from,approved_by,approved_at,created_by)
    values(p_staff_id,p_structure_id,p_effective_from,v_email,now(),v_email) returning id into v_assignment_id;
  return v_assignment_id;
end;
$function$;

create or replace function private.payroll_calculate_run(p_run_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  v_run public.payroll_runs%rowtype; v_period public.payroll_periods%rowtype; v_settings public.payroll_settings%rowtype;
  v_employee record; v_item record; v_adjustment record; v_rule public.payroll_statutory_rules%rowtype;
  v_units numeric(8,2); v_denom numeric(8,2); v_paid numeric(8,2); v_unpaid numeric(8,2);
  v_absent integer; v_present integer; v_late integer; v_overtime integer; v_potential_overtime integer; v_expected integer; v_missing integer;
  v_amount bigint; v_base bigint; v_gross bigint; v_deductions bigint; v_employer bigint; v_net bigint; v_blocking integer;
  v_applied_rate_bps integer; v_applied_wage_ceiling bigint; v_applied_wage_base bigint; v_source_hash text; v_result_hash text;
  v_start_time text; v_late_after text; v_schedule_end text; v_bad_timestamp integer; v_missing_attendance integer; v_email text:=coalesce(auth.jwt()->>'email','');
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_calculate') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found then raise exception 'PAYROLL_RUN_NOT_FOUND'; end if;
  if v_run.status in ('APPROVED','LOCKED') then raise exception 'APPROVED_OR_LOCKED_RUN_CANNOT_BE_RECALCULATED'; end if;
  select * into v_period from public.payroll_periods where id=v_run.period_id;
  select * into v_settings from public.payroll_settings where school_code='ashiana' for share;
  if v_settings.proration_basis is null or v_settings.absence_treatment is null then raise exception 'PAYROLL_SETUP_INCOMPLETE'; end if;
  v_source_hash:=private.payroll_source_hash(v_period.period_start,v_period.period_end);

  select rules->>'schoolScheduleStart',rules->>'lateAfter',rules->>'schoolScheduleEnd' into v_start_time,v_late_after,v_schedule_end
  from public.staff_attendance_rules where id='default';
  if coalesce(v_late_after,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then
    if coalesce(v_start_time,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then v_start_time:='07:40'; end if;
    v_late_after:=(v_start_time::time + interval '10 minutes')::text;
  end if;
  if coalesce(v_schedule_end,'') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$' then v_schedule_end:=null; end if;

  delete from public.payroll_run_lines where run_id=p_run_id;
  delete from public.payroll_exceptions where run_id=p_run_id;
  delete from public.payroll_run_employees where run_id=p_run_id;
  select count(*) into v_missing
  from generate_series(date_trunc('month',v_period.period_start)::date,date_trunc('month',v_period.period_end)::date,interval '1 month') m
  where not exists(select 1 from public.monthly_working_day_calendars c where c.month_key=m::date);
  if v_missing>0 then raise exception 'PAYROLL_WORKING_DAY_CALENDAR_MISSING'; end if;

  for v_employee in
    select s.id staff_id,s.emp_id,s.name,s.department,p.employment_start,p.employment_end,
      p.bank_account_last4,p.bank_ifsc,p.bank_details_verified_at,
      a.id assignment_id,a.structure_id,a.effective_from assignment_from,a.effective_to assignment_to,
      st.name structure_name,st.effective_from structure_from,st.effective_to structure_to,
      (select count(*) from public.payroll_employee_assignments aa where aa.staff_id=s.id
        and aa.effective_from<=v_period.period_end and coalesce(aa.effective_to,'infinity'::date)>=v_period.period_start) assignment_count
    from public.payroll_employee_profiles p join public.staff s on s.id=p.staff_id
    left join lateral (select ea.* from public.payroll_employee_assignments ea where ea.staff_id=s.id
      and ea.effective_from<=v_period.period_end and coalesce(ea.effective_to,'infinity'::date)>=v_period.period_start
      order by ea.effective_from desc limit 1) a on true
    left join public.payroll_salary_structures st on st.id=a.structure_id and st.active
    where p.payroll_enabled and (p.employment_start is null or p.employment_start<=v_period.period_end)
      and (p.employment_end is null or p.employment_end>=v_period.period_start)
      and (upper(coalesce(s.status,'ACTIVE'))='ACTIVE' or p.employment_end between v_period.period_start and v_period.period_end)
    order by s.emp_id
  loop
    if v_employee.assignment_count<>1 or v_employee.assignment_id is null then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,case when v_employee.assignment_count=0 then 'MISSING_SALARY_ASSIGNMENT' else 'OVERLAPPING_SALARY_ASSIGNMENTS' end,'blocking','Exactly one effective salary assignment is required for this pay period.');
      continue;
    end if;
    if v_employee.structure_name is null or v_employee.assignment_from>v_period.period_start
      or coalesce(v_employee.assignment_to,'infinity'::date)<v_period.period_end
      or v_employee.structure_from>v_period.period_start
      or coalesce(v_employee.structure_to,'infinity'::date)<v_period.period_end then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'SALARY_EFFECTIVE_DATE_REVIEW','blocking','The active salary assignment and structure must cover the entire pay period. Split-period salary changes require a separate approved calculation rule.');
      continue;
    end if;

    select count(*) into v_missing
    from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
    join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',d)::date
    where coalesce(c.calendar->(d::date)::text->>'status','')=''
      and (v_employee.employment_start is null or d::date>=v_employee.employment_start)
      and (v_employee.employment_end is null or d::date<=v_employee.employment_end);
    if v_missing>0 then raise exception 'PAYROLL_WORKING_DAY_CALENDAR_INCOMPLETE'; end if;

    select count(*) into v_expected from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
    join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',d)::date
    where coalesce(c.calendar->(d::date)::text->>'status','') in ('working','custom')
      and (v_employee.employment_start is null or d::date>=v_employee.employment_start)
      and (v_employee.employment_end is null or d::date<=v_employee.employment_end);
    select count(*) into v_present from (select distinct attendance_date from public.attendance_punches
      where staff_id=v_employee.staff_id and attendance_date between v_period.period_start and v_period.period_end and upper(type) in ('IN','OUT')) d;
    select count(*) into v_missing_attendance
    from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
    join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',d)::date
    where coalesce(c.calendar->(d::date)::text->>'status','') in ('working','custom')
      and (v_employee.employment_start is null or d::date>=v_employee.employment_start)
      and (v_employee.employment_end is null or d::date<=v_employee.employment_end)
      and not exists(select 1 from public.attendance_punches ap where ap.staff_id=v_employee.staff_id and ap.attendance_date=d::date and upper(ap.type) in ('IN','OUT'))
      and not exists(select 1 from public.staff_absence_records ar where ar.staff_id=v_employee.staff_id and ar.attendance_date=d::date)
      and not exists(select 1 from public.leave_requests lr where lr.staff_id=v_employee.staff_id and upper(coalesce(lr.status,''))='APPROVED' and lr.from_date<=d::date and lr.to_date>=d::date);
    if v_missing_attendance>0 then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'MISSING_ATTENDANCE_REVIEW','blocking',v_missing_attendance||' scheduled workday(s) have no punch, absence record, or approved leave. Reconcile attendance before approval.');
    end if;
    if exists(select 1 from public.attendance_punches ap
      where ap.staff_id=v_employee.staff_id and ap.attendance_date between v_period.period_start and v_period.period_end and upper(ap.type) in ('IN','OUT')
      group by ap.attendance_date having bool_or(upper(ap.type)='IN') is distinct from bool_or(upper(ap.type)='OUT')) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'INCOMPLETE_PUNCH_PAIR','blocking','At least one attendance date has an IN punch without an OUT punch, or the reverse. Review and correct attendance before approval.');
    end if;
    select count(*) into v_absent from public.staff_absence_records ar
      join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',ar.attendance_date)::date
      where ar.staff_id=v_employee.staff_id and ar.attendance_date between v_period.period_start and v_period.period_end
        and coalesce(c.calendar->ar.attendance_date::text->>'status','') in ('working','custom')
        and not exists(select 1 from public.attendance_punches ap where ap.staff_id=ar.staff_id and ap.attendance_date=ar.attendance_date)
        and not exists(select 1 from public.leave_requests lr where lr.staff_id=ar.staff_id and upper(coalesce(lr.status,''))='APPROVED' and lr.from_date<=ar.attendance_date and lr.to_date>=ar.attendance_date);

    select count(*) into v_bad_timestamp from public.attendance_punches
      where staff_id=v_employee.staff_id and attendance_date between v_period.period_start and v_period.period_end
        and upper(type) in ('IN','OUT') and (timestamp is null or timestamp !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$');
    if v_bad_timestamp>0 then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'INVALID_PUNCH_TIMESTAMP','blocking','One or more punch timestamps cannot be used for late-mark review.');
    end if;
    select count(*) into v_late from (
      select attendance_date from public.attendance_punches
      where staff_id=v_employee.staff_id and attendance_date between v_period.period_start and v_period.period_end
        and upper(type)='IN' and timestamp ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
      group by attendance_date
      having min(((timestamp::timestamptz at time zone 'Asia/Kolkata')::time)) > v_late_after::time
    ) late_dates;
    select coalesce(sum(minutes),0)::integer into v_overtime from public.payroll_overtime_entries
      where staff_id=v_employee.staff_id and overtime_date between v_period.period_start and v_period.period_end and status='APPROVED';
    v_potential_overtime:=0;
    if v_schedule_end is not null then
      select coalesce(sum(greatest(0,floor(extract(epoch from (local_end::time-v_schedule_end::time))/60)::integer)),0)::integer into v_potential_overtime
      from (select attendance_date,max(timestamp::timestamptz at time zone 'Asia/Kolkata') local_end
        from public.attendance_punches where staff_id=v_employee.staff_id and attendance_date between v_period.period_start and v_period.period_end
          and upper(type)='OUT' and timestamp ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]+)?(Z|[+-][0-9]{2}:[0-9]{2})$'
        group by attendance_date) outs where local_end::time>v_schedule_end::time;
      if v_potential_overtime>0 then
        insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
        values(p_run_id,v_employee.staff_id,'POTENTIAL_OVERTIME_REVIEW','warning',v_potential_overtime||' minutes of punch-out time appear after the configured shift end. Review and submit approved overtime separately before it is paid.');
      end if;
    end if;
    if v_settings.max_overtime_minutes_per_period is not null and v_overtime>v_settings.max_overtime_minutes_per_period then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'EXCESS_OVERTIME_REVIEW','blocking','Approved overtime exceeds the configured period limit. Review and resolve before approval.');
    end if;
    select coalesce(sum(case when t.treatment='paid' then 1 when t.treatment='half_paid' then .5 else 0 end),0),
      coalesce(sum(case when t.treatment='unpaid' then 1 when t.treatment='half_paid' then .5 else 0 end),0)
      into v_paid,v_unpaid
    from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
    join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',d)::date
    join public.leave_requests l on l.staff_id=v_employee.staff_id and upper(coalesce(l.status,''))='APPROVED' and l.from_date<=d::date and l.to_date>=d::date
    join public.payroll_leave_treatments t on t.leave_type_key=lower(trim(l.type))
    where coalesce(c.calendar->(d::date)::text->>'status','') in ('working','custom');

    if exists(select 1 from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
      join public.monthly_working_day_calendars c on c.month_key=date_trunc('month',d)::date
      join public.leave_requests l on l.staff_id=v_employee.staff_id and upper(coalesce(l.status,''))='APPROVED' and l.from_date<=d::date and l.to_date>=d::date
      join public.payroll_leave_treatments t on t.leave_type_key=lower(trim(l.type))
      where coalesce(c.calendar->(d::date)::text->>'status','') in ('working','custom') and t.treatment='manual_review') then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'LEAVE_REVIEW_REQUIRED','blocking','An approved leave has a treatment set to manual review. Resolve its treatment before approval.');
    end if;
    if exists(select 1 from generate_series(v_period.period_start,v_period.period_end,interval '1 day') d
      join public.leave_requests l on l.staff_id=v_employee.staff_id and upper(coalesce(l.status,''))='APPROVED' and l.from_date<=d::date and l.to_date>=d::date
      group by d::date having count(*)>1) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'OVERLAPPING_APPROVED_LEAVE','blocking','Multiple approved leave requests cover at least one day. Review the overlap before approval.');
    end if;

    if exists(select 1 from public.leave_requests l where l.staff_id=v_employee.staff_id and upper(coalesce(l.status,''))='APPROVED'
      and l.from_date<=v_period.period_end and l.to_date>=v_period.period_start
      and not exists(select 1 from public.payroll_leave_treatments t where t.leave_type_key=lower(trim(l.type)))) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'UNMAPPED_APPROVED_LEAVE','blocking','An approved leave type has no payroll treatment mapping.');
    end if;
    if exists(select 1 from public.attendance_punch_correction_requests cr where cr.staff_id=v_employee.staff_id
      and cr.attendance_date between v_period.period_start and v_period.period_end and cr.status='APPROVED') then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'APPROVED_CORRECTION_REVIEW','blocking','Correction approvals are audit notes and do not change punches; reconcile attendance before approval.');
    end if;
    if v_employee.bank_details_verified_at is null or coalesce(v_employee.bank_account_last4,'')='' or coalesce(v_employee.bank_ifsc,'')='' then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'MISSING_BANK_DETAILS','warning','Bank details are not verified; payment export must not include this employee.');
    end if;

    v_denom:=case when v_settings.proration_basis='scheduled_workdays' then v_expected::numeric else
      greatest(0,(least(v_period.period_end,coalesce(v_employee.employment_end,v_period.period_end))
        -greatest(v_period.period_start,coalesce(v_employee.employment_start,v_period.period_start))+1))::numeric end;
    v_units:=greatest(0,v_denom-v_unpaid-case when v_settings.absence_treatment='unpaid' then v_absent else 0 end);
    if v_settings.absence_treatment='manual_review' and v_absent>0 then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'ABSENCE_REVIEW_REQUIRED','blocking','The configured absence treatment requires manual resolution.');
    end if;
    if v_denom=0 then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'ZERO_PAYABLE_DENOMINATOR','blocking','No payable denominator exists in this period.');
      v_denom:=1; v_units:=0;
    end if;
    insert into public.payroll_run_employees(run_id,staff_id,staff_name_snapshot,emp_id_snapshot,department_snapshot,structure_name_snapshot,scheduled_units,present_days,paid_leave_units,unpaid_leave_units,absent_days,late_days,overtime_minutes,potential_overtime_minutes)
    values(p_run_id,v_employee.staff_id,coalesce(v_employee.name,''),coalesce(v_employee.emp_id,''),coalesce(v_employee.department,''),v_employee.structure_name,v_expected,v_present,v_paid,v_unpaid,v_absent,v_late,v_overtime,v_potential_overtime);
    if not exists(select 1 from public.payroll_salary_structure_items si join public.payroll_components c on c.id=si.component_id and c.active where si.structure_id=v_employee.structure_id) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'EMPTY_SALARY_STRUCTURE','blocking','The assigned salary structure has no active components. Add reviewed salary lines before approval.');
    end if;
    if exists(select 1 from public.payroll_adjustments a where a.staff_id=v_employee.staff_id and a.effective_date between v_period.period_start and v_period.period_end and a.status='PENDING') then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'PENDING_ADJUSTMENT_REVIEW','blocking','A one-time bonus, deduction, loan repayment, or penalty is pending approval for this period.');
    end if;
    if exists(select 1 from public.payroll_adjustments a join public.payroll_components c on c.id=a.component_id
      where a.staff_id=v_employee.staff_id and a.effective_date between v_period.period_start and v_period.period_end and a.status='APPROVED'
        and (c.school_code<>'ashiana' or c.active is false or c.calculation_method<>'fixed_monthly' or c.kind not in ('earning','employee_deduction'))) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'INVALID_APPROVED_ADJUSTMENT','blocking','An approved one-time adjustment uses an inactive or unsupported component.');
    end if;
    for v_adjustment in select a.id,a.effective_date,a.amount_paise,a.reason,c.code,c.label,c.kind
      from public.payroll_adjustments a join public.payroll_components c on c.id=a.component_id and c.school_code='ashiana' and c.active
        and c.calculation_method='fixed_monthly' and c.kind in ('earning','employee_deduction')
      where a.staff_id=v_employee.staff_id and a.effective_date between v_period.period_start and v_period.period_end and a.status='APPROVED'
      order by a.effective_date,a.id
    loop
      insert into public.payroll_run_lines(run_id,staff_id,component_code,component_label,kind,amount_paise,calculation_basis)
      values(p_run_id,v_employee.staff_id,v_adjustment.code,v_adjustment.label,v_adjustment.kind,v_adjustment.amount_paise,
        jsonb_build_object('method','manual_adjustment','adjustment_id',v_adjustment.id,'effective_date',v_adjustment.effective_date,'reason',v_adjustment.reason));
    end loop;

    for v_item in select c.code,c.label,c.kind,c.calculation_method,c.base_component_code,c.statutory_code,c.included_in_statutory_wage,c.prorate_on_unpaid_days,si.amount_paise,si.rate_bps
      from public.payroll_salary_structure_items si join public.payroll_components c on c.id=si.component_id and c.active
      where si.structure_id=v_employee.structure_id
      order by case c.calculation_method when 'fixed_monthly' then 1 when 'percentage' then 2 when 'overtime' then 3 when 'late_deduction' then 4 else 5 end,
        case c.kind when 'earning' then 1 when 'employer_contribution' then 2 else 3 end,c.code
    loop
      v_amount:=0;
      v_applied_rate_bps:=null;
      v_applied_wage_ceiling:=null;
      v_applied_wage_base:=null;
      if v_item.calculation_method='fixed_monthly' then
        v_amount:=case when v_item.prorate_on_unpaid_days then round(v_item.amount_paise*v_units/v_denom)::bigint else v_item.amount_paise end;
      elsif v_item.calculation_method='percentage' then
        select coalesce(sum(amount_paise),0) into v_base from public.payroll_run_lines
          where run_id=p_run_id and staff_id=v_employee.staff_id and component_code=v_item.base_component_code and kind='earning';
        v_amount:=round(v_base*coalesce(v_item.rate_bps,0)/10000.0)::bigint;
      elsif v_item.calculation_method='overtime' then
        if v_settings.overtime_rate_paise_per_hour is null and v_overtime>0 then
          insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
          values(p_run_id,v_employee.staff_id,'OVERTIME_RATE_MISSING','blocking','Approved overtime exists but no hourly rate is configured.');
        else v_amount:=round(v_overtime*coalesce(v_settings.overtime_rate_paise_per_hour,0)/60.0)::bigint; end if;
      elsif v_item.calculation_method='late_deduction' then
        v_amount:=v_late*v_item.amount_paise;
      elsif v_item.calculation_method='statutory' then
        select * into v_rule from public.payroll_statutory_rules r where r.school_code='ashiana'
          and r.jurisdiction_code=v_settings.jurisdiction_code and r.statutory_code=v_item.statutory_code
          and r.effective_from<=v_period.period_start and coalesce(r.effective_to,'infinity'::date)>=v_period.period_end
          and r.reviewed_at is not null order by r.effective_from desc limit 1;
        if not found then
          insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
          values(p_run_id,v_employee.staff_id,'STATUTORY_RULE_MISSING','blocking','No reviewed effective statutory rule exists for '||v_item.code||'.');
        else
          select coalesce(sum(l.amount_paise),0) into v_base from public.payroll_run_lines l
            join public.payroll_components c on c.code=l.component_code and c.included_in_statutory_wage
            where l.run_id=p_run_id and l.staff_id=v_employee.staff_id and l.kind='earning';
          v_applied_rate_bps:=case when v_item.kind='employer_contribution' then v_rule.employer_rate_bps else v_rule.employee_rate_bps end;
          v_applied_wage_ceiling:=v_rule.wage_ceiling_paise;
          if v_rule.wage_ceiling_paise is not null then v_base:=least(v_base,v_rule.wage_ceiling_paise); end if;
          v_applied_wage_base:=v_base;
          v_amount:=case when v_rule.rounding_mode='floor_paise' then floor(v_base*v_applied_rate_bps/10000.0)::bigint
            else round(v_base*v_applied_rate_bps/10000.0)::bigint end;
        end if;
      end if;
      if v_item.kind='employee_deduction' and v_amount>0 then
        select coalesce(sum(amount_paise),0) into v_base from public.payroll_run_lines where run_id=p_run_id and staff_id=v_employee.staff_id and kind='earning';
        if v_amount>v_base then
          insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
          values(p_run_id,v_employee.staff_id,'DEDUCTION_EXCEEDS_EARNINGS','blocking','A configured deduction exceeds this employee’s gross earnings.');
        end if;
      end if;
      insert into public.payroll_run_lines(run_id,staff_id,component_code,component_label,kind,amount_paise,calculation_basis)
      values(p_run_id,v_employee.staff_id,v_item.code,v_item.label,v_item.kind,v_amount,jsonb_build_object('method',v_item.calculation_method,'proration_basis',v_settings.proration_basis,'units',v_units,'denominator',v_denom,'rate_bps',v_item.rate_bps,'statutory_code',v_item.statutory_code,'applied_rate_bps',v_applied_rate_bps,'statutory_wage_base_paise',v_applied_wage_base,'wage_ceiling_paise',v_applied_wage_ceiling));
    end loop;
    select coalesce(sum(amount_paise) filter(where kind='earning'),0),coalesce(sum(amount_paise) filter(where kind='employee_deduction'),0),coalesce(sum(amount_paise) filter(where kind='employer_contribution'),0)
      into v_gross,v_deductions,v_employer from public.payroll_run_lines where run_id=p_run_id and staff_id=v_employee.staff_id;
    v_net:=v_gross-v_deductions;
    update public.payroll_run_employees set gross_paise=v_gross,employee_deductions_paise=v_deductions,employer_contributions_paise=v_employer,net_paise=v_net where run_id=p_run_id and staff_id=v_employee.staff_id;
    if v_net<0 then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'NEGATIVE_NET_PAY','blocking','Net pay is negative. Resolve component inputs before approval.');
    end if;
    if v_settings.salary_jump_threshold_bps is not null and exists(
      select 1 from public.payroll_run_employees prior join public.payroll_runs pr on pr.id=prior.run_id and pr.status='LOCKED'
      join public.payroll_periods pp on pp.id=pr.period_id where prior.staff_id=v_employee.staff_id and pp.period_end<v_period.period_start
      and prior.gross_paise>0 and v_gross::numeric*10000>prior.gross_paise::numeric*(10000+v_settings.salary_jump_threshold_bps)) then
      insert into public.payroll_exceptions(run_id,staff_id,exception_code,severity,message)
      values(p_run_id,v_employee.staff_id,'SALARY_JUMP_REVIEW','warning','Gross pay exceeds the configured threshold compared with a prior locked run.');
    end if;
  end loop;
  if not exists(select 1 from public.payroll_employee_profiles p join public.staff s on s.id=p.staff_id
    where p.payroll_enabled and (p.employment_start is null or p.employment_start<=v_period.period_end)
      and (p.employment_end is null or p.employment_end>=v_period.period_start)
      and (upper(coalesce(s.status,'ACTIVE'))='ACTIVE' or p.employment_end between v_period.period_start and v_period.period_end)) then
    insert into public.payroll_exceptions(run_id,exception_code,severity,message)
    values(p_run_id,'NO_PAYROLL_ELIGIBLE_EMPLOYEES','blocking','No payroll-enabled employees are eligible in this period. Set up an employee payroll profile and recalculate.');
  end if;
  if v_source_hash is distinct from private.payroll_source_hash(v_period.period_start,v_period.period_end) then
    raise exception 'PAYROLL_INPUTS_CHANGED_RETRY_CALCULATION';
  end if;
  select count(*) into v_blocking from public.payroll_exceptions where run_id=p_run_id and severity='blocking' and resolved_at is null;
  update public.payroll_runs set status='CALCULATED',settings_version=v_settings.rules_version,calculated_at=now(),calculated_by=v_email,
    source_hash=v_source_hash,result_hash=md5((jsonb_build_object(
      'settings_version',v_settings.rules_version,
      'employees',(select coalesce(jsonb_agg(jsonb_build_object('staff_id',e.staff_id,'gross',e.gross_paise,'deductions',e.employee_deductions_paise,'employer',e.employer_contributions_paise,'net',e.net_paise,'scheduled',e.scheduled_units,'present',e.present_days,'paid_leave',e.paid_leave_units,'unpaid_leave',e.unpaid_leave_units,'absence',e.absent_days,'late',e.late_days,'overtime',e.overtime_minutes,'potential_overtime',e.potential_overtime_minutes) order by e.staff_id),'[]'::jsonb) from public.payroll_run_employees e where e.run_id=p_run_id),
      'lines',(select coalesce(jsonb_agg(jsonb_build_object('staff_id',l.staff_id,'code',l.component_code,'kind',l.kind,'amount',l.amount_paise,'basis',l.calculation_basis) order by l.staff_id,l.component_code,l.id),'[]'::jsonb) from public.payroll_run_lines l where l.run_id=p_run_id),
      'exceptions',(select coalesce(jsonb_agg(jsonb_build_object('staff_id',x.staff_id,'code',x.exception_code,'severity',x.severity,'message',x.message) order by x.staff_id,x.exception_code),'[]'::jsonb) from public.payroll_exceptions x where x.run_id=p_run_id)
    ))::text) where id=p_run_id returning result_hash into v_result_hash;
  perform private.payroll_audit('run_calculated','payroll_run',p_run_id::text,jsonb_build_object('blocking_exceptions',v_blocking,'rules_version',v_settings.rules_version,'source_hash',v_source_hash,'result_hash',v_result_hash));
  return jsonb_build_object('run_id',p_run_id,'status','CALCULATED','blocking_exceptions',v_blocking);
end;
$function$;

create or replace function private.payroll_resolve_exception(p_exception_id uuid,p_note text)
returns void language plpgsql security definer set search_path = '' as $function$
declare v_run_status text; v_exception_code text;
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_resolve_exceptions') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  if length(trim(coalesce(p_note,'')))<5 then raise exception 'RESOLUTION_NOTE_REQUIRED'; end if;
  select r.status,e.exception_code into v_run_status,v_exception_code from public.payroll_exceptions e join public.payroll_runs r on r.id=e.run_id where e.id=p_exception_id;
  if v_run_status is distinct from 'CALCULATED' then raise exception 'PAYROLL_EXCEPTION_NOT_IN_CALCULATED_RUN'; end if;
  if v_exception_code not in ('MISSING_ATTENDANCE_REVIEW','INCOMPLETE_PUNCH_PAIR','INVALID_PUNCH_TIMESTAMP','APPROVED_CORRECTION_REVIEW','ABSENCE_REVIEW_REQUIRED','LEAVE_REVIEW_REQUIRED','EXCESS_OVERTIME_REVIEW','MISSING_BANK_DETAILS','SALARY_JUMP_REVIEW','POTENTIAL_OVERTIME_REVIEW') then
    raise exception 'PAYROLL_EXCEPTION_REQUIRES_SOURCE_CORRECTION_AND_RECALCULATION';
  end if;
  update public.payroll_exceptions set resolved_at=now(),resolved_by=coalesce(auth.jwt()->>'email',''),resolution_note=trim(p_note)
  where id=p_exception_id and resolved_at is null;
  if not found then raise exception 'OPEN_PAYROLL_EXCEPTION_NOT_FOUND'; end if;
  perform private.payroll_audit('exception_resolved','payroll_exception',p_exception_id::text,jsonb_build_object('note',trim(p_note)));
end;
$function$;

create or replace function private.payroll_approve_run(p_run_id uuid,p_note text default '')
returns void language plpgsql security definer set search_path = '' as $function$
declare v_run public.payroll_runs%rowtype; v_period public.payroll_periods%rowtype; v_rules_version integer;
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_approve') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'CALCULATED' then raise exception 'PAYROLL_RUN_NOT_READY_FOR_APPROVAL'; end if;
  select * into v_period from public.payroll_periods where id=v_run.period_id;
  select rules_version into v_rules_version from public.payroll_settings where school_code='ashiana' for share;
  if v_run.settings_version is distinct from v_rules_version or v_run.source_hash is distinct from private.payroll_source_hash(v_period.period_start,v_period.period_end) then
    raise exception 'PAYROLL_INPUTS_CHANGED_RECALCULATE';
  end if;
  if exists(select 1 from public.payroll_exceptions where run_id=p_run_id and severity='blocking' and resolved_at is null) then raise exception 'PAYROLL_BLOCKING_EXCEPTIONS_REMAIN'; end if;
  insert into public.payroll_approvals(run_id,decision,reviewer_email,note)
  values(p_run_id,'APPROVED',coalesce(auth.jwt()->>'email',''),coalesce(p_note,''));
  update public.payroll_runs set status='APPROVED',approved_at=now(),approved_by=coalesce(auth.jwt()->>'email','') where id=p_run_id;
  perform private.payroll_audit('run_approved','payroll_run',p_run_id::text,jsonb_build_object('note',coalesce(p_note,'')));
end;
$function$;

create or replace function private.payroll_lock_run(p_run_id uuid)
returns void language plpgsql security definer set search_path = '' as $function$
declare v_run public.payroll_runs%rowtype; v_period public.payroll_periods%rowtype; v_rules_version integer; v_email text:=coalesce(auth.jwt()->>'email','');
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_lock') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  select * into v_run from public.payroll_runs where id=p_run_id for update;
  if not found or v_run.status<>'APPROVED' then raise exception 'APPROVED_PAYROLL_RUN_REQUIRED'; end if;
  select * into v_period from public.payroll_periods where id=v_run.period_id;
  select rules_version into v_rules_version from public.payroll_settings where school_code='ashiana' for share;
  if v_run.settings_version is distinct from v_rules_version or v_run.source_hash is distinct from private.payroll_source_hash(v_period.period_start,v_period.period_end) then
    raise exception 'PAYROLL_INPUTS_CHANGED_RECALCULATE';
  end if;
  if lower(coalesce(v_run.approved_by,''))=lower(v_email) then raise exception 'SEPARATION_OF_DUTIES_REQUIRED'; end if;
  if exists(select 1 from public.payroll_exceptions where run_id=p_run_id and severity='blocking' and resolved_at is null) then raise exception 'PAYROLL_BLOCKING_EXCEPTIONS_REMAIN'; end if;
  update public.payroll_runs set status='LOCKED',locked_at=now(),locked_by=v_email where id=p_run_id;
  perform private.payroll_audit('run_locked','payroll_run',p_run_id::text,'{}'::jsonb);
end;
$function$;

create or replace function private.payroll_review_overtime(p_entry_id uuid,p_decision text,p_note text)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_approve') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  if coalesce(p_decision,'') not in ('APPROVED','REJECTED') or length(trim(coalesce(p_note,'')))<5 then raise exception 'OVERTIME_REVIEW_NOTE_REQUIRED'; end if;
  update public.payroll_overtime_entries set status=p_decision,
    approved_by=case when p_decision='APPROVED' then coalesce(auth.jwt()->>'email','') else null end,
    approved_at=case when p_decision='APPROVED' then now() else null end,
    reviewed_by=coalesce(auth.jwt()->>'email',''),reviewed_at=now(),review_note=trim(p_note)
  where id=p_entry_id and status='PENDING';
  if not found then raise exception 'PENDING_OVERTIME_ENTRY_NOT_FOUND'; end if;
  perform private.payroll_audit('overtime_'||lower(p_decision),'payroll_overtime',p_entry_id::text,jsonb_build_object('note',trim(p_note)));
end;
$function$;

create or replace function private.payroll_review_adjustment(p_adjustment_id uuid,p_decision text,p_note text)
returns void language plpgsql security definer set search_path = '' as $function$
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_approve') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  if coalesce(p_decision,'') not in ('APPROVED','REJECTED') or length(trim(coalesce(p_note,'')))<5 then raise exception 'ADJUSTMENT_REVIEW_NOTE_REQUIRED'; end if;
  update public.payroll_adjustments set status=p_decision,reviewed_by=coalesce(auth.jwt()->>'email',''),reviewed_at=now(),review_note=trim(p_note)
  where id=p_adjustment_id and status='PENDING';
  if not found then raise exception 'PENDING_PAYROLL_ADJUSTMENT_NOT_FOUND'; end if;
  perform private.payroll_audit('adjustment_'||lower(p_decision),'payroll_adjustment',p_adjustment_id::text,jsonb_build_object('note',trim(p_note)));
end;
$function$;

create or replace function private.payroll_staff_directory()
returns table(staff_id text,emp_id text,full_name text,department text,status text)
language plpgsql stable security definer set search_path = '' as $function$
begin
  if auth.uid() is null or not private.has_payroll_action('payroll_view') then raise exception 'PAYROLL_PERMISSION_REQUIRED'; end if;
  return query select s.id,s.emp_id,s.name,s.department,s.status from public.staff s order by s.name;
end;
$function$;

create or replace function public.payroll_my_permissions()
returns jsonb language sql security invoker set search_path = '' as $function$
  select jsonb_object_agg(a.action_key,private.has_payroll_action(a.action_key))
  from unnest(array['payroll_view','payroll_manage_settings','payroll_manage_salary','payroll_manage_overtime','payroll_calculate','payroll_resolve_exceptions','payroll_approve','payroll_lock','payroll_export']) a(action_key);
$function$;
create or replace function public.payroll_staff_directory()
returns table(staff_id text,emp_id text,full_name text,department text,status text)
language sql security invoker set search_path = '' as $function$
  select * from private.payroll_staff_directory();
$function$;
create or replace function private.payroll_own_payslips()
returns jsonb language sql security definer set search_path = '' as $function$
  select coalesce(jsonb_agg(jsonb_build_object(
    'period_start',p.period_start,'period_end',p.period_end,'pay_date',p.pay_date,'run_id',r.id,
    'employee_name',e.staff_name_snapshot,'employee_id',e.emp_id_snapshot,'department',e.department_snapshot,
    'gross_paise',e.gross_paise,'deductions_paise',e.employee_deductions_paise,'net_paise',e.net_paise,
    'lines',(select coalesce(jsonb_agg(jsonb_build_object('code',l.component_code,'label',l.component_label,'kind',l.kind,'amount_paise',l.amount_paise) order by l.id),'[]'::jsonb)
      from public.payroll_run_lines l where l.run_id=r.id and l.staff_id=e.staff_id)
  ) order by p.period_start desc),'[]'::jsonb)
  from public.staff s join public.payroll_run_employees e on e.staff_id=s.id
  join public.payroll_runs r on r.id=e.run_id and r.status='LOCKED'
  join public.payroll_periods p on p.id=r.period_id
  where auth.uid() is not null and lower(s.email)=lower(coalesce(auth.jwt()->>'email',''));
$function$;
create or replace function public.payroll_own_payslips()
returns jsonb language sql security invoker set search_path = '' as $function$
  select private.payroll_own_payslips();
$function$;

create or replace function public.payroll_create_run(p_period_start date,p_period_end date,p_pay_date date)
returns uuid language sql security invoker set search_path = '' as $function$
  select private.payroll_create_run(p_period_start,p_period_end,p_pay_date);
$function$;
create or replace function public.payroll_assign_structure(p_staff_id text,p_structure_id uuid,p_effective_from date)
returns uuid language sql security invoker set search_path = '' as $function$
  select private.payroll_assign_structure(p_staff_id,p_structure_id,p_effective_from);
$function$;
create or replace function public.payroll_calculate_run(p_run_id uuid)
returns jsonb language sql security invoker set search_path = '' as $function$
  select private.payroll_calculate_run(p_run_id);
$function$;
create or replace function public.payroll_resolve_exception(p_exception_id uuid,p_note text)
returns void language sql security invoker set search_path = '' as $function$
  select private.payroll_resolve_exception(p_exception_id,p_note);
$function$;
create or replace function public.payroll_approve_run(p_run_id uuid,p_note text default '')
returns void language sql security invoker set search_path = '' as $function$
  select private.payroll_approve_run(p_run_id,p_note);
$function$;
create or replace function public.payroll_lock_run(p_run_id uuid)
returns void language sql security invoker set search_path = '' as $function$
  select private.payroll_lock_run(p_run_id);
$function$;
create or replace function public.payroll_review_overtime(p_entry_id uuid,p_decision text,p_note text)
returns void language sql security invoker set search_path = '' as $function$
  select private.payroll_review_overtime(p_entry_id,p_decision,p_note);
$function$;
create or replace function public.payroll_review_adjustment(p_adjustment_id uuid,p_decision text,p_note text)
returns void language sql security invoker set search_path = '' as $function$
  select private.payroll_review_adjustment(p_adjustment_id,p_decision,p_note);
$function$;

revoke all on function private.payroll_create_run(date,date,date) from public,anon,authenticated;
revoke all on function private.payroll_assign_structure(text,uuid,date) from public,anon,authenticated;
revoke all on function private.payroll_calculate_run(uuid) from public,anon,authenticated;
revoke all on function private.payroll_resolve_exception(uuid,text) from public,anon,authenticated;
revoke all on function private.payroll_approve_run(uuid,text) from public,anon,authenticated;
revoke all on function private.payroll_lock_run(uuid) from public,anon,authenticated;
revoke all on function private.payroll_review_overtime(uuid,text,text) from public,anon,authenticated;
revoke all on function private.payroll_review_adjustment(uuid,text,text) from public,anon,authenticated;
grant execute on function private.payroll_create_run(date,date,date) to authenticated;
grant execute on function private.payroll_assign_structure(text,uuid,date) to authenticated;
grant execute on function private.payroll_calculate_run(uuid) to authenticated;
grant execute on function private.payroll_resolve_exception(uuid,text) to authenticated;
grant execute on function private.payroll_approve_run(uuid,text) to authenticated;
grant execute on function private.payroll_lock_run(uuid) to authenticated;
grant execute on function private.payroll_review_overtime(uuid,text,text) to authenticated;
grant execute on function private.payroll_review_adjustment(uuid,text,text) to authenticated;
revoke all on function private.payroll_staff_directory() from public,anon,authenticated;
grant execute on function private.payroll_staff_directory() to authenticated;
revoke all on function private.payroll_own_payslips() from public,anon,authenticated;
grant execute on function private.payroll_own_payslips() to authenticated;
revoke all on function public.payroll_create_run(date,date,date) from public,anon;
revoke all on function public.payroll_assign_structure(text,uuid,date) from public,anon;
revoke all on function public.payroll_calculate_run(uuid) from public,anon;
revoke all on function public.payroll_resolve_exception(uuid,text) from public,anon;
revoke all on function public.payroll_approve_run(uuid,text) from public,anon;
revoke all on function public.payroll_lock_run(uuid) from public,anon;
revoke all on function public.payroll_review_overtime(uuid,text,text) from public,anon;
revoke all on function public.payroll_review_adjustment(uuid,text,text) from public,anon;
grant execute on function public.payroll_create_run(date,date,date) to authenticated;
grant execute on function public.payroll_assign_structure(text,uuid,date) to authenticated;
grant execute on function public.payroll_calculate_run(uuid) to authenticated;
grant execute on function public.payroll_resolve_exception(uuid,text) to authenticated;
grant execute on function public.payroll_approve_run(uuid,text) to authenticated;
grant execute on function public.payroll_lock_run(uuid) to authenticated;
grant execute on function public.payroll_review_overtime(uuid,text,text) to authenticated;
grant execute on function public.payroll_review_adjustment(uuid,text,text) to authenticated;
revoke all on function public.payroll_my_permissions() from public,anon;
revoke all on function public.payroll_staff_directory() from public,anon;
revoke all on function public.payroll_own_payslips() from public,anon;
grant execute on function public.payroll_my_permissions() to authenticated;
grant execute on function public.payroll_staff_directory() to authenticated;
grant execute on function public.payroll_own_payslips() to authenticated;

notify pgrst,'reload schema';
