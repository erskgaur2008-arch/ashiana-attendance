-- Add covering indexes for foreign keys flagged by the performance advisor
-- (unindexed_foreign_keys). These speed up joins/lookups and FK-triggered
-- row lock checks on the referenced parent rows as data volume and
-- concurrent usage grow.

create index if not exists academic_session_rollover_audit_actor_id_idx on public.academic_session_rollover_audit (actor_id);
create index if not exists academic_session_rollover_audit_target_session_id_idx on public.academic_session_rollover_audit (target_session_id);

create index if not exists exam_class_subjects_academic_session_id_idx on public.exam_class_subjects (academic_session_id);
create index if not exists exam_class_subjects_subject_id_idx on public.exam_class_subjects (subject_id);

create index if not exists exam_marks_subject_id_idx on public.exam_marks (subject_id);
create index if not exists exam_marks_student_id_idx on public.exam_marks (student_id);

create index if not exists fee_discount_requests_fee_account_id_idx on public.fee_discount_requests (fee_account_id);

create index if not exists fee_installments_fee_structure_id_idx on public.fee_installments (fee_structure_id);

create index if not exists fee_ledger_entries_fee_account_id_idx on public.fee_ledger_entries (fee_account_id);
create index if not exists fee_ledger_entries_reverses_entry_id_idx on public.fee_ledger_entries (reverses_entry_id);

create index if not exists fee_payment_submissions_fee_account_id_idx on public.fee_payment_submissions (fee_account_id);
create index if not exists fee_payment_submissions_submitted_by_student_id_idx on public.fee_payment_submissions (submitted_by_student_id);

create index if not exists fee_receipts_fee_account_id_idx on public.fee_receipts (fee_account_id);

create index if not exists fee_reminder_attempts_installment_id_idx on public.fee_reminder_attempts (installment_id);

create index if not exists fee_reminder_push_deliveries_installment_id_idx on public.fee_reminder_push_deliveries (installment_id);

create index if not exists fee_student_reminders_installment_id_idx on public.fee_student_reminders (installment_id);
create index if not exists fee_student_reminders_fee_account_id_idx on public.fee_student_reminders (fee_account_id);

create index if not exists public_admission_content_updated_by_idx on public.public_admission_content (updated_by);

create index if not exists qr_print_events_job_id_idx on public.qr_print_events (job_id);

create index if not exists report_card_opt_lang_assign_academic_session_id_idx on public.report_card_optional_language_assignments (academic_session_id);

create index if not exists school_class_subjects_subject_id_idx on public.school_class_subjects (subject_id);

create index if not exists school_exams_academic_session_id_idx on public.school_exams (academic_session_id);

create index if not exists school_profile_settings_academic_session_id_idx on public.school_profile_settings (academic_session_id);

create index if not exists staff_absence_records_marked_by_idx on public.staff_absence_records (marked_by);

create index if not exists student_fee_accounts_student_id_idx on public.student_fee_accounts (student_id);

create index if not exists teacher_tasks_assigned_to_staff_id_idx on public.teacher_tasks (assigned_to_staff_id);

create index if not exists transport_route_history_route_id_idx on public.transport_route_history (route_id);
create index if not exists transport_route_history_driver_id_idx on public.transport_route_history (driver_id);

create index if not exists transport_trip_student_boarding_student_id_idx on public.transport_trip_student_boarding (student_id);
