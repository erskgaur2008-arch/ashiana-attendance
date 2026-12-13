-- Synthetic regression tests for fee reminder per-device retries and concurrency claims.
-- Run only against an isolated PostgreSQL database.
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
do $roles$
begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin bypassrls; end if;
end
$roles$;
create table public.student_fee_accounts(id uuid primary key);
create table public.fee_installments(id uuid primary key);
insert into public.student_fee_accounts values ('10000000-0000-4000-8000-000000000001');
insert into public.fee_installments values ('20000000-0000-4000-8000-000000000001');

\i supabase/migrations/20261213150000_fee_reminder_push_delivery_retry.sql

do $test$
declare
  v_first uuid;
  v_retry uuid;
  v_stale uuid;
  v_other_device uuid;
  v_attempts integer;
  v_account uuid := '10000000-0000-4000-8000-000000000001';
  v_installment uuid := '20000000-0000-4000-8000-000000000001';
  v_device uuid := '30000000-0000-4000-8000-000000000001';
begin
  v_first := public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device);
  if v_first is null then raise exception 'First device claim must succeed'; end if;

  if public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device) is not null then
    raise exception 'Concurrent/duplicate claim must not acquire a live QUEUED delivery';
  end if;

  update public.fee_reminder_push_deliveries
     set outcome='SENT',sent_at=now(),locked_until=null
   where id=v_first;
  if public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device) is not null then
    raise exception 'A successful device must never be sent twice';
  end if;

  update public.fee_reminder_push_deliveries
     set outcome='FAILED',last_error='synthetic provider failure',locked_until=null
   where id=v_first;
  v_retry := public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device);
  if v_retry is distinct from v_first then raise exception 'Failed delivery must be reclaimable'; end if;
  select attempts into v_attempts from public.fee_reminder_push_deliveries where id=v_first;
  if v_attempts <> 2 then raise exception 'Retry must increment attempt count, got %',v_attempts; end if;

  if public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device) is not null then
    raise exception 'A live retry claim must not be acquired twice';
  end if;

  update public.fee_reminder_push_deliveries
     set locked_until=now()-interval '1 minute'
   where id=v_first and outcome='QUEUED';
  v_stale := public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device);
  if v_stale is distinct from v_first then raise exception 'Expired QUEUED claim must be recoverable'; end if;


  -- Retry budget is capped to avoid repeatedly hammering permanently invalid providers.
  update public.fee_reminder_push_deliveries
     set outcome='FAILED',locked_until=null,attempts=4
   where id=v_first;
  v_retry := public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device);
  if v_retry is distinct from v_first then raise exception 'Fifth total attempt should still be allowed'; end if;
  update public.fee_reminder_push_deliveries
     set outcome='FAILED',locked_until=null
   where id=v_first;
  if public.claim_fee_reminder_push_delivery(v_account,v_installment,'DUE_DATE',date '2026-12-13',v_device) is not null then
    raise exception 'Automatic retries must stop after five total attempts';
  end if;

  v_other_device := public.claim_fee_reminder_push_delivery(
    v_account,v_installment,'DUE_DATE',date '2026-12-13',
    '30000000-0000-4000-8000-000000000002'
  );
  if v_other_device is null or v_other_device = v_first then
    raise exception 'A different subscription must receive its own independent delivery claim';
  end if;

  if has_function_privilege('anon','public.claim_fee_reminder_push_delivery(uuid,uuid,text,date,uuid)','EXECUTE') then
    raise exception 'anon must not execute the delivery claim function';
  end if;
  if has_function_privilege('authenticated','public.claim_fee_reminder_push_delivery(uuid,uuid,text,date,uuid)','EXECUTE') then
    raise exception 'authenticated must not execute the delivery claim function';
  end if;
  if not has_function_privilege('service_role','public.claim_fee_reminder_push_delivery(uuid,uuid,text,date,uuid)','EXECUTE') then
    raise exception 'service_role must execute the delivery claim function';
  end if;
end
$test$;

select 'fee reminder per-device retry tests passed' as result;
