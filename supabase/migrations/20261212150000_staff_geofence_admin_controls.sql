-- Admin-managed staff geofence controls for Ashiana Attendance.
-- Defaults preserve the currently enforced campus coordinates and 50m radius.
alter table public.school_profile_settings
  add column if not exists staff_geofence_enabled boolean not null default true,
  add column if not exists staff_geofence_latitude double precision not null default 30.7044541,
  add column if not exists staff_geofence_longitude double precision not null default 76.7675926,
  add column if not exists staff_geofence_radius_m integer not null default 50,
  add column if not exists staff_geofence_updated_at timestamptz,
  add column if not exists staff_geofence_updated_by text;

alter table public.school_profile_settings
  add constraint school_profile_settings_geofence_latitude_range
    check (staff_geofence_latitude between -90 and 90),
  add constraint school_profile_settings_geofence_longitude_range
    check (staff_geofence_longitude between -180 and 180),
  add constraint school_profile_settings_geofence_radius_range
    check (staff_geofence_radius_m between 25 and 1000);

update public.school_profile_settings
set staff_geofence_updated_at = coalesce(staff_geofence_updated_at, updated_at),
    staff_geofence_updated_by = coalesce(staff_geofence_updated_by, updated_by)
where school_code = 'ashiana';

create table if not exists public.staff_geofence_audit (
  id bigint generated always as identity primary key,
  school_code text not null check (school_code = 'ashiana'),
  changed_at timestamptz not null default now(),
  changed_by text,
  old_enabled boolean,
  new_enabled boolean,
  old_latitude double precision,
  new_latitude double precision,
  old_longitude double precision,
  new_longitude double precision,
  old_radius_m integer,
  new_radius_m integer
);
alter table public.staff_geofence_audit enable row level security;
revoke all on public.staff_geofence_audit from anon, authenticated;
grant select, insert on public.staff_geofence_audit to service_role;

create or replace function public.audit_staff_geofence_settings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.staff_geofence_enabled is distinct from new.staff_geofence_enabled
     or old.staff_geofence_latitude is distinct from new.staff_geofence_latitude
     or old.staff_geofence_longitude is distinct from new.staff_geofence_longitude
     or old.staff_geofence_radius_m is distinct from new.staff_geofence_radius_m then
    new.staff_geofence_updated_at := now();
    new.staff_geofence_updated_by := coalesce(new.updated_by, current_setting('request.jwt.claim.email', true), 'administrator');
    insert into public.staff_geofence_audit (
      school_code, changed_by, old_enabled, new_enabled,
      old_latitude, new_latitude, old_longitude, new_longitude,
      old_radius_m, new_radius_m
    ) values (
      new.school_code, new.staff_geofence_updated_by,
      old.staff_geofence_enabled, new.staff_geofence_enabled,
      old.staff_geofence_latitude, new.staff_geofence_latitude,
      old.staff_geofence_longitude, new.staff_geofence_longitude,
      old.staff_geofence_radius_m, new.staff_geofence_radius_m
    );
  end if;
  return new;
end;
$$;
revoke all on function public.audit_staff_geofence_settings() from public, anon, authenticated;
drop trigger if exists school_profile_settings_geofence_audit on public.school_profile_settings;
create trigger school_profile_settings_geofence_audit
before update on public.school_profile_settings
for each row execute function public.audit_staff_geofence_settings();

comment on column public.school_profile_settings.staff_geofence_enabled is
  'When true, staff attendance requires the device location to be within the configured campus radius.';
comment on column public.school_profile_settings.staff_geofence_radius_m is
  'Allowed staff attendance radius from the configured school coordinates, in metres (25-1000).';
