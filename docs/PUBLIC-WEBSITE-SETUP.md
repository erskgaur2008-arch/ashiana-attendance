# Public Website Setup

The public website is served from `public-site/index.html` at:

`https://erskgaur2008-arch.github.io/ashiana-attendance/public-site/`

## Features

- Public circulars and announcements are managed from **Admin Portal → Public Website Manager**.
- Public admission enquiries are written to the existing `admission_leads` CRM with source `WEBSITE`. They do not create student records or student accounts.
- Public photo gallery entries reuse **Admin Portal → Event Photo Gallery**. Each event must be explicitly approved for public display; the admin interface asks the publisher to confirm that appropriate parent/guardian permission has been obtained. Existing events default to private on the public website.
- The four Android APK download links use the latest GitHub Release assets.

## Supabase deployment

After reviewing and merging the pull request, deploy only to the intended Ashiana production Supabase project:

1. Apply `supabase/migrations/20261218090000_public_website_content.sql`.
2. Deploy the new `public-website` Edge Function.
3. Deploy the updated `event-photo-gallery` Edge Function.
4. Confirm `public-website` is configured with `verify_jwt = false`; the function itself verifies administrator sessions for all write operations. Public enquiry writes are rate-limited and performed server-side.
5. Verify the public circular list, enquiry form, and public gallery endpoints.

The migration adds website circular storage, a server-only enquiry rate-limit ledger and an atomic rate-limit RPC. It adds public-website approval metadata to existing event records. It does not modify student roster or attendance data.

## APK releases

Run **Actions → Build Ashiana Attendance APKs → Run workflow** on the main branch after merging. The workflow builds Admin, Staff, Student and Transport APKs, verifies all four artifacts, and publishes them as assets in a GitHub Release.

The public website uses these stable asset URLs:

- `/releases/latest/download/Ashiana-Admin.apk`
- `/releases/latest/download/Ashiana-Staff.apk`
- `/releases/latest/download/Ashiana-Student.apk`
- `/releases/latest/download/Ashiana-Transport.apk`

The download links resolve only after the first successful release workflow.

## Privacy

Admission lead details are private and remain subject to the existing Admission Leads RLS policies. Public gallery photos are served from the existing private Storage bucket using short-lived signed URLs, and only when the event is published and has a recorded administrator approval timestamp. Do not publish identifiable student photographs unless the school has the required parent/guardian permission.
