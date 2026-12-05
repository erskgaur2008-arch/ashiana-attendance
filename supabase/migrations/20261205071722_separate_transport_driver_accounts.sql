-- Give transport drivers their own account records, driver IDs and PINs.
-- Preserve existing driver UUIDs so assignments and trip history remain linked.

create sequence if not exists public.transport_driver_code_seq start with 1;

alter table public.transport_drivers
  add column if not exists driver_code text,
  add column if not exists driver_name text,
  add column if not exists phone text,
  add column if not exists pin_hash text;

update public.transport_drivers d
   set driver_code = 'DRV-' || lpad(nextval('public.transport_driver_code_seq')::text, 5, '0'),
       driver_name = coalesce(nullif(btrim(s.name), ''), 'Driver'),
       phone = nullif(btrim(s.phone), '')
  from public.staff s
 where s.id = d.staff_id
   and (d.driver_code is null or d.driver_name is null);

update public.transport_drivers
   set driver_code = 'DRV-' || lpad(nextval('public.transport_driver_code_seq')::text, 5, '0')
 where driver_code is null;

update public.transport_drivers
   set driver_name = 'Driver'
 where driver_name is null or btrim(driver_name) = '';

alter table public.transport_drivers
  alter column driver_code set not null,
  alter column driver_name set not null,
  alter column driver_code set default ('DRV-' || lpad(nextval('public.transport_driver_code_seq')::text, 5, '0'));

alter table public.transport_drivers
  add constraint transport_drivers_driver_code_check
    check (char_length(btrim(driver_code)) between 2 and 30 and driver_code ~ '^[A-Za-z0-9_-]+$'),
  add constraint transport_drivers_driver_name_check
    check (char_length(btrim(driver_name)) between 1 and 120);

create unique index if not exists transport_drivers_driver_code_uidx
  on public.transport_drivers (lower(driver_code));

-- The staff foreign key is no longer the identity or source of authentication.
alter table public.transport_drivers drop column staff_id;

create table if not exists public.transport_driver_sessions (
  token_hash text primary key check (token_hash ~ '^[a-f0-9]{64}$'),
  driver_id uuid not null references public.transport_drivers(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  constraint transport_driver_sessions_expiry_check check (expires_at > created_at)
);
create index if not exists transport_driver_sessions_driver_idx
  on public.transport_driver_sessions (driver_id, expires_at desc);
alter table public.transport_driver_sessions enable row level security;
revoke all on table public.transport_driver_sessions from public, anon, authenticated;
grant all on table public.transport_driver_sessions to service_role;

create or replace function public.set_transport_driver_pin(p_driver_id uuid, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_driver_id is null or coalesce(p_pin, '') !~ '^\d{4}$' then
    return false;
  end if;

  update public.transport_drivers
     set pin_hash = extensions.crypt(p_pin, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_driver_id;

  return found;
end;
$function$;
revoke all on function public.set_transport_driver_pin(uuid, text) from public, anon, authenticated;
grant execute on function public.set_transport_driver_pin(uuid, text) to service_role;

create or replace function public.verify_transport_driver_login(p_driver_code text, p_pin text)
returns table (driver_id uuid, driver_code text, driver_name text, phone text)
language sql
security definer
set search_path = ''
as $function$
  select d.id, d.driver_code, d.driver_name, d.phone
    from public.transport_drivers d
   where lower(d.driver_code) = lower(btrim(coalesce(p_driver_code, '')))
     and d.active
     and d.pin_hash is not null
     and coalesce(p_pin, '') ~ '^\d{4}$'
     and d.pin_hash = extensions.crypt(p_pin, d.pin_hash)
$function$;
revoke all on function public.verify_transport_driver_login(text, text) from public, anon, authenticated;
grant execute on function public.verify_transport_driver_login(text, text) to service_role;

notify pgrst, 'reload schema';
