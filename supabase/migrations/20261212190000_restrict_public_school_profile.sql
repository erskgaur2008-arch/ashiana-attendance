-- Expose only school identity fields needed by public login/branding surfaces.
-- Keep the full settings table restricted to authenticated administrators.
CREATE OR REPLACE VIEW public.school_public_profile
WITH (security_barrier = true)
AS
SELECT school_code, school_name, school_address, phone_number, email_address,
       tagline, logo_path, academic_session_id, updated_at,
       affiliation_details, website_url
FROM public.school_profile_settings
WHERE school_code = 'ashiana';

REVOKE ALL ON public.school_profile_settings FROM anon;
GRANT SELECT ON public.school_public_profile TO anon, authenticated;

DROP POLICY IF EXISTS school_profile_settings_public_select ON public.school_profile_settings;

COMMENT ON VIEW public.school_public_profile IS
  'Public school branding/contact fields only; excludes internal audit and staff geofence configuration.';
