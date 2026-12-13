from pathlib import Path

migration = Path("supabase/migrations/20261213170000_parent_message_rate_limits.sql").read_text(encoding="utf-8")
required = {
    "student conversation creation": "public.parent_messages_student_create",
    "student replies": "public.parent_messages_student_reply",
    "staff replies": "public.parent_messages_staff_reply",
    "teacher bulk messages": "public.parent_messages_teacher_send",
}
for label, signature in required.items():
    start = migration.index("create or replace function " + signature)
    end = migration.find("$function$;", start)
    if end < 0:
        raise SystemExit(f"Missing function terminator for {label}")
    body = migration[start:end]
    if "private.parent_message_rate_limit(" not in body:
        raise SystemExit(f"Missing rate limit in {label}")
    if body.index("private.parent_message_rate_limit(") > body.lower().find("insert into"):
        raise SystemExit(f"Rate limit must run before writes in {label}")
    if "'RATE_LIMITED'" not in body or "'retry_after_seconds'" not in body:
        raise SystemExit(f"Missing stable throttling response in {label}")

if "set search_path = ''" not in migration:
    raise SystemExit("SECURITY DEFINER functions must use an empty search_path")
if "revoke all on function private.parent_message_rate_limit" not in migration:
    raise SystemExit("Private rate-limit helper must not be callable by browser roles")
print("Parent messaging source integration checks passed")
