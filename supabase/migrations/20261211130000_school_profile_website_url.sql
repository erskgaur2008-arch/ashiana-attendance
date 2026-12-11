-- Optional official school website used on report cards and shared school identity surfaces.
alter table public.school_profile_settings
  add column if not exists website_url text not null default '';

comment on column public.school_profile_settings.website_url is
  'Official HTTPS school website displayed in public-facing school documents and app identity.';
