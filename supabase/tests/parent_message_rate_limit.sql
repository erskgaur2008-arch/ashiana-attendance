-- Isolated regression tests for parent/family messaging rate limits.
-- Uses a synthetic bucket table and fake actors only; never connects to production.

create schema if not exists private;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

do $roles$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
end
$roles$;

create table private.parent_message_rate_limit_test_buckets (
  bucket_key text primary key,
  window_started_at timestamptz not null,
  attempt_count integer not null
);

create or replace function private.bump_rate_limit(p_key text, p_max integer, p_window integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_key text := encode(extensions.digest(p_key, 'sha256'), 'hex');
  v_started timestamptz;
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext(v_key));
  select window_started_at, attempt_count into v_started, v_count
    from private.parent_message_rate_limit_test_buckets
   where bucket_key = v_key for update;

  if not found then
    insert into private.parent_message_rate_limit_test_buckets
      (bucket_key, window_started_at, attempt_count)
    values (v_key, v_now, 1);
    return jsonb_build_object('allowed', true, 'attempts_remaining', p_max - 1);
  end if;

  if v_started + make_interval(secs => p_window) <= v_now then
    update private.parent_message_rate_limit_test_buckets
       set window_started_at = v_now, attempt_count = 1
     where bucket_key = v_key;
    return jsonb_build_object('allowed', true, 'attempts_remaining', p_max - 1);
  end if;

  if v_count >= p_max then
    return jsonb_build_object(
      'allowed', false,
      'retry_after_seconds', greatest(1, ceil(extract(epoch from (v_started + make_interval(secs => p_window) - v_now)))::integer)
    );
  end if;

  update private.parent_message_rate_limit_test_buckets
     set attempt_count = attempt_count + 1
   where bucket_key = v_key;
  return jsonb_build_object('allowed', true, 'attempts_remaining', p_max - v_count - 1);
end;
$function$;

\i supabase/migrations/20261213170000_parent_message_rate_limits.sql

do $test$
declare
  v_result jsonb;
  v_i integer;
  v_actor_a text := 'parent-message:student:30000000-0000-4000-8000-000000000001';
  v_actor_b text := 'parent-message:student:30000000-0000-4000-8000-000000000002';
  v_staff text := 'parent-message:staff:40000000-0000-4000-8000-000000000001';
begin
  -- Student create + reply share the same 10-per-10-minute actor bucket.
  for v_i in 1..10 loop
    v_result := private.parent_message_rate_limit(v_actor_a, 10, 600, 1);
    if not coalesce((v_result ->> 'allowed')::boolean, false) then
      raise exception 'Student message attempt % should be allowed: %', v_i, v_result;
    end if;
  end loop;
  v_result := private.parent_message_rate_limit(v_actor_a, 10, 600, 1);
  if coalesce((v_result ->> 'allowed')::boolean, true)
     or coalesce((v_result ->> 'retry_after_seconds')::integer, 0) < 1 then
    raise exception 'Student message attempt 11 must be rate limited: %', v_result;
  end if;

  -- A separate student is not blocked by another student's activity.
  v_result := private.parent_message_rate_limit(v_actor_b, 10, 600, 1);
  if not coalesce((v_result ->> 'allowed')::boolean, false) then
    raise exception 'Independent student bucket should allow its first message: %', v_result;
  end if;

  -- Staff reply budget is independent and permits the configured 30 replies.
  for v_i in 1..30 loop
    v_result := private.parent_message_rate_limit(v_staff, 30, 600, 1);
    if not coalesce((v_result ->> 'allowed')::boolean, false) then
      raise exception 'Staff reply attempt % should be allowed: %', v_i, v_result;
    end if;
  end loop;
  v_result := private.parent_message_rate_limit(v_staff, 30, 600, 1);
  if coalesce((v_result ->> 'allowed')::boolean, true) then
    raise exception 'Staff reply attempt 31 must be rate limited: %', v_result;
  end if;

  -- Bulk teacher sends are charged by recipient count (one unit per 10).
  for v_i in 1..2 loop
    v_result := private.parent_message_rate_limit(v_staff || ':bulk', 50, 600, 20);
    if not coalesce((v_result ->> 'allowed')::boolean, false) then
      raise exception 'Bulk send % (200 recipients) should fit within the test budget: %', v_i, v_result;
    end if;
  end loop;
  v_result := private.parent_message_rate_limit(v_staff || ':bulk', 50, 600, 20);
  if coalesce((v_result ->> 'allowed')::boolean, true) then
    raise exception 'Third 200-recipient bulk send must exceed the 50-unit budget: %', v_result;
  end if;

  -- Invalid keys/costs fail closed and never grant a bypass.
  v_result := private.parent_message_rate_limit('', 10, 600, 1);
  if coalesce((v_result ->> 'allowed')::boolean, true) then
    raise exception 'Empty actor key must fail closed: %', v_result;
  end if;
  v_result := private.parent_message_rate_limit(v_actor_a, 10, 600, 26);
  if coalesce((v_result ->> 'allowed')::boolean, true) then
    raise exception 'Out-of-range cost must fail closed: %', v_result;
  end if;
end
$test$;

do $acl$
begin
  if has_function_privilege('anon', 'private.parent_message_rate_limit(text,integer,integer,integer)', 'EXECUTE') then
    raise exception 'Anonymous callers must not execute the private rate-limit helper';
  end if;
  if has_function_privilege('authenticated', 'private.parent_message_rate_limit(text,integer,integer,integer)', 'EXECUTE') then
    raise exception 'Authenticated callers must not execute the private rate-limit helper';
  end if;
end
$acl$;

select 'parent message rate-limit regression tests passed' as result;
