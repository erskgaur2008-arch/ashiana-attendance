-- Per-subscription delivery claims for fee reminder push notifications.
-- Successful devices are never resent when another device fails; failed deliveries
-- can be retried independently, and expired QUEUED claims recover from worker crashes.
begin;

create table if not exists public.fee_reminder_push_deliveries (
  id uuid primary key default gen_random_uuid(),
  fee_account_id uuid not null references public.student_fee_accounts(id),
  installment_id uuid not null references public.fee_installments(id),
  reminder_stage text not null check (reminder_stage in ('PRE_DUE_3D','DUE_DATE','OVERDUE_7D')),
  due_date date not null,
  subscription_id uuid not null,
  outcome text not null default 'QUEUED' check (outcome in ('QUEUED','SENT','FAILED')),
  attempts integer not null default 0 check (attempts >= 0),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  sent_at timestamptz,
  unique (fee_account_id, installment_id, reminder_stage, due_date, subscription_id)
);

create index if not exists fee_reminder_push_deliveries_retry_idx
  on public.fee_reminder_push_deliveries(outcome, locked_until)
  where outcome in ('QUEUED','FAILED');

alter table public.fee_reminder_push_deliveries enable row level security;
revoke all on public.fee_reminder_push_deliveries from public, anon, authenticated;
grant all on public.fee_reminder_push_deliveries to service_role;

create or replace function public.claim_fee_reminder_push_delivery(
  p_fee_account_id uuid,
  p_installment_id uuid,
  p_reminder_stage text,
  p_due_date date,
  p_subscription_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_id uuid;
begin
  if p_fee_account_id is null or p_installment_id is null or p_subscription_id is null
     or p_reminder_stage not in ('PRE_DUE_3D','DUE_DATE','OVERDUE_7D')
     or p_due_date is null then
    raise exception 'Invalid fee reminder delivery claim';
  end if;

  insert into public.fee_reminder_push_deliveries(
    fee_account_id, installment_id, reminder_stage, due_date,
    subscription_id, outcome, attempts, locked_until
  ) values (
    p_fee_account_id, p_installment_id, p_reminder_stage, p_due_date,
    p_subscription_id, 'QUEUED', 1, now() + interval '15 minutes'
  )
  on conflict (fee_account_id, installment_id, reminder_stage, due_date, subscription_id)
  do update set
    outcome = 'QUEUED',
    attempts = public.fee_reminder_push_deliveries.attempts + 1,
    locked_until = now() + interval '15 minutes',
    last_error = null,
    updated_at = now()
  where public.fee_reminder_push_deliveries.attempts < 5
    and (
      public.fee_reminder_push_deliveries.outcome = 'FAILED'
      or (
        public.fee_reminder_push_deliveries.outcome = 'QUEUED'
        and public.fee_reminder_push_deliveries.locked_until < now()
      )
    )
  returning id into v_id;

  return v_id;
end;
$function$;

revoke all on function public.claim_fee_reminder_push_delivery(uuid,uuid,text,date,uuid)
  from public, anon, authenticated;
grant execute on function public.claim_fee_reminder_push_delivery(uuid,uuid,text,date,uuid)
  to service_role;

commit;
