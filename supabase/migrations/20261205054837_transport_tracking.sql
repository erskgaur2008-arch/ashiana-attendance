-- Ashiana transport management and live trip tracking.
-- All table access is brokered by the transport-tracking Edge Function so
-- custom student sessions can only read their own assigned transport record.

create table if not exists public.transport_vehicles (
  id uuid primary key default gen_random_uuid(),
  registration_number text not null,
  vehicle_type text not null default 'School Bus',
  capacity integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_vehicles_registration_nonempty check (length(trim(registration_number)) between 2 and 24),
  constraint transport_vehicles_capacity_nonnegative check (capacity >= 0)
);
create unique index if not exists transport_vehicles_registration_uidx
  on public.transport_vehicles (upper(registration_number));

create table if not exists public.transport_routes (
  id uuid primary key default gen_random_uuid(),
  route_name text not null,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint transport_routes_name_nonempty check (length(trim(route_name)) between 2 and 120)
);
create unique index if not exists transport_routes_name_uidx
  on public.transport_routes (lower(route_name));

create table if not exists public.transport_route_stops (
  id uuid primary key default gen_random_uuid(),
  route_id uuid not null references public.transport_routes(id) on delete cascade,
  stop_order integer not null,
  stop_name text not null,
  pickup_time time not null,
  drop_time time not null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  constraint transport_route_stops_order_positive check (stop_order > 0),
  constraint transport_route_stops_name_nonempty check (length(trim(stop_name)) between 2 and 160),
  constraint transport_route_stops_route_id_id_uidx unique (route_id, id),
  constraint transport_route_stops_route_order_uidx unique (route_id, stop_order)
);
create index if not exists transport_route_stops_route_order_idx
  on public.transport_route_stops (route_id, stop_order) where active;

-- Drivers are existing staff login accounts. Staff Management provisions the
-- account/PIN; this row grants the separate transport-driver capability.
create table if not exists public.transport_drivers (
  id uuid primary key default gen_random_uuid(),
  staff_id text not null unique references public.staff(id) on delete cascade,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.transport_driver_assignments (
  driver_id uuid primary key references public.transport_drivers(id) on delete cascade,
  vehicle_id uuid not null references public.transport_vehicles(id) on delete restrict,
  route_id uuid not null references public.transport_routes(id) on delete restrict,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);
create index if not exists transport_driver_assignments_vehicle_idx
  on public.transport_driver_assignments (vehicle_id) where active;
create index if not exists transport_driver_assignments_route_idx
  on public.transport_driver_assignments (route_id) where active;
create unique index if not exists transport_driver_assignments_active_vehicle_uidx
  on public.transport_driver_assignments (vehicle_id) where active;
create unique index if not exists transport_driver_assignments_active_route_uidx
  on public.transport_driver_assignments (route_id) where active;

create table if not exists public.student_transport_assignments (
  student_id uuid primary key references public.student_roster(id) on delete cascade,
  route_id uuid not null references public.transport_routes(id) on delete restrict,
  stop_id uuid not null,
  active boolean not null default true,
  assigned_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint student_transport_assignment_route_stop_fk
    foreign key (route_id, stop_id)
    references public.transport_route_stops(route_id, id) on delete restrict
);
create index if not exists student_transport_assignments_route_stop_idx
  on public.student_transport_assignments (route_id, stop_id) where active;

create table if not exists public.transport_trips (
  id uuid primary key default gen_random_uuid(),
  driver_id uuid not null references public.transport_drivers(id) on delete restrict,
  vehicle_id uuid not null references public.transport_vehicles(id) on delete restrict,
  route_id uuid not null references public.transport_routes(id) on delete restrict,
  direction text not null check (direction in ('PICKUP','DROP')),
  status text not null default 'ACTIVE' check (status in ('ACTIVE','COMPLETED','CANCELLED')),
  service_date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  constraint transport_trips_end_after_start check (ended_at is null or ended_at >= started_at)
);
create unique index if not exists transport_trips_one_active_driver_uidx
  on public.transport_trips (driver_id) where status = 'ACTIVE';
create unique index if not exists transport_trips_one_active_vehicle_uidx
  on public.transport_trips (vehicle_id) where status = 'ACTIVE';
create index if not exists transport_trips_route_active_idx
  on public.transport_trips (route_id, started_at desc) where status = 'ACTIVE';

-- Latest point only. No breadcrumb/path history is retained.
create table if not exists public.transport_live_locations (
  trip_id uuid primary key references public.transport_trips(id) on delete cascade,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision not null check (accuracy_m > 0 and accuracy_m <= 5000),
  captured_at timestamptz not null,
  updated_at timestamptz not null default now()
);
create index if not exists transport_live_locations_updated_idx
  on public.transport_live_locations (updated_at desc);
comment on table public.transport_live_locations is
  'Stores only the most recent GPS point for an active trip; the row is removed when the trip ends.';

create or replace function public.clear_transport_live_location_after_trip_end()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status = 'ACTIVE' and new.status <> 'ACTIVE' then
    delete from public.transport_live_locations where trip_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function public.clear_transport_live_location_after_trip_end() from public, anon, authenticated;
grant execute on function public.clear_transport_live_location_after_trip_end() to service_role;

drop trigger if exists transport_trip_end_clears_location on public.transport_trips;
create trigger transport_trip_end_clears_location
  after update of status on public.transport_trips
  for each row execute function public.clear_transport_live_location_after_trip_end();

do $transport_rls$
declare
  tbl text;
begin
  foreach tbl in array array[
    'transport_vehicles', 'transport_routes', 'transport_route_stops',
    'transport_drivers', 'transport_driver_assignments',
    'student_transport_assignments', 'transport_trips',
    'transport_live_locations'
  ] loop
    execute format('alter table public.%I enable row level security', tbl);
    execute format('revoke all on table public.%I from public, anon, authenticated', tbl);
    execute format('grant all on table public.%I to service_role', tbl);
  end loop;
end
$transport_rls$;
