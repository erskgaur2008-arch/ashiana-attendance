-- Keep the public school branding view read-only for API roles.
-- The view exposes only the approved public profile columns; DML is not required.
REVOKE ALL PRIVILEGES ON TABLE public.school_public_profile FROM anon, authenticated;
GRANT SELECT ON TABLE public.school_public_profile TO anon, authenticated;
