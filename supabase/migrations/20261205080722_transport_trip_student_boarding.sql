-- Per-trip student boarding state. Access is brokered by the authenticated
-- transport-tracking Edge Function so a driver can only mark route students.

create table if not exists public.transport_trip_student_boarding (
  trip_id uuid not null references public.transport_trips(id) on delete cascade,
  student_id uuid not null references public.student_roster(id) on delete restrict,
  driver_id uuid not null references public.transport_drivers(id) on delete restrict,
  boarded_at timestamptz not null default now(),
  deboarded_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (trip_id, student_id),
  constraint transport_trip_student_deboard_after_board
    check (deboarded_at is null or deboarded_at >= boarded_at)
);

create index if not exists transport_trip_student_boarding_driver_trip_idx
  on public.transport_trip_student_boarding (driver_id, trip_id);

comment on table public.transport_trip_student_boarding is
  'Stores board and de-board timestamps for each student on each transport trip.';

alter table public.transport_trip_student_boarding enable row level security;
revoke all on table public.transport_trip_student_boarding from public, anon, authenticated;
grant all on table public.transport_trip_student_boarding to service_role;
