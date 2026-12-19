-- Notify public website visitors when approved public content changes.
-- Only table name + operation are broadcast; no row contents or private data leave Postgres.
begin;

create or replace function private.broadcast_public_website_content_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_relevant boolean := false;
begin
  if tg_table_name = 'public_website_circulars' then
    v_relevant := case when tg_op = 'DELETE' then old.status = 'PUBLISHED'
      else new.status = 'PUBLISHED' or (tg_op = 'UPDATE' and old.status = 'PUBLISHED') end;
  elsif tg_table_name = 'public_admission_content' then
    v_relevant := case when tg_op = 'DELETE' then old.is_published = true
      else new.is_published = true or (tg_op = 'UPDATE' and old.is_published = true) end;
  elsif tg_table_name = 'school_events' then
    v_relevant := case when tg_op = 'DELETE' then old.public_website = true
      else new.public_website = true or (tg_op = 'UPDATE' and old.public_website = true) end;
  end if;

  if v_relevant then
    perform realtime.send(
      jsonb_build_object('table', tg_table_name, 'operation', tg_op),
      'content_changed',
      'ashiana-public-content',
      false
    );
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

revoke all on function private.broadcast_public_website_content_change() from public, anon, authenticated;

drop trigger if exists broadcast_public_website_circulars_change on public.public_website_circulars;
create trigger broadcast_public_website_circulars_change
after insert or update or delete on public.public_website_circulars
for each row execute function private.broadcast_public_website_content_change();

drop trigger if exists broadcast_public_admission_content_change on public.public_admission_content;
create trigger broadcast_public_admission_content_change
after insert or update or delete on public.public_admission_content
for each row execute function private.broadcast_public_website_content_change();

drop trigger if exists broadcast_public_school_event_change on public.school_events;
create trigger broadcast_public_school_event_change
after insert or update or delete on public.school_events
for each row execute function private.broadcast_public_website_content_change();

commit;
