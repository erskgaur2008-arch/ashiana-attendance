-- Add a gateway-IP rate limit to the public Student biometric login RPC.
-- Device secrets remain high-entropy and hashed at rest; this is defense in depth.
-- The limit is intentionally separate from the ordinary Student login IP bucket.

create or replace function public.student_biometric_login(p_device_secret text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_student_id uuid;
  v_token text;
  v_headers json;
  v_ip text;
  v_rate_limit jsonb;
begin
  -- Read only proxy-provided client IP headers. Fail closed if the gateway
  -- supplies neither value rather than allowing an unthrottled public call.
  begin
    v_headers := nullif(current_setting('request.headers', true), '')::json;
  exception when others then
    v_headers := null;
  end;

  v_ip := coalesce(
    nullif(trim(v_headers ->> 'cf-connecting-ip'), ''),
    nullif(trim(v_headers ->> 'x-real-ip'), '')
  );

  if v_ip is null then
    return jsonb_build_object('success', false, 'code', 'RATE_LIMIT_UNAVAILABLE');
  end if;

  -- 300 biometric exchanges per gateway IP per 10 minutes. This accommodates
  -- shared school/mobile carrier NAT while bounding automated public RPC abuse.
  v_rate_limit := private.bump_rate_limit(
    'ip:biometric:' || lower(v_ip),
    300,
    600
  );

  if not coalesce((v_rate_limit ->> 'allowed')::boolean, false) then
    return jsonb_build_object(
      'success', false,
      'code', 'RATE_LIMITED',
      'retry_after_seconds', greatest(coalesce((v_rate_limit ->> 'retry_after_seconds')::integer, 1), 1)
    );
  end if;

  if p_device_secret is null or length(p_device_secret) <> 64
     or p_device_secret !~ '^[a-fA-F0-9]{64}$' then
    return jsonb_build_object('success', false, 'code', 'INVALID_DEVICE_CREDENTIAL');
  end if;

  update public.student_biometric_credentials c
     set last_used_at = now()
   where c.device_secret_hash = encode(extensions.digest(lower(p_device_secret), 'sha256'), 'hex')
     and c.revoked_at is null
     and exists (
       select 1 from public.student_roster s
        where s.id = c.student_id
          and s.school_code = 'ashiana'
          and lower(coalesce(s.status, '')) = 'active'
     )
  returning c.student_id into v_student_id;

  if v_student_id is null then
    return jsonb_build_object('success', false, 'code', 'STUDENT_BIOMETRIC_NOT_REGISTERED');
  end if;

  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.student_session_tokens(student_id, token_hash, expires_at)
  values (
    v_student_id,
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    now() + interval '30 days'
  );

  return jsonb_build_object(
    'success', true,
    'session_token', v_token,
    'expires_in', 2592000
  );
end;
$function$;

revoke all on function public.student_biometric_login(text) from public, authenticated;
grant execute on function public.student_biometric_login(text) to anon;
