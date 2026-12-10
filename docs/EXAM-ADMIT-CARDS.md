# Examination Admit Card Generator

The Administrator dashboard includes an Examination Admit Card Generator at **Admin Menu → Admit Cards**.

## Requirements

- The existing examination setup must have an academic session, examination, class/section, and active subject mappings.
- Apply `supabase/migrations/20261210090000_exam_admit_card_timetable.sql` to the intended Supabase project before using the timetable editor. This migration adds per-subject examination date, reporting time, start/end time, and venue fields to `exam_class_subjects`; it does not create or duplicate student records.
- The signed-in user must be an authorized administrator. Existing RLS on `exam_class_subjects` continues to enforce administrator-only writes.

## Workflow

1. Open **Admin Menu → Admit Cards**.
2. Select an existing examination, class, and section.
3. Set an exam date, start time, and end time for every configured subject. Set the examination centre and reporting time.
4. Save the timetable. The values are stored on the existing class/subject examination mapping.
5. Select individual students or use **Select all**.
6. Preview/print the admit cards. The print layout produces one A4 portrait admit card per student, including the existing student details, available student photo, subject timetable, ticket number, QR identifier, instructions, and signature lines.

## Important notes

- Only active students from the selected class and section are included.
- The QR value identifies the exam/student ticket for reference; it is not an authentication token and must not be treated as proof of identity.
- Student photos are loaded through short-lived signed URLs from the existing `student-photos` bucket.
- Browser pop-ups must be allowed for print preview. Printing and PDF saving are handled by the browser print dialog.
- This migration is a source-controlled migration file. Adding it to GitHub does **not** apply it to the live database. Review the SQL and apply it separately to the correct Supabase project before release.
