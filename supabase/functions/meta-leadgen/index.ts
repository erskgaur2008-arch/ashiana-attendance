import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };
const MAX_BODY_BYTES = 1_000_000;
const response = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

function constantTimeEqual(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let i = 0; i < left.length; i += 1) difference |= left.charCodeAt(i) ^ right.charCodeAt(i);
  return difference === 0;
}

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function validSignature(rawBody: Uint8Array, supplied: string | null, appSecret: string): Promise<boolean> {
  if (!supplied?.startsWith("sha256=")) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const digest = new Uint8Array(await crypto.subtle.sign("HMAC", key, rawBody));
  return constantTimeEqual(`sha256=${toHex(digest)}`, supplied.toLowerCase());
}

function fieldsToObject(fieldData: unknown): Record<string, string> {
  if (!Array.isArray(fieldData)) return {};
  const values: Record<string, string> = {};
  for (const item of fieldData) {
    if (!item || typeof item !== "object") continue;
    const field = item as { name?: unknown; values?: unknown; value?: unknown };
    const name = String(field.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
    if (!name) continue;
    const candidate = Array.isArray(field.values) ? field.values[0] : field.value;
    if (candidate !== undefined && candidate !== null) values[name] = String(candidate).trim().slice(0, 1000);
  }
  return values;
}

function firstField(fields: Record<string, string>, names: string[]): string | null {
  for (const name of names) {
    const value = fields[name]?.trim();
    if (value) return value;
  }
  return null;
}

async function processLead(eventValue: Record<string, unknown>, admin: ReturnType<typeof createClient>, graphVersion: string, pageToken: string, expectedPageId: string) {
  const leadId = String(eventValue.leadgen_id || "").trim();
  const pageId = String(eventValue.page_id || "").trim();
  const formId = String(eventValue.form_id || "").trim();
  if (!leadId || !pageId || !formId || pageId !== expectedPageId || leadId.length > 100 || pageId.length > 100 || formId.length > 120) return;

  const apiUrl = `https://graph.facebook.com/${graphVersion}/${encodeURIComponent(leadId)}?fields=id,created_time,field_data,form_id,ad_id`;
  const leadResponse = await fetch(apiUrl, { headers: { Authorization: `Bearer ${pageToken}` }, signal: AbortSignal.timeout(12_000) });
  if (!leadResponse.ok) throw new Error("Meta lead retrieval failed");
  const lead = await leadResponse.json();
  if (!lead || typeof lead !== "object" || String(lead.id || "") !== leadId) throw new Error("Meta returned an invalid lead record");

  const fields = fieldsToObject(lead.field_data);
  const firstName = firstField(fields, ["first_name", "parent_first_name"]);
  const lastName = firstField(fields, ["last_name", "parent_last_name"]);
  const guardianName = firstField(fields, ["full_name", "parent_name", "guardian_name", "name"]) || [firstName, lastName].filter(Boolean).join(" ");
  const phone = firstField(fields, ["phone_number", "mobile_phone", "phone", "mobile"]);
  if (!guardianName || guardianName.length < 2 || !phone || phone.length < 5) return;

  const mapping = await admin.from("admission_meta_form_mappings")
    .select("source_platform")
    .eq("school_code", "ashiana")
    .eq("meta_form_id", formId)
    .eq("active", true)
    .maybeSingle();
  if (mapping.error) throw new Error("Meta lead source mapping lookup failed");

  const mappedPlatform = String(mapping.data?.source_platform || "").toUpperCase();
  const rawPlatform = String(eventValue.platform || "").toUpperCase();
  const sourcePlatform = mappedPlatform === "FACEBOOK" || mappedPlatform === "INSTAGRAM"
    ? mappedPlatform
    : rawPlatform === "FACEBOOK" || rawPlatform === "INSTAGRAM" ? rawPlatform : "META";
  const adId = String(lead.ad_id || eventValue.ad_id || "").slice(0, 120) || null;
  const adsetId = String(eventValue.adgroup_id || eventValue.adset_id || "").slice(0, 120) || null;
  const campaignId = String(eventValue.campaign_id || "").slice(0, 120) || null;
  const record = {
    school_code: "ashiana",
    guardian_name: guardianName.slice(0, 160),
    phone: phone.slice(0, 40),
    email: firstField(fields, ["email", "email_address"])?.slice(0, 254) || null,
    guardian_address: firstField(fields, ["street_address", "address", "full_address"])?.slice(0, 500) || null,
    child_name: firstField(fields, ["child_name", "student_name", "child_full_name"])?.slice(0, 160) || null,
    requested_class: firstField(fields, ["class", "class_of_interest", "grade", "grade_of_interest"])?.slice(0, 80) || null,
    academic_session: firstField(fields, ["academic_session", "session"])?.slice(0, 30) || null,
    source_platform: sourcePlatform,
    source_campaign: campaignId,
    source_ad: adId,
    source_detail: "Meta Lead Ad",
    meta_lead_id: leadId,
    meta_page_id: pageId,
    meta_form_id: formId,
    meta_ad_id: adId,
    meta_adset_id: adsetId,
    meta_campaign_id: campaignId,
    status: "NEW"
  };

  const { error } = await admin.from("admission_leads").upsert(record, {
    onConflict: "school_code,meta_lead_id",
    ignoreDuplicates: true
  });
  if (error) throw new Error("Could not save Meta lead to the admissions inbox");
}

Deno.serve(async request => {
  const verifyToken = Deno.env.get("META_VERIFY_TOKEN") || "";
  const appSecret = Deno.env.get("META_APP_SECRET") || "";

  if (request.method === "GET") {
    const url = new URL(request.url);
    const mode = url.searchParams.get("hub.mode") || "";
    const token = url.searchParams.get("hub.verify_token") || "";
    const challenge = url.searchParams.get("hub.challenge") || "";
    if (!verifyToken || mode !== "subscribe" || !constantTimeEqual(token, verifyToken) || !challenge) {
      return new Response("Forbidden", { status: 403, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
    }
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
  }

  if (request.method !== "POST") return response(405, { error: "Method not allowed" });
  if (!appSecret || !verifyToken) return response(503, { error: "Webhook is not configured" });
  const declaredLength = Number(request.headers.get("Content-Length") || 0);
  if (declaredLength > MAX_BODY_BYTES) return response(413, { error: "Webhook payload is too large" });
  const rawBody = new Uint8Array(await request.arrayBuffer());
  if (!rawBody.length || rawBody.length > MAX_BODY_BYTES) return response(413, { error: "Webhook payload is empty or too large" });
  try {
    if (!await validSignature(rawBody, request.headers.get("X-Hub-Signature-256"), appSecret)) return response(401, { error: "Invalid webhook signature" });
  } catch {
    return response(401, { error: "Invalid webhook signature" });
  }

  let payload: Record<string, unknown>;
  try { payload = JSON.parse(new TextDecoder().decode(rawBody)); }
  catch { return response(400, { error: "Invalid webhook payload" }); }
  if (payload.object !== "page" || !Array.isArray(payload.entry)) return response(200, { received: true });

  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const pageToken = Deno.env.get("META_PAGE_ACCESS_TOKEN") || "";
  const expectedPageId = Deno.env.get("META_PAGE_ID") || "";
  const graphVersion = Deno.env.get("META_GRAPH_API_VERSION") || "v27.0";
  if (!supabaseUrl || !serviceRoleKey || !pageToken || !expectedPageId || !/^v\d+\.\d+$/.test(graphVersion)) return response(503, { error: "Webhook server configuration is incomplete" });
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });

  try {
    for (const rawEntry of payload.entry) {
      if (!rawEntry || typeof rawEntry !== "object") continue;
      const entry = rawEntry as { changes?: unknown };
      if (!Array.isArray(entry.changes)) continue;
      for (const rawChange of entry.changes) {
        if (!rawChange || typeof rawChange !== "object") continue;
        const change = rawChange as { field?: unknown; value?: unknown };
        if (change.field !== "leadgen" || !change.value || typeof change.value !== "object") continue;
        await processLead(change.value as Record<string, unknown>, admin, graphVersion, pageToken, expectedPageId);
      }
    }
    return response(200, { received: true });
  } catch {
    // Meta retries a non-2xx notification. The database unique key makes retries idempotent.
    return response(503, { error: "Lead processing failed; retry is safe" });
  }
});
