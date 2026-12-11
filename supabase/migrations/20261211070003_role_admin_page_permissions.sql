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
    'admin_school_settings', 'admin_communication', 'admin_parent_messages'
  ));

with admin_modules(module_key) as (
  values
    ('admin_student_portal'),
    ('admin_report_cards'),
    ('admin_exam_admit_cards'),
    ('admin_students'),
    ('admin_issue_certificate'),
    ('admin_certificate_archive'),
    ('admin_faculty'),
    ('admin_staff_tasks'),
    ('admin_role_permissions'),
    ('admin_live_location'),
    ('admin_student_attendance'),
    ('admin_attendance_report'),
    ('admin_analytics'),
    ('admin_report'),
    ('admin_working_days'),
    ('admin_push_monitor'),
    ('admin_attendance_rules'),
    ('admin_leaves'),
    ('admin_corrections'),
    ('admin_fees_management'),
    ('admin_transport'),
    ('admin_school_settings'),
    ('admin_communication'),
    ('admin_parent_messages')
), admin_roles(role) as (
  values ('STAFF'), ('TEACHER')
)
insert into public.role_portal_module_permissions (role, module_key, enabled)
select admin_roles.role, admin_modules.module_key, false
from admin_roles
cross join admin_modules
on conflict (role, module_key) do nothing;

notify pgrst, 'reload schema';
