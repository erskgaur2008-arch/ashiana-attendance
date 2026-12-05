create index if not exists transport_trips_service_date_vehicle_started_idx
  on public.transport_trips (service_date, vehicle_id, started_at desc);
