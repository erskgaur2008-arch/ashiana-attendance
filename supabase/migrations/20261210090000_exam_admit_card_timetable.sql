-- Examination admit-card timetable fields. Builds on existing exam setup and its admin-only write policy.
alter table public.exam_class_subjects
  add column if not exists exam_date date,
  add column if not exists reporting_time time,
  add column if not exists start_time time,
  add column if not exists end_time time,
  add column if not exists exam_venue text not null default 'Ashiana Public School';

alter table public.exam_class_subjects drop constraint if exists exam_class_subjects_exam_time_check;
alter table public.exam_class_subjects add constraint exam_class_subjects_exam_time_check
  check ((start_time is null and end_time is null) or (start_time is not null and end_time is not null and end_time > start_time));

comment on column public.exam_class_subjects.exam_date is 'Subject examination date printed on the student admit card.';
comment on column public.exam_class_subjects.reporting_time is 'Student reporting time for the examination centre.';
comment on column public.exam_class_subjects.exam_venue is 'Examination centre or room printed on the admit card.';
