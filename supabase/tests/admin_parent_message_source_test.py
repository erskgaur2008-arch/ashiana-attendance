from pathlib import Path

migration = Path("supabase/migrations/20261213190000_admin_parent_message_composer.sql").read_text(encoding="utf-8")
frontend = Path("index.html").read_text(encoding="utf-8")

for signature in (
    "public.parent_messages_admin_targets()",
    "public.parent_messages_admin_send(",
):
    start = migration.index("create or replace function " + signature)
    end = migration.find("$function$;", start)
    if end < 0:
        raise SystemExit(f"Missing function terminator: {signature}")
    body = migration[start:end]
    if "private.is_admin()" not in body:
        raise SystemExit(f"Missing database-side Admin authorization: {signature}")
    if "set search_path = ''" not in body:
        raise SystemExit(f"Missing hardened search_path: {signature}")

send_start = migration.index("create or replace function public.parent_messages_admin_send(")
send_end = migration.find("$function$;", send_start)
send_body = migration[send_start:send_end]
if "private.parent_message_rate_limit(" not in send_body:
    raise SystemExit("Admin bulk send must enforce the shared rate-limit helper")
if send_body.index("private.parent_message_rate_limit(") > send_body.lower().find("insert into"):
    raise SystemExit("Admin rate limit must run before message writes")
if "'SCHOOL_ADMINISTRATION'" not in send_body or "'ADMIN'" not in send_body:
    raise SystemExit("Admin messages must enter the School Administration inbox as Admin")

for required in (
    "parent_messages_admin_targets",
    "parent_messages_admin_send",
    "openAdminParentMessageComposer",
    "openParentSchoolMessageComposer",
):
    if required not in frontend:
        raise SystemExit(f"Missing Admin composer integration: {required}")

if "grant execute on function public.parent_messages_admin_send(uuid[], text, text) to authenticated" not in migration:
    raise SystemExit("Admin send RPC must be executable by authenticated users and self-authorize")
print("Admin parent messaging source checks passed")
