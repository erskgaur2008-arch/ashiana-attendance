-- Restrict the SECURITY DEFINER staff directory RPC to authenticated staff identities.
-- The RPC remains callable by the existing staff client, but arbitrary authenticated
-- accounts without a matching staff identity receive no directory rows.
CREATE OR REPLACE FUNCTION public.staff_communication_directory()
RETURNS TABLE(id text, name text, emp_id text, role text, department text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT s.id, s.name, s.emp_id, s.role, s.department
  FROM public.staff s
  WHERE private.current_staff_id() IS NOT NULL
    AND s.status = 'ACTIVE'
    AND s.id <> private.current_staff_id()
  ORDER BY s.name NULLS LAST, s.emp_id NULLS LAST;
$function$;
