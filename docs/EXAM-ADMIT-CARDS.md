# Examination Admit Card Generator

The Administrator dashboard includes an Examination Admit Card Studio at **Admin Menu → Admit Cards**.

## Requirements

- The existing examination setup must have an academic session, examination, class/section, and active subject mappings.
- Apply `supabase/migrations/20261210090000_exam_admit_card_timetable.sql` and `supabase/migrations/20261210184558_school_admit_card_branding.sql` to the intended Supabase project before using all Studio features.
- The signed-in user must be an authorized administrator. Existing exam timetable policies remain in place. The branding settings table and its private Storage bucket use the existing `private.is_admin()` authorization helper.
- Student records remain in `student_roster`; the Studio never creates or modifies student records.

## Workflow

1. Open **Admin Menu → Admit Cards**.
2. Select an existing examination, class, and section.
3. Set an exam date, start time, and end time for every configured subject. The weekday is calculated automatically. Set the examination centre and reporting time.
4. Save the timetable to the existing `exam_class_subjects` mappings.
5. Set the school name/address and optional board/affiliation fields. Only enter board, affiliation, or school-code values after verifying them with official school records.
6. Optionally upload the principal signature and school stamp (PNG, JPG, or WebP; maximum 2 MB each). These assets are stored in a private, administrator-only bucket. The repository school logo is used by default.
7. Edit candidate instructions and signatory labels, then save branding settings.
8. Select individual students, select all active students, or upload a CSV to select matching students already present in the chosen roster.
9. Use the live preview, then print the selected batch. Each student receives an A4 portrait page; use the browser print dialog to save as PDF.

## CSV selection and export

- CSV selection requires an `admission_number` or `roll_no` header (aliases such as `admission_no`, `enroll_no`, and `roll_number` are accepted).
- CSV matching only selects existing active roster records in the selected class and section. It does not import, create, or update student records.
- The selected roster can be exported to CSV by an administrator. Treat exported files as confidential student data.

## Privacy and security

- Only active students in the selected class and section are included.
- Student photos use short-lived signed URLs from the existing private `student-photos` bucket.
- Signature and stamp images use the private `school-admit-card-assets` bucket. Only administrators can read or write the school branding row and these assets.
- The QR code contains a random, non-personal ticket reference. It is not a login credential and there is no online verification endpoint in this feature; do not present it as proof of identity.
- Optional CBSE affiliation details are blank by default; this feature does not certify that the school or an examination is CBSE-affiliated.
- Browser pop-ups must be allowed for print preview. Printing and PDF saving are handled by the browser print dialog.

## Database migrations

- `20261210090000_exam_admit_card_timetable.sql`: adds timetable fields to existing class/subject examination mappings.
- `20261210184558_school_admit_card_branding.sql`: adds admin-only school branding settings and a private Storage bucket for signature/stamp images.

Adding a migration file to GitHub does not apply it to a live database. Confirm the target Supabase project and migration status before release.
