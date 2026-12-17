-- QR se Print: parents/students/teachers scan the school's print QR, upload a
-- file, and the office prints it. Only NEW objects are created here; no existing
-- table is changed except the additive module_key allow-list below.
-- All access goes through the `qr-print` Edge Function (service role); the
-- table and bucket deliberately have RLS enabled with no policies.

create table if not exists public.qr_print_jobs (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (char_length(btrim(customer_name)) between 2 and 80),
  phone text check (phone is null or char_length(phone) <= 20),
  file_name text not null check (char_length(file_name) between 1 and 200),
  file_path text not null unique,
  mime_type text not null,
  byte_size bigint not null check (byte_size > 0 and byte_size <= 15728640),
  copies integer not null default 1 check (copies between 1 and 200),
  paper text not null default 'A4' check (paper in ('A4', 'A3', 'Legal', 'Photo 4x6')),
  is_color boolean not null default false,
  is_duplex boolean not null default false,
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'UPLOADING' check (status in ('UPLOADING', 'PENDING', 'PRINTED')),
  submitter_hash text,
  created_at timestamptz not null default now(),
  printed_at timestamptz
);

create index if not exists qr_print_jobs_status_created_idx
  on public.qr_print_jobs (status, created_at desc);
create index if not exists qr_print_jobs_submitter_created_idx
  on public.qr_print_jobs (submitter_hash, created_at desc);

alter table public.qr_print_jobs enable row level security;
revoke all on public.qr_print_jobs from anon, authenticated;

comment on table public.qr_print_jobs is
  'Files submitted through the public QR se Print page. Read/written only by the qr-print Edge Function.';

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'qr-print-files', 'qr-print-files', false, 15728640,
  array[
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do nothing;

-- Additive: allow the new admin page key in role permissions.
alter table public.role_portal_module_permissions
  drop constraint if exists role_portal_module_permissions_module_key_check;

alter table public.role_portal_module_permissions
  add constraint role_portal_module_permissions_module_key_check
  check (module_key in (
    'punch', 'history', 'students', 'communication', 'leave', 'profile', 'biometric',
    'mentor', 'classmates', 'notice', 'attendance', 'report-card', 'fees', 'homework',
    'timetable', 'calendar', 'id-card', 'event-photos', 'messages', 'tasks',
    'admin_student_portal', 'admin_report_cards', 'admin_exam_admit_cards',
    'admin_students', 'admin_issue_certificate', 'admin_certificate_archive',
    'admin_faculty', 'admin_staff_tasks', 'admin_role_permissions', 'admin_live_location',
    'admin_student_attendance', 'admin_attendance_report', 'admin_analytics',
    'admin_report', 'admin_working_days', 'admin_push_monitor', 'admin_attendance_rules',
    'admin_leaves', 'admin_corrections', 'admin_fees_management', 'admin_transport',
    'admin_school_settings', 'admin_communication', 'admin_parent_messages',
    'admin_my_vcard', 'admin_event_gallery', 'admin_payroll', 'admin_admission_leads',
    'admin_qr_print'
  ));

insert into public.role_portal_module_permissions (role, module_key, enabled)
select r.role, 'admin_qr_print', false
from (values
  ('STAFF'), ('TEACHER'), ('PRINCIPAL'), ('IT_ADMINISTRATOR'), ('OFFICE_ADMIN'),
  ('ADMINISTRATION'), ('ACCOUNTANT'), ('RECEPTIONIST'), ('LIBRARIAN'), ('TRANSPORT_MANAGER')
) as r(role)
on conflict (role, module_key) do nothing;

notify pgrst, 'reload schema';
