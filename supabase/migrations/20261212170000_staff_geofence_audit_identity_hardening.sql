-- Harden geofence audit attribution: never trust client-supplied updated_by.
-- Resolve the actor only from Supabase's authenticated JWT claims.
create or replace function public.audit_staff_geofence_settings()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_actor text;
  v_claims text;
begin
  if old.staff_geofence_enabled is distinct from new.staff_geofence_enabled
     or old.staff_geofence_latitude is distinct from new.staff_geofence_latitude
     or old.staff_geofence_longitude is distinct from new.staff_geofence_longitude
     or old.staff_geofence_radius_m is distinct from new.staff_geofence_radius_m then
    v_claims := nullif(current_setting('request.jwt.claims', true), '');
    v_actor := nullif(current_setting('request.jwt.claim.email', true), '');
    if v_actor is null and v_claims is not null then
      begin
        v_actor := nullif(v_claims::jsonb ->> 'email', '');
      exception when others then
        v_actor := null;
      end;
    end if;
    new.staff_geofence_updated_at := now();
    new.staff_geofence_updated_by := coalesce(v_actor, 'unattributed-authenticated-change');
    insert into public.staff_geofence_audit (
      school_code, changed_by, old_enabled, new_enabled,
      old_latitude, new_latitude, old_longitude, new_longitude,
      old_radius_m, new_radius_m
    ) values (
      new.school_code, v_actor,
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
