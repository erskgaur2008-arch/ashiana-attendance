-- Synthetic regression tests for Student biometric login IP throttling.
-- This test uses only fake credentials and an isolated PostgreSQL database.

create schema if not exists auth;
create schema if not exists private;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end
$roles$;

create table public.student_roster (
  id uuid primary key,
  school_code text not null,
  status text
);
create table public.student_biometric_credentials (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_roster(id) on delete cascade,
  device_secret_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_used_at timestamptz
);
create table public.student_session_tokens (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.student_roster(id) on delete cascade,
  token_hash text not null,
  expires_at timestamptz not null
);
create table private.student_login_rate_limits (
  login_key text primary key,
  window_started_at timestamptz not null,
  attempt_count integer not null,
  updated_at timestamptz not null
);

create or replace function private.bump_rate_limit(p_key text, p_max integer, p_window integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_hash text := encode(extensions.digest(p_key, 'sha256'), 'hex');
  v_count integer;
  v_started timestamptz;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_hash));
  select attempt_count, window_started_at into v_count, v_started
    from private.student_login_rate_limits where login_key = v_hash for update;
  if not found then
    insert into private.student_login_rate_limits(login_key,window_started_at,attempt_count,updated_at)
    values (v_hash,clock_timestamp(),1,clock_timestamp());
    return jsonb_build_object('allowed',true,'attempts_remaining',p_max-1);
  end if;
  if v_started + make_interval(secs => p_window) <= clock_timestamp() then
    update private.student_login_rate_limits
       set window_started_at=clock_timestamp(),attempt_count=1,updated_at=clock_timestamp()
     where login_key=v_hash;
    return jsonb_build_object('allowed',true,'attempts_remaining',p_max-1);
  end if;
  if v_count >= p_max then
    return jsonb_build_object('allowed',false,'retry_after_seconds',60);
  end if;
  update private.student_login_rate_limits
     set attempt_count=attempt_count+1,updated_at=clock_timestamp()
   where login_key=v_hash;
  return jsonb_build_object('allowed',true,'attempts_remaining',p_max-v_count-1);
end;
$$;

create or replace function public.student_session_student_id(p_token text)
returns uuid language sql stable
as $$ select null::uuid $$;

\i supabase/migrations/20261121182811_student_biometric_device_credentials.sql
\i supabase/migrations/20261213120000_student_biometric_login_ip_rate_limit.sql

do $test$
declare
  v_result jsonb;
  v_i integer;
  v_secret text := repeat('a',64);
  v_token text;
  v_student uuid := '30000000-0000-4000-8000-000000000001';
begin
  perform set_config('request.headers','{"cf-connecting-ip":"198.51.100.77"}',true);

  -- The first 300 malformed attempts are rejected as invalid credentials;
  -- attempt 301 must be blocked by the IP bucket.
  for v_i in 1..300 loop
    v_result := public.student_biometric_login('not-a-device-secret');
    if v_result->>'code' <> 'INVALID_DEVICE_CREDENTIAL' then
      raise exception 'Unexpected result before IP limit at attempt %: %',v_i,v_result;
    end if;
  end loop;
  v_result := public.student_biometric_login('not-a-device-secret');
  if v_result->>'code' <> 'RATE_LIMITED'
     or coalesce((v_result->>'retry_after_seconds')::integer,0) < 1 then
    raise exception 'Expected biometric IP throttling on attempt 301, got %',v_result;
  end if;

  -- An empty Cloudflare header must fall back to the gateway's X-Real-IP value.
  perform set_config('request.headers','{"cf-connecting-ip":" ","x-real-ip":"198.51.100.89"}',true);
  v_result := public.student_biometric_login('not-a-device-secret');
  if v_result->>'code' <> 'INVALID_DEVICE_CREDENTIAL' then
    raise exception 'Empty Cloudflare IP must fall back to X-Real-IP, got %',v_result;
  end if;

  -- Missing gateway IP fails closed instead of silently skipping throttling.
  perform set_config('request.headers','{}',true);
  v_result := public.student_biometric_login(v_secret);
  if v_result->>'code' <> 'RATE_LIMIT_UNAVAILABLE' then
    raise exception 'Missing client IP must fail closed, got %',v_result;
  end if;

  -- A separate synthetic IP can still complete a legitimate biometric login.
  perform set_config('request.headers','{"cf-connecting-ip":"198.51.100.88"}',true);
  insert into public.student_roster(id,school_code,status)
  values (v_student,'ashiana','ACTIVE');
  insert into public.student_biometric_credentials(student_id,device_secret_hash)
  values (v_student,encode(extensions.digest(v_secret,'sha256'),'hex'));

  v_result := public.student_biometric_login(v_secret);
  v_token := v_result->>'session_token';
  if v_result->>'success' <> 'true' or length(v_token) <> 64 then
    raise exception 'Legitimate biometric login failed: %',v_result;
  end if;
  if not exists (
    select 1 from public.student_session_tokens
     where student_id=v_student
       and token_hash=encode(extensions.digest(v_token,'sha256'),'hex')
       and expires_at > now()
  ) then
    raise exception 'Expected hashed, expiring student session token was not stored';
  end if;
  if exists (select 1 from public.student_session_tokens where token_hash=v_token) then
    raise exception 'Raw student session token must never be stored';
  end if;
end
$test$;

do $acl$
begin
  if not has_function_privilege('anon','public.student_biometric_login(text)','EXECUTE') then
    raise exception 'Student biometric login must remain callable by the public student gateway';
  end if;
  if has_function_privilege('authenticated','public.student_biometric_login(text)','EXECUTE') then
    raise exception 'Authenticated role must not receive biometric login RPC execution';
  end if;
end
$acl$;

select 'student biometric IP rate-limit tests passed' as result;
