# Admission Leads setup

The Admissions inbox supports manual enquiries, CSV import/export, status and staff assignment, scheduled follow-ups, notes, and Meta Lead Ads intake. It stores enquiries separately from `student_roster`; marking a lead admitted does not create a student account or roster row.

## Apply the database change

Apply `supabase/migrations/20261216090000_admission_leads_crm.sql` before opening the page. The migration creates the lead, follow-up history, and Meta form mapping tables; role permissions default off for school staff. An administrator can grant the `Admission Leads` page to roles such as Receptionist from **Role Permissions**.

## Enable Facebook and Instagram lead intake

The webhook source is `supabase/functions/meta-leadgen/index.ts`. Deploy it only after the database migration is applied. It must be reachable at:

```text
https://<SUPABASE_PROJECT_REF>.supabase.co/functions/v1/meta-leadgen
```

Set these Edge Function secrets in the Supabase project settings (or with the Supabase CLI). Never put them in `index.html`, Git, or a browser build:

| Secret | Value |
| --- | --- |
| `META_VERIFY_TOKEN` | A long random string you choose; enter the same value in Meta's webhook setup |
| `META_APP_SECRET` | App Secret from the Meta developer app |
| `META_PAGE_ACCESS_TOKEN` | Page access token authorized to retrieve the Page's leads |
| `META_PAGE_ID` | The Page ID for the school. Events for other Pages are ignored. |
| `META_GRAPH_API_VERSION` | Optional. Defaults to `v27.0`; set a supported version when upgrading |

In Meta Developers, add the Webhooks product, subscribe the **Page** object to the `leadgen` field, and configure the callback URL above plus the verify token. Subscribe the Facebook Page that owns the Instant Forms and grant the app the Meta permissions required to retrieve leads. For production access, Meta may require app review and business verification. Meta lead webhooks only send a lead ID; this function retrieves the lead fields server-side, validates `X-Hub-Signature-256`, and upserts idempotently.

Use the form's ID in **Admission Leads → Facebook / Instagram form mapping** to label the platform accurately. If no mapping is active, the lead is saved as **Meta (unmapped)**. Lead Form questions should include a guardian name and phone number; child name, requested class, and session are optional and map from standard field names.

Official references: [Meta Lead Ads retrieval](https://developers.facebook.com/docs/marketing-api/guides/lead-ads/), [Meta lead generation webhooks](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-leadgen/), and [Supabase Edge Function secrets](https://supabase.com/docs/guides/functions/secrets).

## CSV format

Required fields are parent/guardian name and phone. The importer also accepts Meta-style headers `parent/guardian_name?`, `phone_number`, `child_name_`, `choose_class?`, `street_address`, and `created_time`. Other optional headers include `email`, `academic_session`, `source_platform`, `source_detail`, and `inquiry_notes`. Imported source dates in `DD-MM-YYYY` format are stored when valid; invalid dates use the import time. When the CSV has no `source_platform` column, leads are labeled `OTHER` until edited. Accepted source values include `INSTAGRAM`, `FACEBOOK`, `WHATSAPP`, `PHONE`, `WALK_IN`, `REFERRAL`, `WEBSITE`, and `OTHER`.
