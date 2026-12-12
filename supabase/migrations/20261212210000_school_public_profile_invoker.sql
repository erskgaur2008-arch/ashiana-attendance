-- Make the public branding view execute with the caller's grants and RLS.
-- Grant only the public branding columns and add a row-limited policy; do not
-- expose geofence coordinates or audit metadata through the base table.
CREATE OR REPLACE VIEW public.school_public_profile
WITH (security_invoker = true, security_barrier = true)
AS
SELECT school_code, school_name, school_address, phone_number, email_address,
       tagline, logo_path, academic_session_id, updated_at,
       affiliation_details, website_url
FROM public.school_profile_settings
WHERE school_code = 'ashiana';

GRANT SELECT (
  school_code, school_name, school_address, phone_number, email_address,
  tagline, logo_path, academic_session_id, updated_at,
  affiliation_details, website_url
) ON TABLE public.school_profile_settings TO anon, authenticated;

DROP POLICY IF EXISTS school_profile_public_branding_select ON public.school_profile_settings;
CREATE POLICY school_profile_public_branding_select
ON public.school_profile_settings
FOR SELECT TO anon, authenticated
USING (school_code = 'ashiana');

GRANT SELECT ON public.school_public_profile TO anon, authenticated;

COMMENT ON VIEW public.school_public_profile IS
  'Invoker-secured public school branding/contact fields; excludes geofence and audit fields.';
