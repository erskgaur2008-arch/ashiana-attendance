-- Restore the singleton settings row used by the PrintSetu admin portal.
-- Safe to run repeatedly; existing settings are never overwritten.
insert into public.qr_print_settings (id)
values (true)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
