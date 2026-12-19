alter table public.qr_print_events add column if not exists station_id uuid references public.qr_print_stations(id) on delete set null;
create index if not exists qr_print_events_station_idx on public.qr_print_events(station_id, created_at desc);
update public.qr_print_events e set station_id = j.station_id from public.qr_print_jobs j where e.job_id = j.id and e.station_id is null and j.station_id is not null;
update public.qr_print_events e set station_id = s.id from public.qr_print_stations s where e.station_id is null and e.station_name = s.name and (select count(*) from public.qr_print_stations x where x.name = s.name) = 1;
notify pgrst, 'reload schema';
