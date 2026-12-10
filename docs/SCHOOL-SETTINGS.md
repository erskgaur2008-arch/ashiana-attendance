# Global School Settings

Open **Admin Main Menu → School Settings**.

The administrator can edit:
- School logo (PNG, JPG, WEBP, SVG; up to 5 MB)
- Official school name and postal address
- School phone number and email address
- School tagline
- Academic session, selected from existing `academic_sessions` records

## How changes are shared

The canonical record is stored in `public.school_profile_settings`. The shared app identity loader updates marked school-name, address, logo, and session elements, and also replaces matching legacy school identity text in dynamically rendered screens. Contact details are reflected in the public login footer. The settings save also synchronizes school name and address into `school_admit_card_settings`, so admit cards use the canonical identity.

The selected academic session is synchronized with the existing administrator session selector and its current session preference key. The page does not create, rename, activate, or delete academic-session records.

## Security and storage

- Only administrators can insert, update, or delete school profile settings.
- The school profile fields are public school contact/branding information and are readable by anonymous and authenticated app visitors.
- The logo is in the public `school-profile-assets` bucket so login screens and other roles can display it. Only administrators can upload, replace, or delete objects in the `ashiana/profile/` path.
- Student records and staff personal records are not stored in this settings table.

## Database migrations

- `20261210190635_school_global_profile_settings.sql`: adds the profile table, admin write policies, and logo bucket.
- `20261210190702_school_profile_public_read_for_branding.sql`: enables public read access for school identity and logo delivery.

The migrations have been applied to the configured Ashiana Supabase project. The repository migration files document the deployed schema.
