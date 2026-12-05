-- Timestamped GPS breadcrumb history for administrator playback.
create table if not exists public.transport_route_history (
  id bigint generated always as identity primary key,
  trip_id uuid not null references public.transport_trips(id) on delete cascade,
  driver_id uuid not null references public.transport_drivers(id) on delete restrict,
  vehicle_id uuid not null references public.transport_vehicles(id) on delete restrict,
  route_id uuid not null references public.transport_routes(id) on delete restrict,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  accuracy_m double precision not null check (accuracy_m > 0 and accuracy_m <= 5000),
  speed_kmh double precision check (speed_kmh is null or speed_kmh between 0 and 250),
  heading_deg double precision check (heading_deg is null or (heading_deg >= 0 and heading_deg < 360)),
  captured_at timestamptz not null,
  recorded_at timestamptz not null default now(),
  constraint transport_route_history_trip_capture_uidx unique (trip_id, captured_at)
);
create index if not exists transport_route_history_trip_time_idx on public.transport_route_history (trip_id, captured_at asc);
create index if not exists transport_route_history_vehicle_time_idx on public.transport_route_history (vehicle_id, captured_at desc);
create index if not exists transport_route_history_retention_idx on public.transport_route_history (captured_at);
alter table public.transport_route_history enable row level security;
revoke all on table public.transport_route_history from public, anon, authenticated;
grant all on table public.transport_route_history to service_role;
comment on table public.transport_route_history is 'Timestamped GPS breadcrumbs for transport trips. Admin playback only; rows older than seven days are automatically purged.';
comment on column public.transport_route_history.captured_at is 'Timestamp reported by the device GPS, validated by the transport Edge Function.';
comment on column public.transport_route_history.recorded_at is 'Database insertion timestamp, retained separately from the device capture timestamp.';
select cron.schedule('purge-transport-route-history','17 * * * *',$$delete from public.transport_route_history where captured_at < now() - interval '7 days'$$);
