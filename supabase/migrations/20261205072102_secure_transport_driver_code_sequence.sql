-- Driver IDs are issued by the trusted transport Edge Function only.
revoke all on sequence public.transport_driver_code_seq from public, anon, authenticated;
grant usage, select on sequence public.transport_driver_code_seq to service_role;
