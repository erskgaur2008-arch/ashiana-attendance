-- Private, counter-scoped Realtime signals for QR se Print.
-- Operators receive only a minimal invalidation event; queue data remains behind
-- the authenticated qr-print Edge Function and its station_id checks.

create or replace function public.can_receive_qr_print_counter_broadcast()
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (
    select 1
    from public.qr_print_users u
    where u.auth_user_id = (select auth.uid())
      and u.active = true
      and ('qr-print-counter:' || u.station_id::text) = (select realtime.topic())
  );
$$;

revoke all on function public.can_receive_qr_print_counter_broadcast() from public, anon;
grant execute on function public.can_receive_qr_print_counter_broadcast() to authenticated;

alter table realtime.messages enable row level security;
drop policy if exists "QR Print operators receive only their counter broadcasts" on realtime.messages;
create policy "QR Print operators receive only their counter broadcasts"
on realtime.messages
for select
to authenticated
using (
  extension = 'broadcast'
  and public.can_receive_qr_print_counter_broadcast()
);

create or replace function public.broadcast_qr_print_counter_signal()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_station_id uuid;
begin
  if tg_table_name = 'qr_print_jobs' then
    if tg_op = 'DELETE' then
      v_station_id := old.station_id;
    else
      v_station_id := new.station_id;
    end if;

    if v_station_id is not null then
      perform realtime.send(
        jsonb_build_object('station_id', v_station_id, 'changed_at', clock_timestamp()),
        'counter_changed',
        'qr-print-counter:' || v_station_id::text,
        true
      );
    end if;

    -- A moved job must invalidate both the source and destination queues.
    if tg_op = 'UPDATE'
       and old.station_id is distinct from new.station_id
       and old.station_id is not null then
      perform realtime.send(
        jsonb_build_object('station_id', old.station_id, 'changed_at', clock_timestamp()),
        'counter_changed',
        'qr-print-counter:' || old.station_id::text,
        true
      );
    end if;

  elsif tg_table_name = 'qr_print_stations' then
    v_station_id := new.id;
    if v_station_id is not null then
      perform realtime.send(
        jsonb_build_object('station_id', v_station_id, 'changed_at', clock_timestamp()),
        'counter_changed',
        'qr-print-counter:' || v_station_id::text,
        true
      );
    end if;
  end if;

  return null;
end;
$$;

drop trigger if exists qr_print_jobs_counter_broadcast on public.qr_print_jobs;
create trigger qr_print_jobs_counter_broadcast
after insert or update or delete on public.qr_print_jobs
for each row execute function public.broadcast_qr_print_counter_signal();

drop trigger if exists qr_print_stations_counter_broadcast on public.qr_print_stations;
create trigger qr_print_stations_counter_broadcast
after update of name, enabled, selected_printer, selected_bw_printer,
  selected_color_printer, printers, auto_print, shop_name, shop_address
on public.qr_print_stations
for each row
when (
  old.name is distinct from new.name
  or old.enabled is distinct from new.enabled
  or old.selected_printer is distinct from new.selected_printer
  or old.selected_bw_printer is distinct from new.selected_bw_printer
  or old.selected_color_printer is distinct from new.selected_color_printer
  or old.printers is distinct from new.printers
  or old.auto_print is distinct from new.auto_print
  or old.shop_name is distinct from new.shop_name
  or old.shop_address is distinct from new.shop_address
)
execute function public.broadcast_qr_print_counter_signal();

comment on function public.can_receive_qr_print_counter_broadcast() is
  'Authorizes a QR Print private Realtime channel only for the active operator assigned to that counter.';
comment on function public.broadcast_qr_print_counter_signal() is
  'Broadcasts a minimal counter queue invalidation signal; no customer or file data is exposed.';
