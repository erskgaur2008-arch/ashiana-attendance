-- Driver self-service profile and private profile photos.
alter table public.transport_drivers
  add column if not exists photo_path text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('driver-photos', 'driver-photos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg','image/png','image/webp'];

-- Storage access is mediated by the transport-tracking Edge Function using
-- the driver's opaque session token and short-lived signed URLs.
