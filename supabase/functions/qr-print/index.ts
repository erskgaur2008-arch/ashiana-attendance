import { createClient } from "npm:@supabase/supabase-js@2.45.4";

// QR se Print.
// Public actions (no login):  create-upload, finalize  -> used by print.html
// Admin actions (SUPER_ADMIN): admin-list, signed-url, mark-printed, delete-job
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

  /* ---------------- Public: customer upload ---------------- */
  if (action === "create-upload") {
    const name = String(input.customer_name || "").trim();
    const phone = String(input.phone || "").trim().slice(0, 20);
    const fileName = String(input.file_name || "").trim().slice(0, 200);
    const mime = String(input.mime_type || "");
    const size = Number(input.byte_size);
    const copies = Math.floor(Number(input.copies));
    const paper = String(input.paper || "A4");
    const note = String(input.note || "").trim().slice(0, 500);
    if (name.length < 2 || name.length > 80 || !fileName) return send({ error: "Please enter your name and choose a file" }, 400);
    if (!MIME_ALLOWED.has(mime)) return send({ error: "This file type is not allowed. Use PDF, photo, Word, PowerPoint or text." }, 400);
    if (!Number.isFinite(size) || size <= 0 || size > MAX_BYTES) return send({ error: "File must be smaller than 15 MB" }, 400);
    if (!Number.isFinite(copies) || copies < 1 || copies > 200) return send({ error: "Copies must be between 1 and 200" }, 400);
    if (!PAPERS.has(paper)) return send({ error: "Invalid paper size" }, 400);

    const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "unknown";
    const submitter = await sha256("qr-print|" + ip + "|" + (req.headers.get("user-agent") || ""));
    const since = new Date(Date.now() - 3600_000).toISOString();
    const recent = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("submitter_hash", submitter).gte("created_at", since);
    if (recent.error) return send({ error: "Could not check upload limit" }, 500);
    if ((recent.count || 0) >= MAX_JOBS_PER_HOUR) return send({ error: "Too many uploads. Please try again later." }, 429);
    const pending = await admin.from("qr_print_jobs").select("id", { count: "exact", head: true }).eq("status", "PENDING");
    if (!pending.error && (pending.count || 0) >= MAX_PENDING_TOTAL) return send({ error: "Print queue is full. Please visit the office." }, 429);

    const id = crypto.randomUUID();
    const safe = fileName.replace(/[^\w.\-]+/g, "_").slice(-80) || "file";
    const path = id + "/" + safe;
    const ins = await admin.from("qr_print_jobs").insert({
      id, customer_name: name, phone: phone || null, file_name: fileName, file_path: path, mime_type: mime,
      byte_size: Math.floor(size), copies, paper, is_color: input.is_color === true, is_duplex: input.is_duplex === true,
      note: note || null, status: "UPLOADING", submitter_hash: submitter,
    });
    if (ins.error) return send({ error: "Could not start upload" }, 500);
    const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (signed.error || !signed.data) {
      await admin.from("qr_print_jobs").delete().eq("id", id);
      return send({ error: "Could not start upload" }, 500);
    }
    return send({ success: true, job_id: id, path, token: signed.data.token });
  }

  if (action === "finalize") {
    const id = String(input.job_id || "");
    if (!UUID.test(id)) return send({ error: "Invalid request" }, 400);
    const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,mime_type,byte_size,status").eq("id", id).maybeSingle();
    if (!job || job.status !== "UPLOADING") return send({ error: "Upload not found" }, 404);
    const fail = async (msg: string, code = 400) => {
      await admin.storage.from(BUCKET).remove([job.file_path]);
      await admin.from("qr_print_jobs").delete().eq("id", id);
      return send({ error: msg }, code);
    };
    const signed = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 60);
    if (signed.error || !signed.data) return fail("File was not uploaded. Please try again.");
    let head: Uint8Array;
    try {
      const r = await fetch(signed.data.signedUrl, { headers: { Range: "bytes=0-15" } });
      if (!r.ok) return fail("File was not uploaded. Please try again.");
      head = new Uint8Array(await r.arrayBuffer());
    } catch { return fail("Could not verify the file. Please try again.", 500); }
    if (!head.length || !signatureOk(job.mime_type, head)) return fail("File content does not match its type.");
    const upd = await admin.from("qr_print_jobs").update({ status: "PENDING" }).eq("id", id).eq("status", "UPLOADING");
    if (upd.error) return send({ error: "Could not save your request" }, 500);
    return send({ success: true });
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
  if (!["admin-list", "signed-url", "mark-printed", "delete-job"].includes(action)) return send({ error: "Unsupported action" }, 400);
  if (!isAdmin) return send({ error: "Admin permission required" }, 403);

  if (action === "admin-list") {
    // Drop abandoned uploads (never finalized) older than 1 hour.
    const stale = await admin.from("qr_print_jobs").select("id,file_path").eq("status", "UPLOADING").lt("created_at", new Date(Date.now() - 3600_000).toISOString()).limit(100);
    if (stale.data?.length) {
      await admin.storage.from(BUCKET).remove(stale.data.map((j: any) => j.file_path));
      await admin.from("qr_print_jobs").delete().in("id", stale.data.map((j: any) => j.id));
    }
    const { data, error } = await admin.from("qr_print_jobs")
      .select("id,customer_name,phone,file_name,mime_type,byte_size,copies,paper,is_color,is_duplex,note,status,created_at,printed_at")
      .neq("status", "UPLOADING").order("created_at", { ascending: false }).limit(200);
    if (error) return send({ error: "Could not load print queue" }, 500);
    return send({ jobs: data || [] });
  }

  const id = String(input.id || "");
  if (!UUID.test(id)) return send({ error: "Invalid request" }, 400);
  const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,file_name,mime_type").eq("id", id).maybeSingle();
  if (!job) return send({ error: "Job not found" }, 404);

  if (action === "signed-url") {
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 600);
    if (error || !data) return send({ error: "Could not open file" }, 500);
    return send({ url: data.signedUrl, mime_type: job.mime_type, file_name: job.file_name });
  }
  if (action === "mark-printed") {
    const { error } = await admin.from("qr_print_jobs").update({ status: "PRINTED", printed_at: new Date().toISOString() }).eq("id", id);
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  // delete-job
  await admin.storage.from(BUCKET).remove([job.file_path]);
  const { error } = await admin.from("qr_print_jobs").delete().eq("id", id);
  return error ? send({ error: "Could not delete job" }, 500) : send({ success: true });
});
