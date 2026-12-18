-- Public website content, enquiry throttling, and explicit consent-aware event publication.
begin;
alter table public.school_events
  add column if not exists public_website boolean not null default false,
  add column if not exists public_website_approved_by uuid,
  add column if not exists public_website_approved_at timestamptz;

create table if not exists public.public_website_circulars (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(btrim(title)) between 3 and 180),
  summary text not null default '' check (length(summary) <= 500),
  body text not null check (length(btrim(body)) between 1 and 12000),
  published_at timestamptz not null default now(),
  expires_at timestamptz,
  status text not null default 'DRAFT' check (status in ('DRAFT','PUBLISHED','ARCHIVED')),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (expires_at is null or expires_at > published_at)
);
create index if not exists public_website_circulars_public_idx
  on public.public_website_circulars(status,published_at desc)
  where status='PUBLISHED';

create table if not exists public.public_website_enquiry_rate_limits (
  id bigint generated always as identity primary key,
  ip_hash text not null check (length(ip_hash)=64),
  submitted_at timestamptz not null default now()
);
create index if not exists public_website_enquiry_rate_limits_ip_time_idx
  on public.public_website_enquiry_rate_limits(ip_hash,submitted_at desc);

alter table public.public_website_circulars enable row level security;
alter table public.public_website_enquiry_rate_limits enable row level security;
revoke all on public.public_website_circulars from public, anon, authenticated;
revoke all on public.public_website_enquiry_rate_limits from public, anon, authenticated;
grant all on public.public_website_circulars to service_role;
grant all on public.public_website_enquiry_rate_limits to service_role;
grant usage, select on sequence public.public_website_enquiry_rate_limits_id_seq to service_role;

create or replace function public.consume_public_website_enquiry_rate_limit(p_ip_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  if p_ip_hash is null or length(p_ip_hash) <> 64 or p_ip_hash ~ '[^0-9a-f]' then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_ip_hash, 0));
  select count(*)::integer into v_count
  from public.public_website_enquiry_rate_limits
  where ip_hash = p_ip_hash and submitted_at >= now() - interval '1 hour';
  if v_count >= 5 then return false; end if;
  insert into public.public_website_enquiry_rate_limits(ip_hash) values (p_ip_hash);
  delete from public.public_website_enquiry_rate_limits
  where submitted_at < now() - interval '24 hours';
  return true;
end;
$function$;
revoke all on function public.consume_public_website_enquiry_rate_limit(text) from public, anon, authenticated;
grant execute on function public.consume_public_website_enquiry_rate_limit(text) to service_role;


-- Keep the existing Admission Leads audit trail accurate for public website submissions.
create or replace function private.set_admission_activity_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_source text;
begin
  new.actor_id := (select auth.uid());
  select source_platform into v_source
  from public.admission_leads
  where id = new.lead_id;
  new.actor_label := coalesce(
    nullif((select auth.jwt()->>'email'),''),
    case
      when v_source = 'WEBSITE' then 'Public website enquiry'
      when v_source in ('META','FACEBOOK','INSTAGRAM') then 'Meta lead webhook'
      else 'System'
    end
  );
  new.created_at := now();
  return new;
end;
$function$;
revoke all on function private.set_admission_activity_actor() from public, anon, authenticated;

notify pgrst, 'reload schema';
commit;
