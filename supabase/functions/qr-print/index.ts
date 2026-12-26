import { createClient } from "npm:@supabase/supabase-js@2.45.4";
import { calculateExtraServicePricing, countDocumentPages, type ConfiguredExtraService } from "./pricing.ts";
import { choosePrinterForJob } from "./printer-balancing.ts";

// QR se Print.
// Public actions (no login):  create-upload, finalize  -> used by print.html
// Agent actions (X-Agent-Key = one print counter): agent-poll, agent-report
// Admin actions (SUPER_ADMIN): queue/settings/counters/reports and QR Print user management.
// Counter-user actions are separately scoped to the authenticated user’s assigned counter.
const BUCKET = "qr-print-files";
const MAX_BYTES = 15 * 1024 * 1024;
const MAX_JOBS_PER_HOUR = 10; // per submitter (hashed IP)
const MAX_PENDING_TOTAL = 500;
const MIME_ALLOWED = new Set([
  "application/pdf", "image/jpeg", "image/png", "image/webp", "text/plain",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-powerpoint",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
]);
const PAPERS = new Set(["A4", "A3", "Legal", "Photo 4x6"]);
const BASE = {
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
  "Content-Type": "application/json",
  "Cache-Control": "no-store",
};
const ALLOWED = new Set([
  "https://erskgaur2008-arch.github.io",
  "https://localhost", "http://localhost", "capacitor://localhost",
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const EVENT_TEXT = (v: unknown, n: number) => (v == null ? null : String(v).slice(0, n));
async function sha256(text: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
function signatureOk(mime: string, b: Uint8Array) {
  const starts = (sig: number[]) => sig.every((v, i) => b[i] === v);
  if (mime === "application/pdf") return starts([0x25, 0x50, 0x44, 0x46]);
  if (mime === "image/jpeg") return starts([0xff, 0xd8, 0xff]);
  if (mime === "image/png") return starts([0x89, 0x50, 0x4e, 0x47]);
  if (mime === "image/webp") return b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  if (mime.includes("openxmlformats")) return starts([0x50, 0x4b]);
  if (mime === "application/msword" || mime === "application/vnd.ms-powerpoint") return starts([0xd0, 0xcf, 0x11, 0xe0]);
  return true; // text/plain
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers: Record<string, string> = { ...BASE };
  if (origin && ALLOWED.has(origin)) headers["Access-Control-Allow-Origin"] = origin;
  const send = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return send({ error: "Method not allowed" }, 405);

  const url = Deno.env.get("SUPABASE_URL"), anon = Deno.env.get("SUPABASE_ANON_KEY"), key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !anon || !key) return send({ error: "Server configuration unavailable" }, 500);
  let input: Record<string, unknown>;
  try { input = await req.json(); } catch { return send({ error: "Invalid request" }, 400); }
  const action = String(input.action || "");
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  // Remove stored files of finished jobs (keeps the job row and activity log for reports).
  const purgeFiles = async (rows: any[], detail: string) => {
    if (!rows.length) return;
    await admin.storage.from(BUCKET).remove(rows.map((r) => r.file_path));
    await admin.from("qr_print_jobs").update({ file_deleted_at: new Date().toISOString() }).in("id", rows.map((r) => r.id));
    await admin.from("qr_print_events").insert(rows.map((r) => ({ job_id: r.id, customer_name: r.customer_name, file_name: r.file_name, event: "FILE_DELETED", printer_name: r.printer_name || null, station_name: r.station_name || null, station_id: r.station_id || null, detail })));
  };

  // Per-counter settings shown on the customer page / counter portal for that counter only
  // (names of exported files + default file expiry) -- never shared across counters.
  const cleanFix = (v: unknown) => String(v ?? "").replace(/[^\p{L}\p{N} ._-]/gu, "").trim().slice(0, 30);
  const stationSettings = (st: any) => ({ default_expire_minutes: st?.default_expire_minutes ?? null, export_prefix: st?.export_prefix || "", export_suffix: st?.export_suffix || "" });
  const normalizeLoyaltyPhone = (phone: unknown) => {
    const digits = String(phone || "").replace(/\D/g, "");
    return digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  };
  const loyaltyPhoneHash = async (phone: unknown) => {
    const digits = normalizeLoyaltyPhone(phone);
    return digits.length >= 10 && digits.length <= 15 ? await sha256("printsetu-loyalty-v1|" + digits) : null;
  };
  const releaseLoyaltyReward = async (stationId: string, jobId: string) => {
    const { error } = await admin.rpc("printsetu_release_loyalty_reward", { p_station_id: stationId, p_job_id: jobId });
    if (error) console.warn("PrintSetu loyalty reward release failed:", error.code);
  };
  const settleLoyaltyAndEarn = async (job: any) => {
    const settled = await admin.rpc("printsetu_settle_loyalty_reward", { p_station_id: job.station_id, p_job_id: job.id });
    if (settled.error) console.warn("PrintSetu loyalty reward settlement failed:", settled.error.code);
    if (job.source_type !== "CUSTOMER_UPLOAD" || !job.phone) return;
    const phoneHash = await loyaltyPhoneHash(job.phone);
    if (!phoneHash) return;
    const { data: rule, error } = await admin.from("qr_print_pricing_rules").select("enabled,config")
      .eq("station_id", job.station_id).eq("rule_key", "LOYALTY").maybeSingle();
    if (error || rule?.enabled !== true) return;
    const freeAfter = Math.max(1, Math.min(100, Number(rule.config?.free_after) || 10));
    const earned = await admin.rpc("printsetu_record_loyalty_earning", {
      p_station_id: job.station_id, p_job_id: job.id, p_phone_hash: phoneHash, p_free_after: freeAfter,
    });
    if (earned.error) console.warn("PrintSetu loyalty earning failed:", earned.error.code);
  };

  // Customer-chosen file expiry: delete files whose expires_at has passed (not while printing).
  const sweepExpired = async () => {
    const nowIso = new Date().toISOString();
    const due = await admin.from("qr_print_jobs").select("id,file_path,customer_name,file_name,printer_name,station_name,station_id,status").is("file_deleted_at", null).not("expires_at", "is", null).lte("expires_at", nowIso).in("status", ["PENDING", "FAILED", "PRINTED"]).limit(50);
    const rows = due.data || [];
    if (!rows.length) return;
    const openRows = rows.filter((r: any) => r.status !== "PRINTED");
    const open = openRows.map((r: any) => r.id);
    for (const row of openRows) if (row.station_id) await releaseLoyaltyReward(row.station_id, row.id);
    if (open.length) await admin.from("qr_print_jobs").update({ status: "FAILED", error_message: "Customer ne file expiry set ki thi; file hat gayi", release: false }).in("id", open);
    await purgeFiles(rows, "Auto-deleted: customer ki chuni hui expiry poori ho gayi");
  };

  // Customer QR supports the original full UUID and an 8-character short station code.
  // Prefix lookup is collision-safe: ambiguous prefixes are rejected, never routed to another counter.
  const STATION_COLS = "id,name,enabled,is_open,default_expire_minutes,export_prefix,export_suffix";
  const resolveStation = async (raw: unknown) => {
    const sid = String(raw || "").trim();
    if (sid) {
      if (/^[0-9a-f]{8}$/i.test(sid)) {
        const { data, error } = await admin.from("qr_print_stations").select(STATION_COLS).eq("short_code", sid).limit(2);
        if (error || !data || data.length !== 1) return null;
        return data[0];
      }
      if (!UUID.test(sid)) return null;
      const { data } = await admin.from("qr_print_stations").select(STATION_COLS).eq("id", sid).maybeSingle();
      return data;
    }
    const { data } = await admin.from("qr_print_stations").select(STATION_COLS).eq("enabled", true).order("created_at", { ascending: true }).limit(1).maybeSingle();
    return data;
  };

  /* ---------------- Public: customer upload ---------------- */
  if (action === "station-info") {
    const st = await resolveStation(input.station_id);
    if (!st || !st.enabled) return send({ error: "This print counter is not available right now." }, 404);
    const { data: services, error: servicesError } = await admin.from("qr_print_services")
      .select("service_key,label,enabled,price_paise,price_unit,sort_order")
      .eq("station_id", st.id).eq("enabled", true).order("sort_order");
    if (servicesError) return send({ error: "Could not load this counter's services." }, 503);
    const { data: loyaltyRule, error: loyaltyError } = await admin.from("qr_print_pricing_rules")
      .select("enabled,config").eq("station_id", st.id).eq("rule_key", "LOYALTY").maybeSingle();
    if (loyaltyError) return send({ error: "Could not load this counter's loyalty settings." }, 503);
    return send({ id: st.id, name: st.name, is_open: st.is_open !== false, settings: stationSettings(st), services: services || [],
      loyalty: { enabled: loyaltyRule?.enabled === true, free_after: Math.max(1, Math.min(100, Number(loyaltyRule?.config?.free_after) || 10)) } });
  }
  if (action === "track-status") {
    const token = String(input.tracking_token || "").trim();
    if (token.length < 40 || token.length > 160) return send({ error: "Invalid tracking link" }, 400);
    const tokenHash = await sha256(token);
    const { data: job, error } = await admin.from("qr_print_jobs")
      .select("id,status,created_at,started_at,printed_at,station_name,token_no,rating")
      .eq("tracking_token_hash", tokenHash).maybeSingle();
    if (error || !job) return send({ error: "Tracking link not found or expired" }, 404);
    const { data: events } = await admin.from("qr_print_events")
      .select("event,created_at,detail").eq("job_id", job.id)
      .order("created_at", { ascending: true }).limit(20);
    const safeEvents = (events || []).map((e: any) => ({
      event: String(e.event || "").slice(0, 32),
      created_at: e.created_at,
    }));
    const status = String(job.status || "PENDING");
    return send({
      status,
      station_name: job.station_name || "Selected counter",
      created_at: job.created_at,
      started_at: job.started_at,
      printed_at: job.printed_at,
      token_no: job.token_no ?? null,
      rating: job.rating ?? null,
      message: status === "PRINTED" ? "Ready for collection" :
        status === "PRINTING" ? "Your documents are being printed" :
        status === "FAILED" ? "There is a problem with this print request. Please contact the counter." :
        status === "PENDING" ? "Your request is received and waiting to be printed" :
        "Your print request is being processed",
      events: safeEvents,
    });
  }
  if (action === "submit-rating") {
    const token = String(input.tracking_token || "").trim();
    if (token.length < 40 || token.length > 160) return send({ error: "Invalid tracking link" }, 400);
    const rating = Math.round(Number(input.rating));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) return send({ error: "Rating must be between 1 and 5" }, 400);
    const tokenHash = await sha256(token);
    const { data: job, error } = await admin.from("qr_print_jobs")
      .select("id,status,rating").eq("tracking_token_hash", tokenHash).maybeSingle();
    if (error || !job) return send({ error: "Tracking link not found or expired" }, 404);
    if (job.status !== "PRINTED") return send({ error: "Rating can only be submitted after printing is complete." }, 400);
    if (job.rating != null) return send({ success: true, already_rated: true });
    const upd = await admin.from("qr_print_jobs").update({ rating }).eq("id", job.id).eq("status", "PRINTED").is("rating", null);
    if (upd.error) return send({ error: "Could not save rating" }, 503);
    return send({ success: true });
  }

  if (action === "create-upload") {
    const name = String(input.customer_name || "").trim();
    const phone = String(input.phone || "").trim().slice(0, 20);
    const phoneDigits = normalizeLoyaltyPhone(phone);
    const redeemLoyalty = input.redeem_loyalty === true;
    const fileName = String(input.file_name || "").trim().slice(0, 200);
    const mime = String(input.mime_type || "");
    const size = Number(input.byte_size);
    const copies = Math.floor(Number(input.copies));
    const paper = String(input.paper || "A4");
    const note = String(input.note || "").trim().slice(0, 500);
    const idempotencyKey = String(input.idempotency_key || crypto.randomUUID()).trim();
    const trackingToken = String(input.tracking_token || (crypto.randomUUID() + crypto.randomUUID())).trim();
    if (!UUID.test(idempotencyKey) || trackingToken.length < 40 || trackingToken.length > 160) return send({ error: "Invalid retry token." }, 400);
    const trackingTokenHash = await sha256(trackingToken);
    const loyaltyPhoneHashValue = await loyaltyPhoneHash(phone);
    const rawServiceOptions = Array.isArray(input.service_options) ? input.service_options.slice(0, 3) : [];
    const requestedServiceKeys = [...new Set(rawServiceOptions.map((v) => String(v || "").trim()))];
    if (requestedServiceKeys.some((v) => !["LAMINATION", "SPIRAL_BINDING", "STAPLING"].includes(v))) {
      return send({ error: "Invalid extra service selection." }, 400);
    }
    const expRaw = input.expire_minutes;
    let expMin = expRaw === undefined || expRaw === null || expRaw === "" ? null : Math.floor(Number(expRaw));
    if (expMin !== null && ![0, 60, 360, 1440, 10080].includes(expMin)) return send({ error: "Invalid file expiry option" }, 400);
    if (name.length < 2 || name.length > 80 || !fileName) return send({ error: "Please enter your name and choose a file" }, 400);
    if (!MIME_ALLOWED.has(mime)) return send({ error: "This file type is not allowed. Use PDF, photo, Word, PowerPoint or text." }, 400);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) return send({ error: "File must be smaller than 15 MB" }, 400);
    if (!Number.isFinite(copies) || copies < 1 || copies > 200) return send({ error: "Copies must be between 1 and 200" }, 400);
    if (!PAPERS.has(paper)) return send({ error: "Invalid paper size" }, 400);

    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const submitter = await sha256("qr-print|" + ip + "|" + (req.headers.get("user-agent") || ""));

    const station = await resolveStation(input.station_id);
    if (!station || !station.enabled) return send({ error: "This print counter is not available right now." }, 400);
    if (station.is_open === false) return send({ error: "This counter is currently closed. Please try again later." }, 400);
    if (expMin === null) expMin = station.default_expire_minutes; // this counter's own default when the customer did not choose
    let loyaltyEnabled = false;
    const { data: loyaltyRule, error: loyaltyRuleError } = await admin.from("qr_print_pricing_rules")
      .select("enabled,config").eq("station_id", station.id).eq("rule_key", "LOYALTY").maybeSingle();
    if (loyaltyRuleError) return send({ error: "Could not verify loyalty settings." }, 503);
    loyaltyEnabled = loyaltyRule?.enabled === true;
    if (redeemLoyalty && (!loyaltyEnabled || phoneDigits.length < 10 || phoneDigits.length > 15)) {
      return send({ error: "Enter a valid phone number and ensure the counter's loyalty programme is enabled." }, 400);
    }

    // Stable client idempotency keys make retries safe after a dropped connection.
    const existing = await admin.from("qr_print_jobs")
      .select("id,file_path,status,tracking_token_hash,pricing_snapshot,token_no")
      .eq("station_id", station.id).eq("idempotency_key", idempotencyKey).maybeSingle();
    if (existing.error) return send({ error: "Could not check whether this request was already submitted." }, 503);
    if (existing.data) {
      if (existing.data.tracking_token_hash !== trackingTokenHash) return send({ error: "This retry key is already associated with another request." }, 409);
      const savedPricing = existing.data.pricing_snapshot || {};
      if (redeemLoyalty && savedPricing.free_print_reward !== true && ["UPLOADING", "PENDING"].includes(existing.data.status)) {
        const reserved = await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: station.id, p_job_id: existing.data.id, p_phone_hash: loyaltyPhoneHashValue });
        if (reserved.error) return send({ error: "Could not resume the loyalty reward reservation. Please retry." }, 503);
        if (reserved.data?.reserved !== true) return send({ error: "No free print is available for this phone number." }, 409);
        savedPricing.free_print_reward = true;
        const rewardSnapshot = await admin.from("qr_print_jobs").update({ pricing_snapshot: savedPricing }).eq("id", existing.data.id);
        if (rewardSnapshot.error) return send({ error: "Could not save the resumed loyalty reward. Please retry." }, 503);
      }
      if (existing.data.status !== "UPLOADING") {
        return send({ success: true, already_submitted: true, job_id: existing.data.id, tracking_token: trackingToken, pricing: savedPricing, token_no: existing.data.token_no ?? null });
      }
      const retryUpload = await admin.storage.from(BUCKET).createSignedUploadUrl(existing.data.file_path);
      if (retryUpload.error || !retryUpload.data) return send({ error: "Could not resume this upload. Please retry shortly." }, 503);
      return send({ success: true, job_id: existing.data.id, path: existing.data.file_path, token: retryUpload.data.token, tracking_token: trackingToken, pricing: savedPricing, token_no: existing.data.token_no ?? null });
    }

    // Apply rate and queue limits only to new requests; retries with the same
    // idempotency key must always be able to resume an already-created upload.
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("submitter_hash", submitter).gte("created_at", since);
    if (recent.error) return send({ error: "Could not check upload limit" }, 500);
    if ((recent.count || 0) >= MAX_JOBS_PER_HOUR) return send({ error: "Too many uploads. Please try again later." }, 429);
    const pending = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("status", "PENDING");
    if (pending.error) return send({ error: "Could not verify print queue capacity. Please try again." }, 503);
    if ((pending.count || 0) >= MAX_PENDING_TOTAL) return send({ error: "Print queue is full. Please visit the office." }, 429);

    // Rates come only from this counter's server-side configuration. PAGE pricing is
    // rejected until page counts can be derived server-side from the uploaded document.
    let selectedServices: any[] = [];
    let servicesSubtotal = 0;
    if (requestedServiceKeys.length) {
      const { data: configured, error: configuredError } = await admin.from("qr_print_services")
        .select("service_key,label,enabled,price_paise,price_unit")
        .eq("station_id", station.id).in("service_key", requestedServiceKeys).eq("enabled", true);
      if (configuredError) return send({ error: "Could not verify extra-service prices. Please try again." }, 503);
      if ((configured || []).length !== requestedServiceKeys.length) return send({ error: "One selected extra service is no longer available. Refresh and try again." }, 409);
      if ((configured || []).some((v: any) => !["ORDER", "COPY", "PAGE"].includes(v.price_unit) || !Number.isSafeInteger(Number(v.price_paise)) || Number(v.price_paise) < 0)) {
        return send({ error: "The counter's saved service price is invalid. Please contact the counter operator." }, 503);
      }
      selectedServices = (configured || []).map((v: any) => {
        const quantity = v.price_unit === "PAGE" ? 0 : v.price_unit === "COPY" ? copies : 1;
        const amount = Number(v.price_paise) * quantity;
        servicesSubtotal += amount;
        return { service_key: v.service_key, label: v.label, price_paise: Number(v.price_paise), price_unit: v.price_unit, quantity, total_paise: amount };
      });
      if (!Number.isSafeInteger(servicesSubtotal) || servicesSubtotal < 0) return send({ error: "The configured service total is too large to calculate safely." }, 503);
    }
    const pageCountPending = selectedServices.some((service: any) => service.price_unit === "PAGE");
    const pricingSnapshot = { currency: "INR", services: selectedServices, services_subtotal_paise: servicesSubtotal, total_paise: servicesSubtotal, page_count: null, page_count_pending: pageCountPending, free_print_reward: false };

    const id = crypto.randomUUID();
    const safe = fileName.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
    const path = id + "/" + safe;
    // IST calendar day, so token numbers reset at local midnight rather than UTC midnight.
    const tokenDate = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    let tokenNo: number | null = null;
    try {
      const tok = await admin.rpc("qr_print_next_token", { p_station_id: station.id, p_date: tokenDate });
      if (!tok.error && typeof tok.data === "number") tokenNo = tok.data;
    } catch { /* token number is a convenience; upload still proceeds without it */ }
    const ins = await admin.from("qr_print_jobs").insert({
      id, customer_name: name, phone: phone || null, loyalty_phone_hash: loyaltyPhoneHashValue, file_name: fileName, file_path: path, mime_type: mime,
      byte_size: Math.floor(size), copies, paper, is_color: input.is_color === true, is_duplex: input.is_duplex === true,
      note: note || null, status: "UPLOADING", submitter_hash: submitter, station_id: station.id, station_name: station.name,
      service_options: selectedServices, subtotal_paise: servicesSubtotal, discount_paise: 0, total_paise: servicesSubtotal,
      pricing_snapshot: pricingSnapshot, idempotency_key: idempotencyKey,
      expire_minutes: expMin, expires_at: expMin && expMin > 0 ? new Date(Date.now() + expMin * 60_000).toISOString() : null,
      tracking_token_hash: trackingTokenHash, token_no: tokenNo, token_date: tokenNo !== null ? tokenDate : null,
    });
    if (ins.error) {
      if (ins.error.code === "23505") {
        const duplicate = await admin.from("qr_print_jobs").select("id,file_path,status,tracking_token_hash,pricing_snapshot,token_no")
          .eq("station_id", station.id).eq("idempotency_key", idempotencyKey).maybeSingle();
        if (duplicate.data && duplicate.data.tracking_token_hash === trackingTokenHash) {
          if (duplicate.data.status !== "UPLOADING") return send({ success: true, already_submitted: true, job_id: duplicate.data.id, tracking_token: trackingToken, pricing: duplicate.data.pricing_snapshot || {}, token_no: duplicate.data.token_no ?? null });
          const retry = await admin.storage.from(BUCKET).createSignedUploadUrl(duplicate.data.file_path);
          if (!retry.error && retry.data) return send({ success: true, job_id: duplicate.data.id, path: duplicate.data.file_path, token: retry.data.token, tracking_token: trackingToken, pricing: duplicate.data.pricing_snapshot || {}, token_no: duplicate.data.token_no ?? null });
        }
      }
      return send({ error: "Could not start upload. Please retry shortly." }, 503);
    }
    if (redeemLoyalty) {
      const phoneHash = loyaltyPhoneHashValue;
      const reserved = await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: station.id, p_job_id: id, p_phone_hash: phoneHash });
      if (reserved.error || reserved.data?.reserved !== true) {
        await admin.from("qr_print_jobs").delete().eq("id", id);
        return send({ error: reserved.error ? "Could not reserve the loyalty reward. Please retry." : "No free print is available for this phone number." }, reserved.error ? 503 : 409);
      }
      pricingSnapshot.free_print_reward = true;
      const rewardSnapshot = await admin.from("qr_print_jobs").update({ pricing_snapshot: pricingSnapshot }).eq("id", id);
      if (rewardSnapshot.error) {
        await admin.rpc("printsetu_release_loyalty_reward", { p_station_id: station.id, p_job_id: id });
        await admin.from("qr_print_jobs").delete().eq("id", id);
        return send({ error: "Could not save the loyalty reward reservation. Please retry." }, 503);
      }
    }
    const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (signed.error || !signed.data) {
      if (redeemLoyalty) await admin.rpc("printsetu_release_loyalty_reward", { p_station_id: station.id, p_job_id: id });
      await admin.from("qr_print_jobs").delete().eq("id", id);
      return send({ error: "Could not start upload" }, 500);
    }
    return send({ success: true, job_id: id, path, token: signed.data.token, tracking_token: trackingToken, pricing: pricingSnapshot, token_no: tokenNo });
  }

  if (action === "finalize") {
    const id = String(input.job_id || "");
    if (!UUID.test(id)) return send({ error: "Invalid request" }, 400);
    const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,mime_type,byte_size,status,station_id,copies,service_options,pricing_snapshot").eq("id", id).maybeSingle();
    if (job?.status === "PENDING") return send({ success: true, already_finalized: true, pricing: job.pricing_snapshot || {} });
    if (!job || job.status !== "UPLOADING") return send({ error: "Upload not found" }, 404);
    const fail = async (msg: string, code = 400) => {
      if (job.station_id) await releaseLoyaltyReward(job.station_id, id);
      await admin.storage.from(BUCKET).remove([job.file_path]);
      await admin.from("qr_print_jobs").delete().eq("id", id);
      return send({ error: msg }, code);
    };
    const { data: uploadedFile, error: downloadError } = await admin.storage.from(BUCKET).download(job.file_path);
    if (downloadError || !uploadedFile) return fail("File was not uploaded. Please try again.");
    const bytes = new Uint8Array(await uploadedFile.arrayBuffer());
    if (bytes.byteLength !== Number(job.byte_size)) return fail("Uploaded file size does not match the request.");
    if (!bytes.length || !signatureOk(job.mime_type, bytes.subarray(0, 16))) return fail("File content does not match its type.");
    const configuredServices = Array.isArray(job.service_options) ? job.service_options as ConfiguredExtraService[] : [];
    const needsPageCount = configuredServices.some((service) => service.price_unit === "PAGE");
    let pageCount = 1;
    if (needsPageCount) {
      try { pageCount = await countDocumentPages(job.mime_type, bytes); }
      catch (error) { return fail(error instanceof Error ? error.message : "Could not calculate the document page count."); }
    }
    let calculated;
    try { calculated = calculateExtraServicePricing(configuredServices, Number(job.copies) || 1, pageCount); }
    catch (error) { return fail(error instanceof Error ? error.message : "Could not calculate the extra-service price.", 503); }
    const pricingSnapshot = {
      currency: "INR", services: calculated.services, services_subtotal_paise: calculated.subtotal_paise,
      total_paise: calculated.subtotal_paise, page_count: needsPageCount ? pageCount : null,
      page_count_pending: false, free_print_reward: job.pricing_snapshot?.free_print_reward === true,
    };
    const upd = await admin.from("qr_print_jobs").update({
      status: "PENDING", service_options: calculated.services, subtotal_paise: calculated.subtotal_paise,
      discount_paise: 0, total_paise: calculated.subtotal_paise, pricing_snapshot: pricingSnapshot,
    }).eq("id", id).eq("status", "UPLOADING");
    if (upd.error) return send({ error: "Could not save your request" }, 500);
    const meta = await admin.from("qr_print_jobs").select("customer_name,file_name,station_name,station_id").eq("id", id).maybeSingle();
    await admin.from("qr_print_events").insert({ job_id: id, customer_name: meta.data?.customer_name, file_name: meta.data?.file_name, station_name: meta.data?.station_name, station_id: meta.data?.station_id || null, event: "UPLOADED" });
    return send({ success: true, pricing: pricingSnapshot });
  }

  /* ---------------- Print agent (school computer) ---------------- */
  if (action === "agent-poll" || action === "agent-report") {
    const agentKey = String(req.headers.get("x-agent-key") || "");
    const stationRow = agentKey.length >= 20 ? await admin.from("qr_print_stations").select("*").eq("agent_key_hash", await sha256(agentKey)).maybeSingle() : null;
    const st = stationRow?.data;
    if (!st) return send({ error: "Invalid agent key" }, 401);
    const { data: gs } = await admin.from("qr_print_settings").select("file_retention").eq("id", true).maybeSingle();
    const retention = gs?.file_retention || "DAYS_7";
    const log = (row: Record<string, unknown>) => admin.from("qr_print_events").insert({ station_name: st.name, station_id: st.id, ...row });
    // Every poll answer also tells the agent which counter it belongs to (used for the "customer QR" shortcut on that PC).
    const sendP = (b: Record<string, unknown>) => send({ ...b, station: { id: st.id, name: st.name } });

    if (action === "agent-poll") {
      const printers = Array.isArray(input.printers) ? input.printers.map((p) => String(p).slice(0, 120)).filter(Boolean).slice(0, 50) : st.printers;
      const patch: Record<string, unknown> = { printers, agent_last_seen: new Date().toISOString() };
      await admin.from("qr_print_stations").update(patch).eq("id", st.id);
      st.printers = printers;
      const telemetry = Array.isArray(input.printer_status) ? input.printer_status.slice(0, 50) : [];
      const telemetryRows = telemetry.map((row: any) => ({
        station_id: st.id, printer_name: String(row.printer_name || "").trim().slice(0, 120),
        state: ["READY", "PRINTING", "WARNING", "PAUSED", "OFFLINE", "ERROR", "UNKNOWN"].includes(String(row.state)) ? String(row.state) : "UNKNOWN",
        queue_length: Math.max(0, Math.min(10000, Math.floor(Number(row.queue_length) || 0))),
        paper_level_percent: Number.isInteger(row.paper_level_percent) && row.paper_level_percent >= 0 && row.paper_level_percent <= 100 ? row.paper_level_percent : null,
        toner_level_percent: Number.isInteger(row.toner_level_percent) && row.toner_level_percent >= 0 && row.toner_level_percent <= 100 ? row.toner_level_percent : null,
        supplies: row.supplies && typeof row.supplies === "object" ? row.supplies : {},
        status_detail: EVENT_TEXT(row.status_detail, 200), checked_at: new Date().toISOString(),
      })).filter((row: any) => printers.includes(row.printer_name));
      if (telemetryRows.length) {
        const healthWrite = await admin.from("qr_print_printer_status").upsert(telemetryRows, { onConflict: "station_id,printer_name" });
        if (healthWrite.error) console.warn("PrintSetu printer telemetry unavailable:", healthWrite.error.code);
      }
      // Jobs stuck in PRINTING (agent crashed) are failed after 5 minutes.
      const stuck = await admin.from("qr_print_jobs").select("id,customer_name,file_name,printer_name,station_name,station_id").eq("station_id", st.id).eq("status", "PRINTING").lt("started_at", new Date(Date.now() - 300_000).toISOString()).limit(20);
      if (stuck.error) return sendP({ job: null, reason: "timeout-recovery-unavailable" });
      for (const j of stuck.data || []) {
        const recovered = await admin.from("qr_print_jobs").update({ status: "FAILED", error_message: "Agent did not report back (timed out)", release: false }).eq("id", j.id).eq("station_id", st.id).eq("status", "PRINTING").select("id").maybeSingle();
        if (recovered.error) return sendP({ job: null, reason: "timeout-recovery-unavailable" });
        if (recovered.data) {
          await log({ job_id: j.id, customer_name: j.customer_name, file_name: j.file_name, event: "FAILED", printer_name: j.printer_name, station_name: j.station_name, station_id: st.id, detail: "Agent did not report back (timed out)" });
          await releaseLoyaltyReward(st.id, j.id);
        }
      }
      await sweepExpired();
      const keepDays = ({ DAYS_7: 7, DAYS_30: 30 } as Record<string, number>)[retention];
      if (keepDays) {
        const old = await admin.from("qr_print_jobs").select("id,file_path,customer_name,file_name,printer_name,station_name,station_id").eq("status", "PRINTED").is("file_deleted_at", null).lt("printed_at", new Date(Date.now() - keepDays * 86400_000).toISOString()).limit(50);
        await purgeFiles(old.data || [], "Auto-deleted " + keepDays + " days after printing");
      }
      if (!st.enabled) return sendP({ job: null, reason: "counter-disabled" });
      const { data: pending } = await admin.from("qr_print_jobs").select("*").eq("status", "PENDING").eq("station_id", st.id).order("created_at", { ascending: true }).limit(10);
      const next = (pending || []).find((j: any) => st.auto_print || j.release);
      if (!next) return sendP({ job: null });
      const printerList = Array.isArray(printers) ? printers : [];
      const configuredPool = next.is_color
        ? (Array.isArray(st.selected_color_printers) && st.selected_color_printers.length ? st.selected_color_printers : [st.selected_color_printer])
        : (Array.isArray(st.selected_bw_printers) && st.selected_bw_printers.length ? st.selected_bw_printers : [st.selected_bw_printer]);
      let healthRows: any[] = [], healthAvailable = false;
      if (st.auto_balance_enabled && configuredPool.length > 1) {
        const health = await admin.from("qr_print_printer_status").select("printer_name,state,queue_length")
          .eq("station_id", st.id).in("printer_name", configuredPool);
        healthRows = health.data || [];
        healthAvailable = !health.error && healthRows.length > 0;
      }
      const selectedPrinter = choosePrinterForJob({
        pool: configuredPool, installed: printerList,
        primary: next.is_color ? st.selected_color_printer : st.selected_bw_printer,
        autoBalance: st.auto_balance_enabled === true, healthRows, healthAvailable,
      });
      if (!selectedPrinter || !printerList.includes(selectedPrinter)) {
        return sendP({ job: null, reason: next.is_color ? "colour-printer-not-configured" : "bw-printer-not-configured" });
      }
      const claim = await admin.from("qr_print_jobs").update({ status: "PRINTING", printer_name: selectedPrinter, started_at: new Date().toISOString(), attempts: next.attempts + 1, error_message: null }).eq("id", next.id).eq("status", "PENDING").eq("station_id", st.id).select("id").maybeSingle();
      if (!claim.data) return sendP({ job: null }); // another poll took it
      const signed = await admin.storage.from(BUCKET).createSignedUrl(next.file_path, 600);
      if (signed.error || !signed.data) {
        await admin.from("qr_print_jobs").update({ status: "FAILED", error_message: "Could not read the file from storage" }).eq("id", next.id);
        await log({ job_id: next.id, customer_name: next.customer_name, file_name: next.file_name, event: "FAILED", printer_name: selectedPrinter, detail: "Could not read the file from storage" });
        return sendP({ job: null });
      }
      await log({ job_id: next.id, customer_name: next.customer_name, file_name: next.file_name, event: "STARTED", printer_name: selectedPrinter });
      return sendP({ job: { id: next.id, file_name: next.file_name, mime_type: next.mime_type, url: signed.data.signedUrl, copies: next.copies, paper: next.paper, is_color: next.is_color, is_duplex: next.is_duplex, printer: selectedPrinter, page_scaling: (String(next.note || "").match(/page-scaling=(fit|actual|shrink)/) || [])[1] || "fit" } });
    }

    // agent-report
    const jobId = String(input.job_id || "");
    if (!UUID.test(jobId)) return send({ error: "Invalid request" }, 400);
    const ok = input.ok === true, errText = EVENT_TEXT(input.error, 300);
    const upd = await admin.from("qr_print_jobs").update(ok ? { status: "PRINTED", printed_at: new Date().toISOString(), error_message: null, release: false, printed_by: "Auto-print (agent)" } : { status: "FAILED", error_message: errText || "Print failed", release: false }).eq("id", jobId).eq("status", "PRINTING").eq("station_id", st.id).select("id,file_path,customer_name,file_name,phone,source_type,printer_name,station_name,station_id,expire_minutes").maybeSingle();
    if (!upd.data) return send({ error: "Job is not being printed" }, 409);
    await log({ job_id: jobId, customer_name: upd.data.customer_name, file_name: upd.data.file_name, event: ok ? "PRINTED" : "FAILED", printer_name: upd.data.printer_name, detail: ok ? null : errText });
    if (ok) await settleLoyaltyAndEarn(upd.data);
    else await releaseLoyaltyReward(st.id, jobId);
    if (ok && retention === "NOW") await purgeFiles([upd.data], "Deleted right after printing (setting)");
    else if (ok && upd.data.expire_minutes === 0) await purgeFiles([upd.data], "Deleted right after printing (customer choice)");
    return send({ success: true });
  }

  /* ---------------- QR Print counter user (strictly one assigned counter) ---------------- */
  if (["counter-session", "counter-queue", "counter-report", "counter-set-auto-print", "counter-set-open", "counter-customer-history", "counter-set-printers", "counter-update-profile", "counter-upload-shop-logo", "counter-remove-shop-logo", "counter-save-settings", "counter-get-services", "counter-save-services", "counter-create-photocopy", "counter-signed-url", "counter-print-now", "counter-mark-printed", "counter-reprint"].includes(action)) {
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) return send({ error: "Please sign in again." }, 401);
    const verifier = createClient(url, anon, { global: { headers: { Authorization: authHeader } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData } = await verifier.auth.getUser();
    if (!authData.user) return send({ error: "Your session has expired. Please sign in again." }, 401);
    const { data: operator } = await admin.from("qr_print_users").select("id,auth_user_id,display_name,email,station_id,active").eq("auth_user_id", authData.user.id).eq("active", true).maybeSingle();
    if (!operator) return send({ error: "This login is not enabled for QR se Print." }, 403);
    const { data: station } = await admin.from("qr_print_stations").select("id,name,enabled,is_open,selected_printer,selected_bw_printer,selected_color_printer,selected_bw_printers,selected_color_printers,auto_balance_enabled,printers,agent_last_seen,auto_print,shop_name,shop_address,shop_logo_path,default_expire_minutes,export_prefix,export_suffix").eq("id", operator.station_id).maybeSingle();
    if (!station || !station.enabled) return send({ error: "Your assigned counter is currently inactive. Contact the administrator." }, 403);
    if (action === "counter-create-photocopy") {
      const fileName = String(input.file_name || "photocopy.jpg").trim().slice(0, 160);
      const mime = String(input.mime_type || "");
      const size = Number(input.byte_size);
      const copies = Math.floor(Number(input.copies ?? 1));
      const paper = String(input.paper || "A4");
      const pageScaling = String(input.page_scaling || "fit");
      if (!["fit", "actual", "shrink"].includes(pageScaling)) return send({ error: "Invalid page scaling option." }, 400);
      if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return send({ error: "Please capture a JPG, PNG or WebP document image." }, 400);
      if (!Number.isFinite(size) || size < 16 || size > MAX_BYTES) return send({ error: "Scanned page must be smaller than 15 MB." }, 400);
      if (!Number.isFinite(copies) || copies < 1 || copies > 200) return send({ error: "Copies must be between 1 and 200." }, 400);
      if (!PAPERS.has(paper)) return send({ error: "Invalid paper size." }, 400);
      // Enforce the queue cap per assigned station. Fail closed if the count
      // cannot be verified, rather than allowing unbounded job creation.
      const pending = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("station_id", station.id).eq("status", "PENDING");
      if (pending.error) return send({ error: "Could not verify counter queue capacity. Please try again." }, 503);
      if ((pending.count || 0) >= MAX_PENDING_TOTAL) return send({ error: "Print queue is full. Please try again later." }, 429);
      const id = crypto.randomUUID();
      const safe = fileName.replace(/[^\w.-]+/g, "_").slice(-80) || "photocopy.jpg";
      const path = id + "/" + safe;
      const expMin = station.default_expire_minutes;
      const ins = await admin.from("qr_print_jobs").insert({
        id, customer_name: "Counter Photocopy", phone: null, file_name: fileName, file_path: path,
        mime_type: mime, byte_size: Math.floor(size), copies, paper,
        is_color: input.is_color === true, is_duplex: input.is_duplex === true,
        note: "Scanned by counter operator | page-scaling=" + pageScaling, status: "UPLOADING",
        submitter_hash: await sha256("counter-photocopy|" + operator.id),
        station_id: station.id, station_name: station.name, source_type: "COUNTER_PHOTOCOPY",
        expire_minutes: expMin, expires_at: expMin && expMin > 0 ? new Date(Date.now() + expMin * 60_000).toISOString() : null
      });
      if (ins.error) return send({ error: "Could not create photocopy job." }, 500);
      const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (signed.error || !signed.data) {
        await admin.from("qr_print_jobs").delete().eq("id", id);
        return send({ error: "Could not prepare the scanned page upload." }, 500);
      }
      return send({ success: true, job_id: id, path, token: signed.data.token });
    }
    if (action === "counter-session") {
      let shopLogoUrl: string | null = null;
      if (station.shop_logo_path) {
        const signedLogo = await admin.storage.from(BUCKET).createSignedUrl(station.shop_logo_path, 3600);
        if (!signedLogo.error && signedLogo.data?.signedUrl) shopLogoUrl = signedLogo.data.signedUrl;
      }
      return send({ user: { name: operator.display_name, email: operator.email }, station: { ...station, shop_logo_url: shopLogoUrl }, settings: stationSettings(station) });
    }
    if (action === "counter-upload-shop-logo") {
      const dataUrl = String(input.data_url || "");
      const mime = String(input.mime_type || "");
      const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
      if (!match || match[1] !== mime) return send({ error: "Choose a valid PNG, JPG or WebP image." }, 400);
      const raw = atob(match[2]);
      if (raw.length < 16 || raw.length > 2 * 1024 * 1024) return send({ error: "Logo must be between 16 bytes and 2 MB." }, 400);
      const bytes = new Uint8Array(raw.length);
      for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
      const valid = mime === "image/png" ? bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
        : mime === "image/jpeg" ? bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
        : String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
      if (!valid) return send({ error: "The selected file is not a valid image of the declared type." }, 400);
      const ext = mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : "webp";
      const path = "shop-logos/" + operator.station_id + "/logo." + ext;
      const uploaded = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: true, cacheControl: "3600" });
      if (uploaded.error) return send({ error: "Could not upload the logo. Please try again." }, 500);
      const saved = await admin.from("qr_print_stations").update({ shop_logo_path: path }).eq("id", operator.station_id).select("id,name,shop_logo_path").maybeSingle();
      if (saved.error || !saved.data) { await admin.storage.from(BUCKET).remove([path]); return send({ error: "Could not save the logo for this counter." }, 500); }
      const signed = await admin.storage.from(BUCKET).createSignedUrl(path, 3600);
      return send({ success: true, station: saved.data, logo_url: signed.data?.signedUrl || null });
    }
    if (action === "counter-remove-shop-logo") {
      const current = String(station.shop_logo_path || "");
      if (current) {
        const removed = await admin.storage.from(BUCKET).remove([current]);
        if (removed.error) return send({ error: "Could not remove the saved logo file." }, 500);
      }
      const cleared = await admin.from("qr_print_stations").update({ shop_logo_path: null }).eq("id", operator.station_id);
      if (cleared.error) return send({ error: "Could not clear the logo setting for this counter." }, 500);
      return send({ success: true });
    }
    if (action === "counter-get-services") {
      const [services,rules]=await Promise.all([
        admin.from("qr_print_services").select("service_key,label,enabled,price_paise,price_unit,sort_order").eq("station_id",operator.station_id).order("sort_order"),
        admin.from("qr_print_pricing_rules").select("rule_key,enabled,config").eq("station_id",operator.station_id)
      ]);
      if(services.error||rules.error)return send({error:"Could not load service pricing."},500);
      return send({services:services.data||[],rules:rules.data||[]});
    }
    if (action === "counter-save-services") {
      const services=Array.isArray(input.services)?input.services.slice(0,3):[];
      const allowed=new Set(["LAMINATION","SPIRAL_BINDING","STAPLING"]);
      for(const s of services)if(!allowed.has(String(s.service_key))||typeof s.enabled!=="boolean"||!Number.isSafeInteger(Number(s.price_paise))||Number(s.price_paise)<0||!["ORDER","COPY","PAGE"].includes(String(s.price_unit)))return send({error:"Invalid service or price."},400);
      const labels:any={LAMINATION:"Lamination",SPIRAL_BINDING:"Spiral Binding",STAPLING:"Stapling"};
      const rows=services.map((s:any,i:number)=>({station_id:operator.station_id,service_key:String(s.service_key),label:labels[String(s.service_key)],enabled:s.enabled,price_paise:Number(s.price_paise),price_unit:String(s.price_unit),sort_order:i,updated_at:new Date().toISOString()}));
      if(rows.length){const saved=await admin.from("qr_print_services").upsert(rows,{onConflict:"station_id,service_key"});if(saved.error)return send({error:"Could not save extra service prices."},500);}
      const rules=Array.isArray(input.rules)?input.rules.slice(0,2):[];
      for(const r of rules){if(!["BULK_DISCOUNT","LOYALTY"].includes(String(r.rule_key))||typeof r.enabled!=="boolean"||!r.config||typeof r.config!=="object")return send({error:"Invalid discount rule."},400);
        if(r.rule_key==="BULK_DISCOUNT"){const min=Number(r.config.minimum_copies),pct=Number(r.config.discount_percent);if(!Number.isInteger(min)||min<2||min>200||!Number.isFinite(pct)||pct<1||pct>50)return send({error:"Bulk discount must be 1–50% for 2–200 copies."},400);}
        else if(Number(r.config.free_after)!==10)return send({error:"Loyalty reward is fixed at 10 eligible prints."},400);
      }
      if(rules.length){const saved=await admin.from("qr_print_pricing_rules").upsert(rules.map((r:any)=>({station_id:operator.station_id,rule_key:r.rule_key,enabled:r.enabled,config:r.config,updated_at:new Date().toISOString()})),{onConflict:"station_id,rule_key"});if(saved.error)return send({error:"Could not save discount rules."},500);}
      return send({success:true});
    }
    if (action === "counter-save-settings") {
      // Scoped to this operator's own counter only -- never shared with other counters.
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (input.default_expire_minutes !== undefined) {
        const raw = input.default_expire_minutes;
        const v = raw === null || raw === "" ? null : Math.floor(Number(raw));
        if (v !== null && ![0, 60, 360, 1440, 10080].includes(v)) return send({ error: "Invalid default expiry option" }, 400);
        patch.default_expire_minutes = v;
      }
      if (input.export_prefix !== undefined) patch.export_prefix = cleanFix(input.export_prefix);
      if (input.export_suffix !== undefined) patch.export_suffix = cleanFix(input.export_suffix);
      const { data: updated, error } = await admin.from("qr_print_stations").update(patch).eq("id", operator.station_id).select("default_expire_minutes,export_prefix,export_suffix").maybeSingle();
      return error || !updated ? send({ error: "Could not save settings" }, 500) : send({ success: true, settings: stationSettings(updated) });
    }
    if (action === "counter-set-printers") {
      const bw = String(input.bw_printer || "").trim().slice(0, 120);
      const colour = String(input.color_printer || "").trim().slice(0, 120);
      const { data: live } = await admin.from("qr_print_stations").select("printers").eq("id", operator.station_id).maybeSingle();
      const available = Array.isArray(live?.printers) ? live.printers : [];
      if (!bw || !colour) return send({ error: "Select both the Black & White and Colour printers." }, 400);
      if (!available.includes(bw) || !available.includes(colour)) return send({ error: "Selected printer is not in the latest printer list. Refresh and select again." }, 400);
      const bwPool = Array.isArray(input.bw_printers) ? [...new Set(input.bw_printers.map((v: any) => String(v).trim()).filter(Boolean))].slice(0, 20) : [bw];
      const colorPool = Array.isArray(input.color_printers) ? [...new Set(input.color_printers.map((v: any) => String(v).trim()).filter(Boolean))].slice(0, 20) : [colour];
      const autoBalance = input.auto_balance_enabled === true;
      if (!bwPool.length || !colorPool.length || [...bwPool, ...colorPool].some((name: string) => !available.includes(name))) return send({ error: "One or more selected printers are not currently installed. Refresh and select again." }, 400);
      const updated = await admin.from("qr_print_stations").update({ selected_bw_printer: bw, selected_color_printer: colour, selected_bw_printers: bwPool, selected_color_printers: colorPool, auto_balance_enabled: autoBalance }).eq("id", operator.station_id)
        .select("id,name,enabled,selected_printer,selected_bw_printer,selected_color_printer,selected_bw_printers,selected_color_printers,auto_balance_enabled,printers,agent_last_seen,auto_print,shop_name,shop_address").maybeSingle();
      if (updated.error || !updated.data) return send({ error: "Could not save printer settings." }, 500);
      return send({ success: true, station: updated.data });
    }
    if (action === "counter-update-profile") {
      const shopName = String(input.shop_name ?? "").trim();
      const shopAddress = String(input.shop_address ?? "").trim();
      if (shopName.length > 100 || shopAddress.length > 300) return send({ error: "Shop name must be 100 characters or less and address 300 characters or less." }, 400);
      const updated = await admin.from("qr_print_stations").update({ shop_name: shopName || null, shop_address: shopAddress || null }).eq("id", operator.station_id).select("id,name,enabled,selected_printer,auto_print,shop_name,shop_address,shop_logo_path").maybeSingle();
      if (updated.error || !updated.data) return send({ error: "Could not save shop details for this counter." }, 500);
      return send({ success: true, station: updated.data });
    }
    if (action === "counter-set-auto-print") {
      if (typeof input.enabled !== "boolean") return send({ error: "Choose whether Auto Print should be on or off." }, 400);
      const updated = await admin.from("qr_print_stations").update({ auto_print: input.enabled }).eq("id", operator.station_id).select("id,name,enabled,selected_printer,auto_print").maybeSingle();
      if (updated.error || !updated.data) return send({ error: "Could not update Auto Print for this counter." }, 500);
      return send({ success: true, auto_print: updated.data.auto_print, station: updated.data });
    }
    if (action === "counter-set-open") {
      if (typeof input.is_open !== "boolean") return send({ error: "Choose whether the counter should be open or closed." }, 400);
      const updated = await admin.from("qr_print_stations").update({ is_open: input.is_open }).eq("id", operator.station_id).select("id,is_open").maybeSingle();
      if (updated.error || !updated.data) return send({ error: "Could not update the counter's open/closed status." }, 500);
      return send({ success: true, is_open: updated.data.is_open });
    }
    if (action === "counter-customer-history") {
      // Never pass user-controlled SQL-LIKE metacharacters to ilike. Search only
      // a bounded digit sequence so '%' and '_' cannot broaden customer results.
      const rawPhone = String(input.phone || "");
      const phone = rawPhone.replace(/\\D/g, "").slice(0, 15);
      if (phone.length < 5) return send({ error: "Enter at least 5 digits of the phone number." }, 400);
      const { data, error } = await admin.from("qr_print_jobs")
        .select("id,customer_name,file_name,copies,paper,is_color,is_duplex,status,created_at,printed_at,token_no,phone")
        .eq("station_id", operator.station_id).neq("status", "UPLOADING").ilike("phone", "%" + phone + "%")
        .order("created_at", { ascending: false }).limit(50);
      if (error) return send({ error: "Could not search print history." }, 500);
      return send({ jobs: data || [] });
    }
    if (action === "counter-report") {
      const day = /^\d{4}-\d{2}-\d{2}$/;
      const from = day.test(String(input.from || "")) ? String(input.from) : new Date(Date.now() - 6 * 86400_000).toISOString().slice(0, 10);
      const to = day.test(String(input.to || "")) ? String(input.to) : new Date().toISOString().slice(0, 10);
      const start = new Date(from + "T00:00:00+05:30").toISOString();
      const end = new Date(new Date(to + "T00:00:00+05:30").getTime() + 86400_000).toISOString();
      const jobs = await admin.from("qr_print_jobs").select("id,customer_name,file_name,copies,paper,is_color,is_duplex,status,printer_name,error_message,created_at,printed_at,token_no,printed_by,rating")
        .eq("station_id", operator.station_id).neq("status", "UPLOADING").gte("created_at", start).lt("created_at", end)
        .order("created_at", { ascending: false }).limit(1000);
      const events = await admin.from("qr_print_events").select("job_id,customer_name,file_name,event,printer_name,detail,created_at")
        .eq("station_id", operator.station_id).gte("created_at", start).lt("created_at", end)
        .order("created_at", { ascending: false }).limit(1500);
      if (jobs.error || events.error) return send({ error: "Could not load this counter's report." }, 500);
      return send({ from, to, station: { id: station.id, name: station.name }, jobs: jobs.data || [], events: events.data || [] });
    }
    if (action === "counter-queue") {
      await sweepExpired();
      const { data, error } = await admin.from("qr_print_jobs").select("id,customer_name,phone,file_name,mime_type,byte_size,copies,paper,is_color,is_duplex,note,status,created_at,printed_at,printer_name,error_message,release,file_deleted_at,station_id,station_name,token_no,printed_by").eq("station_id", operator.station_id).neq("status", "UPLOADING").order("created_at", { ascending: false }).limit(200);
      if (error) return send({ error: "Could not load this counter's queue." }, 500);
      const health = await admin.from("qr_print_printer_status").select("printer_name,state,paper_level_percent,toner_level_percent,supplies,status_detail,queue_length,checked_at").eq("station_id", operator.station_id).order("printer_name");
      const jobs = data || [];
      return send({ station, jobs, printer_status: health.error ? [] : (health.data || []), summary: { pending: jobs.filter((j: any) => j.status === "PENDING").length, printing: jobs.filter((j: any) => j.status === "PRINTING").length, printed: jobs.filter((j: any) => j.status === "PRINTED").length, failed: jobs.filter((j: any) => j.status === "FAILED").length } });
    }
    const jobId = String(input.id || "");
    if (!UUID.test(jobId)) return send({ error: "Invalid request." }, 400);
    const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,file_name,mime_type,customer_name,phone,source_type,pricing_snapshot,status,printer_name,file_deleted_at,station_id,station_name,expire_minutes").eq("id", jobId).eq("station_id", operator.station_id).maybeSingle();
    if (!job) return send({ error: "This request does not belong to your counter." }, 404);
    const log = (event: string, detail?: string) => admin.from("qr_print_events").insert({ job_id: job.id, customer_name: job.customer_name, file_name: job.file_name, event, printer_name: job.printer_name, station_name: job.station_name, station_id: job.station_id || null, detail: detail || null });
    if (action === "counter-signed-url") {
      if (job.file_deleted_at) return send({ error: "The uploaded file has already been deleted." }, 410);
      const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 300);
      return error || !data ? send({ error: "Could not open file." }, 500) : send({ url: data.signedUrl, mime_type: job.mime_type, file_name: job.file_name });
    }
    if (action === "counter-print-now") {
      if (job.status !== "PENDING") return send({ error: "Only pending requests can be released to the printer." }, 400);
      const { error } = await admin.from("qr_print_jobs").update({ release: true }).eq("id", job.id).eq("station_id", operator.station_id).eq("status", "PENDING");
      if (!error) await log("RELEASED", "Released by counter user " + operator.display_name);
      return error ? send({ error: "Could not release this request." }, 500) : send({ success: true });
    }
    if (action === "counter-mark-printed") {
      if (!["PENDING", "FAILED"].includes(job.status)) return send({ error: "Only pending or failed requests can be marked printed." }, 400);
      if (job.pricing_snapshot?.free_print_reward === true) {
        const phoneHash = await loyaltyPhoneHash(job.phone);
        const reserved = phoneHash ? await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: operator.station_id, p_job_id: job.id, p_phone_hash: phoneHash }) : { error: true, data: null };
        if (reserved.error || reserved.data?.reserved !== true) return send({ error: "The free-print reward could not be confirmed. Check the customer's loyalty balance before marking printed." }, 409);
      }
      const { error } = await admin.from("qr_print_jobs").update({ status: "PRINTED", printed_at: new Date().toISOString(), release: false, printed_by: operator.display_name }).eq("id", job.id).eq("station_id", operator.station_id);
      if (!error) {
        await log("MARKED_PRINTED", "Marked printed by counter user " + operator.display_name);
        await settleLoyaltyAndEarn(job);
      }
      if (!error && job.expire_minutes === 0 && !job.file_deleted_at) await purgeFiles([job], "Deleted right after printing (customer choice)");
      return error ? send({ error: "Could not update request." }, 500) : send({ success: true });
    }
    if (action === "counter-reprint") {
      if (!["PRINTED", "FAILED"].includes(job.status) || job.file_deleted_at) return send({ error: "This request cannot be reprinted because it is not finished or its file was deleted." }, 400);
      const { error } = await admin.from("qr_print_jobs").update({ status: "PENDING", release: true, error_message: null, printed_at: null, printed_by: null, rating: null }).eq("id", job.id).eq("station_id", operator.station_id);
      if (error) return send({ error: "Could not re-queue request." }, 500);
      if (job.pricing_snapshot?.free_print_reward === true && job.phone) {
        const phoneHash = await loyaltyPhoneHash(job.phone);
        const reserved = phoneHash ? await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: operator.station_id, p_job_id: job.id, p_phone_hash: phoneHash }) : { error: true, data: null };
        if (reserved.error || reserved.data?.reserved !== true) {
          await admin.from("qr_print_jobs").update({ status: "FAILED", release: false, error_message: "Free-print reward could not be re-reserved. Please create a new request." }).eq("id", job.id).eq("station_id", operator.station_id);
          return send({ error: "Free-print reward could not be re-reserved. Please create a new request." }, 409);
        }
      }
      await log("REPRINT", "Re-queued by counter user " + operator.display_name);
      return send({ success: true });
    }
  }

  /* ---------------- Admin ---------------- */
  const auth = req.headers.get("Authorization") || "";
  let isAdmin = false;
  if (auth.startsWith("Bearer ")) {
    const verifier = createClient(url, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false, autoRefreshToken: false } });
    const { data } = await verifier.auth.getUser();
    if (data.user?.email) {
      const { data: row, error } = await admin.from("admin_users").select("email").ilike("email", data.user.email).eq("active", true).eq("role", "SUPER_ADMIN").maybeSingle();
      isAdmin = !error && !!row;
    }
  }
  if (!["admin-list", "signed-url", "mark-printed", "delete-job", "print-now", "reprint", "move-job", "get-settings", "save-settings", "stations-list", "station-create", "station-update", "station-delete", "rotate-agent-key", "get-agent-key", "report", "users-list", "user-create", "user-update", "user-reset-password", "user-delete"].includes(action)) return send({ error: "Unsupported action" }, 400);
  if (!isAdmin) return send({ error: "Admin permission required" }, 403);

  if (action === "users-list") {
    const { data, error } = await admin.from("qr_print_users").select("id,auth_user_id,display_name,email,station_id,active,created_at,updated_at").order("created_at", { ascending: true });
    if (error) return send({ error: "Could not load QR Print users" }, 500);
    const ids = (data || []).map((u: any) => u.station_id).filter(Boolean);
    const { data: st } = ids.length ? await admin.from("qr_print_stations").select("id,name").in("id", ids) : { data: [] };
    const names = new Map((st || []).map((x: any) => [x.id, x.name]));
    return send({ users: (data || []).map((u: any) => ({ ...u, station_name: names.get(u.station_id) || "Unassigned" })) });
  }
  if (action === "user-create") {
    const displayName = String(input.display_name || "").trim().slice(0, 80);
    const email = String(input.email || "").trim().toLowerCase();
    const password = String(input.password || "");
    const stationId = String(input.station_id || "");
    if (displayName.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || password.length < 12 || password.length > 128 || !UUID.test(stationId)) {
      return send({ error: "Enter a name, valid email, password of at least 12 characters, and an assigned counter." }, 400);
    }
    const { data: station } = await admin.from("qr_print_stations").select("id").eq("id", stationId).eq("enabled", true).maybeSingle();
    if (!station) return send({ error: "Choose an active counter." }, 400);
    const created = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { display_name: displayName } });
    if (created.error || !created.data.user) return send({ error: created.error?.message || "Could not create login." }, 400);
    const ins = await admin.from("qr_print_users").insert({ auth_user_id: created.data.user.id, display_name: displayName, email, station_id: stationId, active: true });
    if (ins.error) {
      await admin.auth.admin.deleteUser(created.data.user.id);
      return send({ error: "Could not save QR Print user. The login creation was rolled back." }, 500);
    }
    return send({ success: true });
  }
  if (action === "user-update") {
    const id = String(input.id || "");
    if (!UUID.test(id)) return send({ error: "Invalid user." }, 400);
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.display_name !== undefined) {
      const name = String(input.display_name || "").trim();
      if (name.length < 2 || name.length > 80) return send({ error: "Name must be 2 to 80 characters." }, 400);
      patch.display_name = name;
    }
    if (input.station_id !== undefined) {
      const sid = String(input.station_id || "");
      const { data: st } = await admin.from("qr_print_stations").select("id").eq("id", sid).eq("enabled", true).maybeSingle();
      if (!st) return send({ error: "Choose an active counter." }, 400);
      patch.station_id = sid;
    }
    if (input.active !== undefined) patch.active = input.active === true;
    const { error } = await admin.from("qr_print_users").update(patch).eq("id", id);
    return error ? send({ error: "Could not update user." }, 500) : send({ success: true });
  }
  if (action === "user-delete") {
    const id = String(input.id || "");
    if (!UUID.test(id)) return send({ error: "Invalid user." }, 400);
    const { data: row, error: lookupError } = await admin.from("qr_print_users").select("id,auth_user_id").eq("id", id).maybeSingle();
    if (lookupError) return send({ error: "Could not verify this user." }, 500);
    if (!row) return send({ error: "User not found." }, 404);
    // Auth deletion cascades to qr_print_users.auth_user_id and releases the counter assignment.
    const removed = await admin.auth.admin.deleteUser(row.auth_user_id);
    return removed.error ? send({ error: "Could not permanently delete this user. No counter assignment was removed." }, 500) : send({ success: true });
  }
  if (action === "user-reset-password") {
    const id = String(input.id || ""), password = String(input.password || "");
    if (!UUID.test(id) || password.length < 12 || password.length > 128) return send({ error: "Temporary password must be at least 12 characters." }, 400);
    const { data: row } = await admin.from("qr_print_users").select("auth_user_id").eq("id", id).maybeSingle();
    if (!row) return send({ error: "User not found." }, 404);
    const { error } = await admin.auth.admin.updateUserById(row.auth_user_id, { password });
    return error ? send({ error: "Could not reset password." }, 500) : send({ success: true });
  }

  if (action === "admin-list") {
    await sweepExpired();
    // Drop abandoned uploads (never finalized) older than 1 hour.
    const stale = await admin.from("qr_print_jobs").select("id,file_path,station_id").eq("status", "UPLOADING").lt("created_at", new Date(Date.now() - 3600_000).toISOString()).limit(100);
    if (stale.data?.length) {
      for (const j of stale.data) if (j.station_id) await releaseLoyaltyReward(j.station_id, j.id);
      await admin.storage.from(BUCKET).remove(stale.data.map((j: any) => j.file_path));
      await admin.from("qr_print_jobs").delete().in("id", stale.data.map((j: any) => j.id));
    }
    const { data, error } = await admin.from("qr_print_jobs")
      .select("id,customer_name,phone,file_name,mime_type,byte_size,copies,paper,is_color,is_duplex,note,status,created_at,printed_at,printer_name,error_message,attempts,release,file_deleted_at,station_id,station_name")
      .neq("status", "UPLOADING").order("created_at", { ascending: false }).limit(200);
    if (error) return send({ error: "Could not load print queue" }, 500);
    return send({ jobs: data || [] });
  }

  if (action === "get-settings") {
    // Default document expiry + export file name prefix/suffix now live per-counter
    // on qr_print_stations (see counter-save-settings); this only covers file retention.
    const selected = await admin.from("qr_print_settings").select("file_retention").eq("id", true).maybeSingle();
    if (selected.error) {
      console.error("QR Print settings read failed:", selected.error.code, selected.error.message);
      return send({ error: "Could not load PrintSetu settings. Please check the QR Print settings migration.", code: selected.error.code || "SETTINGS_READ_FAILED" }, 500);
    }
    let data = selected.data;
    // Recover safely if the singleton settings row is missing. Keep defaults only;
    // never overwrite an existing configuration.
    if (!data) {
      const created = await admin.from("qr_print_settings").upsert({ id: true }, { onConflict: "id", ignoreDuplicates: true });
      if (created.error) {
        console.error("QR Print settings row initialization failed:", created.error.code, created.error.message);
        return send({ error: "Could not initialize PrintSetu settings.", code: created.error.code || "SETTINGS_INIT_FAILED" }, 500);
      }
      const retry = await admin.from("qr_print_settings").select("file_retention").eq("id", true).maybeSingle();
      if (retry.error || !retry.data) {
        console.error("QR Print settings retry failed:", retry.error?.code, retry.error?.message || "settings row missing");
        return send({ error: "PrintSetu settings are not available. Please verify the database migration.", code: retry.error?.code || "SETTINGS_ROW_MISSING" }, 500);
      }
      data = retry.data;
    }
    return send({ file_retention: data.file_retention || "DAYS_7" });
  }
  if (action === "save-settings") {
    const retention = String(input.file_retention || "DAYS_7");
    if (!["NOW", "DAYS_7", "DAYS_30", "KEEP"].includes(retention)) return send({ error: "Invalid file retention option" }, 400);
    const { error } = await admin.from("qr_print_settings").upsert({ id: true, file_retention: retention, updated_at: new Date().toISOString() }, { onConflict: "id" });
    if (error) {
      console.error("QR Print settings save failed:", error.code, error.message);
      return send({ error: "Could not save PrintSetu settings.", code: error.code || "SETTINGS_SAVE_FAILED" }, 500);
    }
    return send({ success: true });
  }

  /* ---- Counters (one per PC / printer) ---- */
  if (action === "stations-list") {
    const { data, error } = await admin.from("qr_print_stations").select("id,name,enabled,is_open,selected_printer,auto_print,printers,printer_local,agent_key_hash,agent_key_plain,agent_last_seen,created_at").order("created_at", { ascending: true });
    if (error) return send({ error: "Could not load counters" }, 500);
    const open = await admin.from("qr_print_jobs").select("station_id,status").in("status", ["PENDING", "PRINTING"]);
    const count: Record<string, number> = {};
    for (const j of open.data || []) if (j.station_id) count[j.station_id] = (count[j.station_id] || 0) + 1;
    const assigned = await admin.from("qr_print_users").select("station_id").not("station_id", "is", null);
    if (assigned.error) return send({ error: "Could not load counter assignments." }, 500);
    const userCount: Record<string, number> = {};
    for (const u of assigned.data || []) userCount[u.station_id] = (userCount[u.station_id] || 0) + 1;
    const now = Date.now();
    return send({ stations: (data || []).map((r: any) => ({ id: r.id, name: r.name, enabled: r.enabled, is_open: r.is_open !== false, selected_printer: r.selected_printer, auto_print: r.auto_print, printers: r.printers, printer_local: !!r.printer_local, has_agent_key: !!r.agent_key_hash, has_stored_key: !!r.agent_key_plain, agent_last_seen: r.agent_last_seen, agent_online: !!r.agent_last_seen && now - new Date(r.agent_last_seen).getTime() < 60_000, open_jobs: count[r.id] || 0, assigned_users: userCount[r.id] || 0 })) });
  }
  if (action === "station-create") {
    const name = String(input.name || "").trim();
    if (name.length < 2 || name.length > 60) return send({ error: "Counter name must be 2 to 60 characters" }, 400);
    const total = await admin.from("qr_print_stations").select("id", { count: "exact", head: true });
    if ((total.count || 0) >= 20) return send({ error: "You can add up to 20 counters" }, 400);
    const { data, error } = await admin.from("qr_print_stations").insert({ name }).select("id").maybeSingle();
    return error || !data ? send({ error: "Could not create counter" }, 500) : send({ success: true, id: data.id });
  }
  if (action === "station-update" || action === "station-delete" || action === "rotate-agent-key" || action === "get-agent-key") {
    const sid = String(input.id || "");
    if (!UUID.test(sid)) return send({ error: "Invalid request" }, 400);
    const { data: cur } = await admin.from("qr_print_stations").select("id,name,printers").eq("id", sid).maybeSingle();
    if (!cur) return send({ error: "Counter not found" }, 404);
    if (action === "get-agent-key") {
      const { data: kr } = await admin.from("qr_print_stations").select("agent_key_plain").eq("id", sid).maybeSingle();
      return kr?.agent_key_plain ? send({ agent_key: kr.agent_key_plain }) : send({ error: "Is counter ki key stored nahi hai. \"New agent key\" se nayi key banayein." }, 404);
    }
    if (action === "rotate-agent-key") {
      const raw = crypto.getRandomValues(new Uint8Array(24));
      const agentKey = "qpa_" + Array.from(raw).map((b) => b.toString(16).padStart(2, "0")).join("");
      const { error } = await admin.from("qr_print_stations").update({ agent_key_hash: await sha256(agentKey), agent_key_plain: agentKey, agent_last_seen: null, updated_at: new Date().toISOString() }).eq("id", sid);
      return error ? send({ error: "Could not create key" }, 500) : send({ agent_key: agentKey });
    }
    if (action === "station-delete") {
      const assigned = await admin.from("qr_print_users").select("id", { count: "exact", head: true }).eq("station_id", sid);
      if (assigned.error) return send({ error: "Could not verify assigned users. Counter was not deleted." }, 500);
      if ((assigned.count || 0) > 0) return send({ error: "Is counter par " + assigned.count + " user(s) assigned hain. Users tab me unhe doosre active counter par shift karein ya permanently delete karein. Counter abhi delete nahi hua.", assigned_users: assigned.count }, 400);
      const open = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("station_id", sid).in("status", ["PENDING", "PRINTING"]);
      if ((open.count || 0) > 0) return send({ error: "This counter still has pending jobs. Move or finish them first." }, 400);
      const { error } = await admin.from("qr_print_stations").delete().eq("id", sid);
      return error ? send({ error: "Could not delete counter" }, 500) : send({ success: true });
    }
    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (input.name !== undefined) {
      const name = String(input.name).trim();
      if (name.length < 2 || name.length > 60) return send({ error: "Counter name must be 2 to 60 characters" }, 400);
      patch.name = name;
    }
    if (input.enabled !== undefined) patch.enabled = input.enabled === true;
    if (input.auto_print !== undefined) patch.auto_print = input.auto_print === true;
    if (input.selected_printer !== undefined) {
      const printer = String(input.selected_printer || "").trim().slice(0, 120);
      if (printer && !(Array.isArray(cur.printers) && cur.printers.includes(printer))) return send({ error: "Choose a printer reported by this counter's print agent" }, 400);
      patch.selected_printer = printer || null;
    }
    const { error } = await admin.from("qr_print_stations").update(patch).eq("id", sid);
    if (!error && patch.name) await admin.from("qr_print_jobs").update({ station_name: patch.name }).eq("station_id", sid);
    if (!error && patch.name) await admin.from("qr_print_events").update({ station_name: patch.name }).eq("station_id", sid);
    return error ? send({ error: "Could not update counter" }, 500) : send({ success: true });
  }
  if (action === "report") {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = day.test(String(input.from || "")) ? String(input.from) : new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const to = day.test(String(input.to || "")) ? String(input.to) : new Date().toISOString().slice(0, 10);
    const start = new Date(from + "T00:00:00+05:30").toISOString(), end = new Date(new Date(to + "T00:00:00+05:30").getTime() + 86400_000).toISOString();
    const jobs = await admin.from("qr_print_jobs").select("id,customer_name,phone,file_name,copies,paper,is_color,is_duplex,status,printer_name,error_message,attempts,created_at,printed_at,station_name").neq("status", "UPLOADING").gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).limit(2000);
    const events = await admin.from("qr_print_events").select("id,job_id,customer_name,file_name,event,printer_name,station_name,detail,created_at").gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).limit(3000);
    if (jobs.error || events.error) return send({ error: "Could not load report" }, 500);
    return send({ from, to, jobs: jobs.data, events: events.data });
  }

  const id = String(input.id || "");
  if (!UUID.test(id)) return send({ error: "Invalid request" }, 400);
  const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,file_name,mime_type,customer_name,phone,source_type,pricing_snapshot,status,printer_name,file_deleted_at,station_id,station_name,expire_minutes").eq("id", id).maybeSingle();
  if (!job) return send({ error: "Job not found" }, 404);

  if (action === "signed-url") {
    if (job.file_deleted_at) return send({ error: "This file was deleted after printing. Ask the customer to send it again." }, 410);
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 600);
    if (error || !data) return send({ error: "Could not open file" }, 500);
    return send({ url: data.signedUrl, mime_type: job.mime_type, file_name: job.file_name });
  }
  const ev = (event: string, detail?: string) => admin.from("qr_print_events").insert({ job_id: job.id, customer_name: job.customer_name, file_name: job.file_name, event, printer_name: job.printer_name, station_name: job.station_name, station_id: job.station_id || null, detail: detail || null });
  if (action === "mark-printed") {
    if (job.pricing_snapshot?.free_print_reward === true && job.status !== "PRINTED") {
      const phoneHash = await loyaltyPhoneHash(job.phone);
      const reserved = phoneHash ? await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: job.station_id, p_job_id: job.id, p_phone_hash: phoneHash }) : { error: true, data: null };
      if (reserved.error || reserved.data?.reserved !== true) return send({ error: "The free-print reward could not be confirmed. Check the customer's loyalty balance before marking printed." }, 409);
    }
    const { error } = await admin.from("qr_print_jobs").update({ status: "PRINTED", printed_at: new Date().toISOString(), release: false }).eq("id", id);
    if (!error) {
      await ev("MARKED_PRINTED", "Marked printed manually by admin");
      await settleLoyaltyAndEarn(job);
      const { data: st } = await admin.from("qr_print_settings").select("file_retention").eq("id", true).maybeSingle();
      if ((st?.file_retention === "NOW" || job.expire_minutes === 0) && !job.file_deleted_at) await purgeFiles([job], "Deleted right after printing (setting)");
    }
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  if (action === "print-now") {
    if (job.status !== "PENDING") return send({ error: "Only pending jobs can be sent to the printer" }, 400);
    if (!job.station_id) return send({ error: "This job has no counter. Move it to a counter first." }, 400);
    const { error } = await admin.from("qr_print_jobs").update({ release: true }).eq("id", id);
    if (!error) await ev("RELEASED", "Sent to printer by admin");
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  if (action === "move-job") {
    if (!["PENDING", "FAILED"].includes(job.status)) return send({ error: "Only pending or failed jobs can be moved" }, 400);
    if (job.file_deleted_at) return send({ error: "The file was deleted, so this job cannot be moved." }, 410);
    const target = String(input.station_id || "");
    if (!UUID.test(target)) return send({ error: "Invalid request" }, 400);
    const { data: dest } = await admin.from("qr_print_stations").select("id,name").eq("id", target).maybeSingle();
    if (!dest) return send({ error: "Counter not found" }, 404);
    const { error } = await admin.from("qr_print_jobs").update({ station_id: dest.id, station_name: dest.name, status: "PENDING", error_message: null, printed_at: null, printer_name: null }).eq("id", id);
    if (!error) await admin.from("qr_print_events").insert({ job_id: job.id, customer_name: job.customer_name, file_name: job.file_name, event: "MOVED", station_name: dest.name, station_id: dest.id, detail: "Moved from " + (job.station_name || "no counter") + " to " + dest.name });
    return error ? send({ error: "Could not move job" }, 500) : send({ success: true });
  }
  if (action === "reprint") {
    if (!["PRINTED", "FAILED"].includes(job.status)) return send({ error: "Job is not finished yet" }, 400);
    if (job.file_deleted_at) return send({ error: "The file was deleted after printing, so it cannot be reprinted. Ask the customer to send it again." }, 410);
    if (!job.station_id) return send({ error: "This job has no counter. Move it to a counter first." }, 400);
    const { error } = await admin.from("qr_print_jobs").update({ status: "PENDING", release: true, error_message: null, printed_at: null }).eq("id", id);
    if (error) return send({ error: "Could not update job" }, 500);
    if (job.pricing_snapshot?.free_print_reward === true && job.phone) {
      const phoneHash = await loyaltyPhoneHash(job.phone);
      const reserved = phoneHash ? await admin.rpc("printsetu_reserve_loyalty_reward", { p_station_id: job.station_id, p_job_id: job.id, p_phone_hash: phoneHash }) : { error: true, data: null };
      if (reserved.error || reserved.data?.reserved !== true) {
        await admin.from("qr_print_jobs").update({ status: "FAILED", release: false, error_message: "Free-print reward could not be re-reserved. Please create a new request." }).eq("id", id);
        return send({ error: "Free-print reward could not be re-reserved. Please create a new request." }, 409);
      }
    }
    await ev("REPRINT", "Re-queued by admin");
    return send({ success: true });
  }
  // delete-job
  await ev("DELETED");
  if (job.station_id) await releaseLoyaltyReward(job.station_id, job.id);
  await admin.storage.from(BUCKET).remove([job.file_path]);
  const { error } = await admin.from("qr_print_jobs").delete().eq("id", id);
  return error ? send({ error: "Could not delete job" }, 500) : send({ success: true });
});
