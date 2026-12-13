-- The public wrapper is called only by the trusted verify-attendance
-- Edge Function using the service-role client. Browser clients use the
-- reset-staff-pin Edge Function (set_staff_pin_service) and must not be able
-- to bypass its current-PIN / email-recovery checks by invoking this RPC.
revoke all on function public.set_staff_pin(text, text)
  from public, anon, authenticated;

grant execute on function public.set_staff_pin(text, text)
  to service_role;
