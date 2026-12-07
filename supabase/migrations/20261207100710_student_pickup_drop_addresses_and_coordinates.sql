alter table public.student_transport_assignments
  add column if not exists pickup_address text,
  add column if not exists pickup_latitude double precision,
  add column if not exists pickup_longitude double precision,
  add column if not exists drop_address text,
  add column if not exists drop_latitude double precision,
  add column if not exists drop_longitude double precision;

alter table public.student_transport_assignments
  drop constraint if exists student_transport_pickup_coordinates_pair,
  drop constraint if exists student_transport_drop_coordinates_pair,
  add constraint student_transport_pickup_coordinates_pair
    check ((pickup_latitude is null and pickup_longitude is null) or
      (pickup_latitude between -90 and 90 and pickup_longitude between -180 and 180)),
  add constraint student_transport_drop_coordinates_pair
    check ((drop_latitude is null and drop_longitude is null) or
      (drop_latitude between -90 and 90 and drop_longitude between -180 and 180));

comment on column public.student_transport_assignments.pickup_address is
  'Student-specific pickup point address; independent from the route stop label.';
comment on column public.student_transport_assignments.drop_address is
  'Student-specific drop point address; independent from the route stop label.';
