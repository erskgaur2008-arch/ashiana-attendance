-- PrintSetu loyalty accounting. Additive only; no existing customer or job rows are changed.
alter table public.qr_print_jobs add column if not exists loyalty_phone_hash text;

create table if not exists public.qr_print_loyalty_redemptions (
  job_id uuid primary key references public.qr_print_jobs(id) on delete cascade,
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  phone_hash text not null,
  status text not null default 'RESERVED' check (status in ('RESERVED','REDEEMED','RELEASED')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists qr_print_loyalty_redemptions_station_phone_idx
  on public.qr_print_loyalty_redemptions(station_id, phone_hash, status);

create table if not exists public.qr_print_loyalty_earnings (
  job_id uuid primary key references public.qr_print_jobs(id) on delete cascade,
  station_id uuid not null references public.qr_print_stations(id) on delete cascade,
  phone_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists qr_print_loyalty_earnings_station_phone_idx
  on public.qr_print_loyalty_earnings(station_id, phone_hash, created_at desc);

alter table public.qr_print_loyalty_redemptions enable row level security;
alter table public.qr_print_loyalty_earnings enable row level security;
revoke all on public.qr_print_loyalty_redemptions, public.qr_print_loyalty_earnings from anon, authenticated;

create or replace function public.printsetu_reserve_loyalty_reward(
  p_station_id uuid, p_job_id uuid, p_phone_hash text
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.qr_print_jobs%rowtype;
  v_account public.qr_print_loyalty_accounts%rowtype;
  v_redemption public.qr_print_loyalty_redemptions%rowtype;
  v_has_redemption boolean := false;
begin
  select * into v_job from public.qr_print_jobs
    where id = p_job_id and station_id = p_station_id for update;
  if not found or v_job.status not in ('UPLOADING','PENDING','FAILED','PRINTING') then
    return jsonb_build_object('reserved', false, 'reason', 'job_not_reservable');
  end if;
  if p_phone_hash is null or length(p_phone_hash) <> 64 or v_job.loyalty_phone_hash is distinct from p_phone_hash then
    return jsonb_build_object('reserved', false, 'reason', 'invalid_customer_key');
  end if;

  select * into v_redemption from public.qr_print_loyalty_redemptions
    where job_id = p_job_id for update;
  v_has_redemption := found;
  if v_has_redemption and v_redemption.status in ('RESERVED','REDEEMED') then
    return jsonb_build_object('reserved', true, 'status', v_redemption.status);
  end if;

  insert into public.qr_print_loyalty_accounts(station_id, phone_hash)
    values (p_station_id, p_phone_hash)
    on conflict (station_id, phone_hash) do nothing;
  select * into v_account from public.qr_print_loyalty_accounts
    where station_id = p_station_id and phone_hash = p_phone_hash for update;
  if v_account.free_prints_earned <= v_account.free_prints_redeemed then
    return jsonb_build_object('reserved', false, 'reason', 'no_free_print_available');
  end if;

  if v_has_redemption then
    update public.qr_print_loyalty_redemptions set status = 'RESERVED', updated_at = now()
      where job_id = p_job_id and status = 'RELEASED';
  else
    insert into public.qr_print_loyalty_redemptions(job_id, station_id, phone_hash, status)
      values (p_job_id, p_station_id, p_phone_hash, 'RESERVED');
  end if;
  update public.qr_print_loyalty_accounts
    set free_prints_redeemed = free_prints_redeemed + 1, updated_at = now()
    where id = v_account.id;
  return jsonb_build_object('reserved', true, 'status', 'RESERVED');
end;
$$;

create or replace function public.printsetu_settle_loyalty_reward(
  p_station_id uuid, p_job_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_redemption public.qr_print_loyalty_redemptions%rowtype;
begin
  select * into v_redemption from public.qr_print_loyalty_redemptions
    where job_id = p_job_id and station_id = p_station_id for update;
  if not found then return jsonb_build_object('settled', false, 'reason', 'not_reserved'); end if;
  if v_redemption.status = 'RESERVED' then
    update public.qr_print_loyalty_redemptions set status = 'REDEEMED', updated_at = now() where job_id = p_job_id;
  end if;
  return jsonb_build_object('settled', true, 'status', case when v_redemption.status = 'RESERVED' then 'REDEEMED' else v_redemption.status end);
end;
$$;

create or replace function public.printsetu_release_loyalty_reward(
  p_station_id uuid, p_job_id uuid
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_redemption public.qr_print_loyalty_redemptions%rowtype;
begin
  select * into v_redemption from public.qr_print_loyalty_redemptions
    where job_id = p_job_id and station_id = p_station_id for update;
  if not found then return jsonb_build_object('released', false, 'reason', 'not_reserved'); end if;
  if v_redemption.status = 'RESERVED' then
    update public.qr_print_loyalty_redemptions set status = 'RELEASED', updated_at = now() where job_id = p_job_id;
    update public.qr_print_loyalty_accounts
      set free_prints_redeemed = greatest(0, free_prints_redeemed - 1), updated_at = now()
      where station_id = v_redemption.station_id and phone_hash = v_redemption.phone_hash;
  end if;
  return jsonb_build_object('released', true, 'status', case when v_redemption.status = 'RESERVED' then 'RELEASED' else v_redemption.status end);
end;
$$;

create or replace function public.printsetu_record_loyalty_earning(
  p_station_id uuid, p_job_id uuid, p_phone_hash text, p_free_after integer default 10
) returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_job public.qr_print_jobs%rowtype;
  v_account public.qr_print_loyalty_accounts%rowtype;
  v_next integer;
  v_earned integer;
begin
  select * into v_job from public.qr_print_jobs
    where id = p_job_id and station_id = p_station_id;
  if not found or v_job.status <> 'PRINTED' or v_job.source_type <> 'CUSTOMER_UPLOAD'
     or p_phone_hash is null or length(p_phone_hash) <> 64
     or v_job.loyalty_phone_hash is distinct from p_phone_hash then
    return jsonb_build_object('recorded', false, 'reason', 'not_eligible');
  end if;
  if exists (select 1 from public.qr_print_loyalty_redemptions
      where job_id = p_job_id and status in ('RESERVED','REDEEMED')) then
    return jsonb_build_object('recorded', false, 'reason', 'reward_redemption_not_eligible');
  end if;
  insert into public.qr_print_loyalty_accounts(station_id, phone_hash)
    values (p_station_id, p_phone_hash)
    on conflict (station_id, phone_hash) do nothing;
  select * into v_account from public.qr_print_loyalty_accounts
    where station_id = p_station_id and phone_hash = p_phone_hash for update;
  insert into public.qr_print_loyalty_earnings(job_id, station_id, phone_hash)
    values (p_job_id, p_station_id, p_phone_hash)
    on conflict (job_id) do nothing;
  if not found then
    return jsonb_build_object('recorded', false, 'reason', 'already_counted',
      'eligible_print_count', v_account.eligible_print_count,
      'free_prints_available', greatest(0, v_account.free_prints_earned - v_account.free_prints_redeemed));
  end if;
  v_next := v_account.eligible_print_count + 1;
  v_earned := case when p_free_after > 0 and mod(v_next, p_free_after) = 0 then 1 else 0 end;
  update public.qr_print_loyalty_accounts
    set eligible_print_count = v_next,
        free_prints_earned = free_prints_earned + v_earned,
        updated_at = now()
    where id = v_account.id;
  return jsonb_build_object('recorded', true, 'eligible_print_count', v_next,
    'free_prints_earned_now', v_earned,
    'free_prints_available', greatest(0, v_account.free_prints_earned + v_earned - v_account.free_prints_redeemed));
end;
$$;

revoke all on function public.printsetu_reserve_loyalty_reward(uuid,uuid,text) from public, anon, authenticated;
revoke all on function public.printsetu_settle_loyalty_reward(uuid,uuid) from public, anon, authenticated;
revoke all on function public.printsetu_release_loyalty_reward(uuid,uuid) from public, anon, authenticated;
revoke all on function public.printsetu_record_loyalty_earning(uuid,uuid,text,integer) from public, anon, authenticated;
grant execute on function public.printsetu_reserve_loyalty_reward(uuid,uuid,text) to service_role;
grant execute on function public.printsetu_settle_loyalty_reward(uuid,uuid) to service_role;
grant execute on function public.printsetu_release_loyalty_reward(uuid,uuid) to service_role;
grant execute on function public.printsetu_record_loyalty_earning(uuid,uuid,text,integer) to service_role;

notify pgrst, 'reload schema';
