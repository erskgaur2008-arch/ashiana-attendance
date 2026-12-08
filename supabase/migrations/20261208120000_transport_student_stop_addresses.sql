-- Keep home pickup/drop point details on each student's active transport assignment.
-- Production already has these fields; IF NOT EXISTS also brings fresh local databases in line.
alter table public.student_transport_assignments
  add column if not exists pickup_address text,
  add column if not exists pickup_latitude double precision,
  add column if not exists pickup_longitude double precision,
  add column if not exists drop_address text,
  add column if not exists drop_latitude double precision,
  add column if not exists drop_longitude double precision;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'student_transport_pickup_point_pair_check' and conrelid = 'public.student_transport_assignments'::regclass) then
    alter table public.student_transport_assignments
      add constraint student_transport_pickup_point_pair_check
      check ((pickup_latitude is null) = (pickup_longitude is null)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'student_transport_drop_point_pair_check' and conrelid = 'public.student_transport_assignments'::regclass) then
    alter table public.student_transport_assignments
      add constraint student_transport_drop_point_pair_check
      check ((drop_latitude is null) = (drop_longitude is null)) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'student_transport_stop_coordinates_check' and conrelid = 'public.student_transport_assignments'::regclass) then
    alter table public.student_transport_assignments
      add constraint student_transport_stop_coordinates_check
      check (
        (pickup_latitude is null or pickup_latitude between -90 and 90)
        and (pickup_longitude is null or pickup_longitude between -180 and 180)
        and (drop_latitude is null or drop_latitude between -90 and 90)
        and (drop_longitude is null or drop_longitude between -180 and 180)
      ) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'student_transport_stop_address_length_check' and conrelid = 'public.student_transport_assignments'::regclass) then
    alter table public.student_transport_assignments
      add constraint student_transport_stop_address_length_check
      check (
        (pickup_address is null or char_length(pickup_address) <= 500)
        and (drop_address is null or char_length(drop_address) <= 500)
      ) not valid;
  end if;
end;
$$;

comment on column public.student_transport_assignments.pickup_address is 'Student-specific pickup stop address; independent from the shared route stop label.';
comment on column public.student_transport_assignments.drop_address is 'Student-specific drop stop address; independent from the shared route stop label.';
comment on column public.student_transport_assignments.pickup_latitude is 'Latitude for this assigned student pickup point.';
comment on column public.student_transport_assignments.pickup_longitude is 'Longitude for this assigned student pickup point.';
comment on column public.student_transport_assignments.drop_latitude is 'Latitude for this assigned student drop point.';
comment on column public.student_transport_assignments.drop_longitude is 'Longitude for this assigned student drop point.';
