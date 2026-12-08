-- Dedicated accounts for staff who manage only the transport module.
create sequence if not exists public.transport_manager_code_seq start with 1;

create table if not exists public.transport_manager_accounts (
  id uuid primary key default gen_random_uuid(),
  manager_code text not null unique default ('TMA-' || lpad(nextval('public.transport_manager_code_seq')::text, 5, '0')),
  manager_name text not null,
  pin_hash text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_manager_accounts_code_check check (manager_code ~ '^TMA-[0-9]{5,}$'),
  constraint transport_manager_accounts_name_check check (char_length(btrim(manager_name)) between 2 and 120)
);

create table if not exists public.transport_manager_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  manager_id uuid not null references public.transport_manager_accounts(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint transport_manager_sessions_expiry_check check (expires_at > created_at)
);

create index if not exists transport_manager_sessions_manager_idx
  on public.transport_manager_sessions (manager_id, expires_at desc);

alter table public.transport_manager_accounts enable row level security;
alter table public.transport_manager_sessions enable row level security;
revoke all on table public.transport_manager_accounts from public, anon, authenticated;
revoke all on table public.transport_manager_sessions from public, anon, authenticated;
grant all on table public.transport_manager_accounts to service_role;
grant all on table public.transport_manager_sessions to service_role;
revoke all on sequence public.transport_manager_code_seq from public, anon, authenticated;
grant usage, select on sequence public.transport_manager_code_seq to service_role;

create or replace function public.set_transport_manager_pin(p_manager_id uuid, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_manager_id is null or coalesce(p_pin, '') !~ '^\d{6}$' then
    return false;
  end if;

  update public.transport_manager_accounts
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_manager_id;

  return found;
end;
$function$;
revoke all on function public.set_transport_manager_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.set_transport_manager_pin(uuid, text) to service_role;

create or replace function public.verify_transport_manager_login(p_manager_code text, p_pin text)
returns table (manager_id uuid, manager_code text, manager_name text)
language sql
security definer
set search_path = ''
as $function$
  select m.id, m.manager_code, m.manager_name
    from public.transport_manager_accounts m
   where lower(m.manager_code) = lower(btrim(coalesce(p_manager_code, '')))
     and m.active
     and m.pin_hash is not null
     and coalesce(p_pin, '') ~ '^\d{6}$'
     and m.pin_hash = extensions.crypt(p_pin, m.pin_hash)
$function$;
revoke all on function public.verify_transport_manager_login(text, text) from public, anon, authenticated;
grant execute on function public.verify_transport_manager_login(text, text) to service_role;

notify pgrst, 'reload schema';
