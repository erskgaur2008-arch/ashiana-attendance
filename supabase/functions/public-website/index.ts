import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const BASE = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store"
};
const ALLOWED = new Set(["https://erskgaur2008-arch.github.io", "https://localhost", "http://localhost", "capacitor://localhost"]);
const json = (body: unknown, status = 200, headers: Record<string,string> = BASE) =>
  new Response(JSON.stringify(body), { status, headers });

async function hmacHex(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const bytes = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
const clean = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const validEmail = (v: string) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v);

Deno.serve(async req => {
  const origin = req.headers.get("Origin");
  const headers = { ...BASE };
  if (origin && ALLOWED.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  const send = (body: unknown, status = 200) => json(body, status, headers);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return send({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL") || "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const service = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  if (!url || !anon || !service) return send({ error: "Server configuration unavailable" }, 500);
  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return send({ error: "Invalid request" }, 400); }
  const action = clean(input.action, 40);
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false } });

  if (action === "submit-enquiry") {
    if (clean(input.website, 200)) return send({ success: true }); // honeypot
    const name = clean(input.guardian_name, 160), phone = clean(input.phone, 40);
    const email = clean(input.email, 254), child = clean(input.child_name, 160);
    const requestedClass = clean(input.requested_class, 80), address = clean(input.guardian_address, 500);
    const notes = clean(input.inquiry_notes, 2000);
    if (name.length < 2 || phone.replace(/\D/g, "").length < 7 || !validEmail(email) ||
        child.length > 160 || requestedClass.length > 80 || notes.length > 2000) {
      return send({ error: "Please enter a valid parent/guardian name, phone number and email address." }, 400);
    }
    const started = Number(input.form_started_at || 0);
    if (!Number.isFinite(started) || Date.now() - started < 1800 || Date.now() - started > 2 * 60 * 60 * 1000) {
      return send({ error: "Please complete the form and try again." }, 400);
    }
    const forwarded = req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for") || "unknown";
    const ip = forwarded.split(",")[0].trim().slice(0, 100) || "unknown";
    const ipHash = await hmacHex(service, ip);
    const { data: allowed, error: rateError } = await admin.rpc("consume_public_website_enquiry_rate_limit", { p_ip_hash: ipHash });
    if (rateError) return send({ error: "Enquiry service is temporarily unavailable. Please call the school office." }, 503);
    if (allowed !== true) return send({ error: "Too many enquiries from this connection. Please try again later or contact the school office." }, 429);
    const { error: insertError } = await admin.from("admission_leads").insert({
      school_code: "ashiana", guardian_name: name, phone, email: email || null,
      guardian_address: address || null, child_name: child || null,
      requested_class: requestedClass || null, source_platform: "WEBSITE",
      source_detail: "Public website admission enquiry", inquiry_notes: notes || null, status: "NEW"
    });
    if (insertError) return send({ error: "We could not submit your enquiry. Please try again or contact the school office." }, 500);
    return send({ success: true });
  }

  if (action === "list-public") {
    const now = new Date().toISOString();
    const { data, error } = await admin.from("public_website_circulars")
      .select("id,title,summary,body,published_at,expires_at")
      .eq("status", "PUBLISHED").lte("published_at", now)
      .order("published_at", { ascending: false }).limit(100);
    if (error) return send({ error: "Could not load public announcements" }, 500);
    const circulars = (data || []).filter((item: any) => !item.expires_at || item.expires_at > now).slice(0, 30);
    return send({ circulars });
  }

  if (action === "list-admission-public") {
    const { data, error } = await admin.from("public_admission_content")
      .select("slug,title,body,document_url,academic_session")
      .eq("is_published", true).order("slug");
    if (error) return send({ error: "Could not load admission information" }, 500);
    return send({ pages: data || [] });
  }

  if (["admin-list","save-circular","delete-circular","admin-list-admission","save-admission"].includes(action)) {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token) return send({ error: "Administrator sign-in required" }, 401);
    const verifier = createClient(url, anon, { global: { headers: { Authorization: "Bearer " + token } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await verifier.auth.getUser(token);
    if (authError || !authData.user) return send({ error: "Administrator sign-in required" }, 401);
    const email = authData.user?.email || "";
    if (!email) return send({ error: "Administrator sign-in required" }, 401);
    const { data: adminRow, error: adminError } = await admin.from("admin_users")
      .select("email").ilike("email", email).eq("active", true).eq("role", "SUPER_ADMIN").maybeSingle();
    if (adminError || !adminRow) return send({ error: "Super administrator permission required" }, 403);

    if (action === "admin-list-admission") {
      const { data, error } = await admin.from("public_admission_content").select("*").order("slug");
      if (error) return send({ error: "Could not load admission pages" }, 500);
      return send({ pages: data || [] });
    }
    if (action === "save-admission") {
      const slug = clean(input.slug, 40);
      const allowedSlugs = ["admission-procedure","age-criteria","fee-structure","admission-notice","admission-form","admission-enquiry"];
      const title = clean(input.title, 180), body = clean(input.body, 12000);
      const documentUrl = clean(input.document_url, 1000), session = clean(input.academic_session, 30);
      if (!allowedSlugs.includes(slug) || title.length < 3 || !body ||
          (documentUrl && (!/^https:\/\//i.test(documentUrl) || !/^https:\/\/[^\s]+$/i.test(documentUrl)))) {
        return send({ error: "Check the admission page, title, content and HTTPS document link." }, 400);
      }
      const { error } = await admin.from("public_admission_content").upsert({
        slug, title, body, document_url: documentUrl || null, academic_session: session || null,
        is_published: input.is_published === true, updated_by: authData.user.id, updated_at: new Date().toISOString()
      }, { onConflict: "slug" });
      return error ? send({ error: "Could not save admission page" }, 500) : send({ success: true, slug });
    }
    if (action === "admin-list") {
      const { data, error } = await admin.from("public_website_circulars").select("*")
        .order("published_at", { ascending: false }).limit(200);
      if (error) return send({ error: "Could not load circulars" }, 500);
      return send({ circulars: data || [] });
    }
    if (action === "delete-circular") {
      const id = clean(input.id, 64);
      if (!/^[0-9a-f-]{36}$/i.test(id)) return send({ error: "Invalid circular" }, 400);
      const { error } = await admin.from("public_website_circulars").delete().eq("id", id);
      return error ? send({ error: "Could not delete circular" }, 500) : send({ success: true });
    }
    const id = clean(input.id, 64);
    const title = clean(input.title, 180), summary = clean(input.summary, 500);
    const body = clean(input.body, 12000), status = clean(input.status, 20);
    const publishedAt = clean(input.published_at, 40), expiresAt = clean(input.expires_at, 40);
    if (title.length < 3 || !body || !["DRAFT", "PUBLISHED", "ARCHIVED"].includes(status) ||
        !Number.isFinite(Date.parse(publishedAt)) || (expiresAt && !Number.isFinite(Date.parse(expiresAt))) ||
        (expiresAt && Date.parse(expiresAt) <= Date.parse(publishedAt))) {
      return send({ error: "Check the circular title, content, publication and expiry dates." }, 400);
    }
    const row = { title, summary, body, status, published_at: new Date(publishedAt).toISOString(),
      expires_at: expiresAt ? new Date(expiresAt).toISOString() : null, updated_at: new Date().toISOString(),
      updated_by: authData.user.id };
    const result = id
      ? await admin.from("public_website_circulars").update(row).eq("id", id).select("id").single()
      : await admin.from("public_website_circulars").insert({ ...row, created_by: authData.user.id }).select("id").single();
    if (result.error) return send({ error: "Could not save circular" }, 500);
    return send({ success: true, id: result.data.id });
  }
  return send({ error: "Unsupported action" }, 400);
});
