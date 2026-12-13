-- The student payment submission RPC validates the custom student session and fee ownership,
-- but proof-object existence/type/size validation lives in the fee-management Edge Function.
-- Keep this RPC callable only by the trusted service-role gateway so clients cannot bypass
-- the Edge Function's private-storage proof validation.
begin;

revoke execute on function
  public.fee_submit_payment_by_session(text, uuid, uuid, bigint, text, text, text)
from public, anon, authenticated;

grant execute on function
  public.fee_submit_payment_by_session(text, uuid, uuid, bigint, text, text, text)
to service_role;

commit;
