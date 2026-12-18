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
    await admin.from("qr_print_events").insert(rows.map((r) => ({ job_id: r.id, customer_name: r.customer_name, file_name: r.file_name, event: "FILE_DELETED", printer_name: r.printer_name || null, detail })));
  };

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
    const meta = await admin.from("qr_print_jobs").select("customer_name,file_name").eq("id", id).maybeSingle();
    await admin.from("qr_print_events").insert({ job_id: id, customer_name: meta.data?.customer_name, file_name: meta.data?.file_name, event: "UPLOADED" });
    return send({ success: true });
  }

  /* ---------------- Print agent (school computer) ---------------- */
  if (action === "agent-poll" || action === "agent-report") {
    const agentKey = String(req.headers.get("x-agent-key") || "");
    const { data: settings } = await admin.from("qr_print_settings").select("*").eq("id", true).maybeSingle();
    if (!settings?.agent_key_hash || agentKey.length < 20 || (await sha256(agentKey)) !== settings.agent_key_hash) return send({ error: "Invalid agent key" }, 401);
    const log = (row: Record<string, unknown>) => admin.from("qr_print_events").insert(row);

    if (action === "agent-poll") {
      const printers = Array.isArray(input.printers) ? input.printers.map((p) => String(p).slice(0, 120)).filter(Boolean).slice(0, 50) : settings.printers;
      await admin.from("qr_print_settings").update({ printers, agent_last_seen: new Date().toISOString() }).eq("id", true);
      // Jobs stuck in PRINTING (agent crashed) are failed after 5 minutes.
      const stuck = await admin.from("qr_print_jobs").select("id,customer_name,file_name,printer_name").eq("status", "PRINTING").lt("started_at", new Date(Date.now() - 300_000).toISOString()).limit(20);
      for (const j of stuck.data || []) {
        await admin.from("qr_print_jobs").update({ status: "FAILED", error_message: "Agent did not report back (timed out)" }).eq("id", j.id).eq("status", "PRINTING");
        await log({ job_id: j.id, customer_name: j.customer_name, file_name: j.file_name, event: "FAILED", printer_name: j.printer_name, detail: "Agent did not report back (timed out)" });
      }
      const keepDays = ({ DAYS_7: 7, DAYS_30: 30 } as Record<string, number>)[settings.file_retention];
      if (keepDays) {
        const old = await admin.from("qr_print_jobs").select("id,file_path,customer_name,file_name,printer_name").eq("status", "PRINTED").is("file_deleted_at", null).lt("printed_at", new Date(Date.now() - keepDays * 86400_000).toISOString()).limit(50);
        await purgeFiles(old.data || [], "Auto-deleted " + keepDays + " days after printing");
      }
      if (!settings.selected_printer) return send({ job: null, reason: "no-printer-selected" });
      const { data: pending } = await admin.from("qr_print_jobs").select("*").eq("status", "PENDING").order("created_at", { ascending: true }).limit(10);
      const next = (pending || []).find((j: any) => settings.auto_print || j.release);
      if (!next) return send({ job: null });
      const claim = await admin.from("qr_print_jobs").update({ status: "PRINTING", printer_name: settings.selected_printer, started_at: new Date().toISOString(), attempts: next.attempts + 1, error_message: null }).eq("id", next.id).eq("status", "PENDING").select("id").maybeSingle();
      if (!claim.data) return send({ job: null }); // another poll took it
      const signed = await admin.storage.from(BUCKET).createSignedUrl(next.file_path, 600);
      if (signed.error || !signed.data) {
        await admin.from("qr_print_jobs").update({ status: "FAILED", error_message: "Could not read the file from storage" }).eq("id", next.id);
        await log({ job_id: next.id, customer_name: next.customer_name, file_name: next.file_name, event: "FAILED", printer_name: settings.selected_printer, detail: "Could not read the file from storage" });
        return send({ job: null });
      }
      await log({ job_id: next.id, customer_name: next.customer_name, file_name: next.file_name, event: "STARTED", printer_name: settings.selected_printer });
      return send({ job: { id: next.id, file_name: next.file_name, mime_type: next.mime_type, url: signed.data.signedUrl, copies: next.copies, paper: next.paper, is_color: next.is_color, is_duplex: next.is_duplex, printer: settings.selected_printer } });
    }

    // agent-report
    const jobId = String(input.job_id || "");
    if (!UUID.test(jobId)) return send({ error: "Invalid request" }, 400);
    const ok = input.ok === true, errText = EVENT_TEXT(input.error, 300);
    const upd = await admin.from("qr_print_jobs").update(ok ? { status: "PRINTED", printed_at: new Date().toISOString(), error_message: null, release: false } : { status: "FAILED", error_message: errText || "Print failed", release: false }).eq("id", jobId).eq("status", "PRINTING").select("id,file_path,customer_name,file_name,printer_name").maybeSingle();
    if (!upd.data) return send({ error: "Job is not being printed" }, 409);
    await log({ job_id: jobId, customer_name: upd.data.customer_name, file_name: upd.data.file_name, event: ok ? "PRINTED" : "FAILED", printer_name: upd.data.printer_name, detail: ok ? null : errText });
    if (ok && settings.file_retention === "NOW") await purgeFiles([upd.data], "Deleted right after printing (setting)");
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
  if (!["admin-list", "signed-url", "mark-printed", "delete-job", "print-now", "reprint", "get-settings", "save-settings", "rotate-agent-key", "report"].includes(action)) return send({ error: "Unsupported action" }, 400);
  if (!isAdmin) return send({ error: "Admin permission required" }, 403);

  if (action === "admin-list") {
    // Drop abandoned uploads (never finalized) older than 1 hour.
    const stale = await admin.from("qr_print_jobs").select("id,file_path").eq("status", "UPLOADING").lt("created_at", new Date(Date.now() - 3600_000).toISOString()).limit(100);
    if (stale.data?.length) {
      await admin.storage.from(BUCKET).remove(stale.data.map((j: any) => j.file_path));
      await admin.from("qr_print_jobs").delete().in("id", stale.data.map((j: any) => j.id));
    }
    const { data, error } = await admin.from("qr_print_jobs")
      .select("id,customer_name,phone,file_name,mime_type,byte_size,copies,paper,is_color,is_duplex,note,status,created_at,printed_at,printer_name,error_message,attempts,release,file_deleted_at")
      .neq("status", "UPLOADING").order("created_at", { ascending: false }).limit(200);
    if (error) return send({ error: "Could not load print queue" }, 500);
    return send({ jobs: data || [] });
  }

  if (action === "get-settings") {
    const { data } = await admin.from("qr_print_settings").select("selected_printer,auto_print,printers,agent_key_hash,agent_last_seen,file_retention").eq("id", true).maybeSingle();
    if (!data) return send({ error: "Settings unavailable" }, 500);
    const seen = data.agent_last_seen ? new Date(data.agent_last_seen).getTime() : 0;
    return send({ selected_printer: data.selected_printer, auto_print: data.auto_print, file_retention: data.file_retention, printers: data.printers, has_agent_key: !!data.agent_key_hash, agent_last_seen: data.agent_last_seen, agent_online: Date.now() - seen < 60_000 });
  }
  if (action === "save-settings") {
    const printer = String(input.selected_printer || "").trim().slice(0, 120);
    const { data: cur } = await admin.from("qr_print_settings").select("printers").eq("id", true).maybeSingle();
    if (printer && !(Array.isArray(cur?.printers) && cur.printers.includes(printer))) return send({ error: "Choose a printer reported by the print agent" }, 400);
    const retention = String(input.file_retention || "DAYS_7");
    if (!["NOW", "DAYS_7", "DAYS_30", "KEEP"].includes(retention)) return send({ error: "Invalid file retention option" }, 400);
    const { error } = await admin.from("qr_print_settings").update({ selected_printer: printer || null, auto_print: input.auto_print === true, file_retention: retention, updated_at: new Date().toISOString() }).eq("id", true);
    return error ? send({ error: "Could not save settings" }, 500) : send({ success: true });
  }
  if (action === "rotate-agent-key") {
    const raw = crypto.getRandomValues(new Uint8Array(24));
    const agentKey = "qpa_" + Array.from(raw).map((b) => b.toString(16).padStart(2, "0")).join("");
    const { error } = await admin.from("qr_print_settings").update({ agent_key_hash: await sha256(agentKey), agent_last_seen: null, updated_at: new Date().toISOString() }).eq("id", true);
    return error ? send({ error: "Could not create key" }, 500) : send({ agent_key: agentKey });
  }
  if (action === "report") {
    const day = /^\d{4}-\d{2}-\d{2}$/;
    const from = day.test(String(input.from || "")) ? String(input.from) : new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
    const to = day.test(String(input.to || "")) ? String(input.to) : new Date().toISOString().slice(0, 10);
    const start = new Date(from + "T00:00:00+05:30").toISOString(), end = new Date(new Date(to + "T00:00:00+05:30").getTime() + 86400_000).toISOString();
    const jobs = await admin.from("qr_print_jobs").select("id,customer_name,phone,file_name,copies,paper,is_color,is_duplex,status,printer_name,error_message,attempts,created_at,printed_at").neq("status", "UPLOADING").gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).limit(2000);
    const events = await admin.from("qr_print_events").select("id,job_id,customer_name,file_name,event,printer_name,detail,created_at").gte("created_at", start).lt("created_at", end).order("created_at", { ascending: false }).limit(3000);
    if (jobs.error || events.error) return send({ error: "Could not load report" }, 500);
    return send({ from, to, jobs: jobs.data, events: events.data });
  }

  const id = String(input.id || "");
  if (!UUID.test(id)) return send({ error: "Invalid request" }, 400);
  const { data: job } = await admin.from("qr_print_jobs").select("id,file_path,file_name,mime_type,customer_name,status,printer_name,file_deleted_at").eq("id", id).maybeSingle();
  if (!job) return send({ error: "Job not found" }, 404);

  if (action === "signed-url") {
    if (job.file_deleted_at) return send({ error: "This file was deleted after printing. Ask the customer to send it again." }, 410);
    const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(job.file_path, 600);
    if (error || !data) return send({ error: "Could not open file" }, 500);
    return send({ url: data.signedUrl, mime_type: job.mime_type, file_name: job.file_name });
  }
  const ev = (event: string, detail?: string) => admin.from("qr_print_events").insert({ job_id: job.id, customer_name: job.customer_name, file_name: job.file_name, event, printer_name: job.printer_name, detail: detail || null });
  if (action === "mark-printed") {
    const { error } = await admin.from("qr_print_jobs").update({ status: "PRINTED", printed_at: new Date().toISOString(), release: false }).eq("id", id);
    if (!error) {
      await ev("MARKED_PRINTED", "Marked printed manually by admin");
      const { data: st } = await admin.from("qr_print_settings").select("file_retention").eq("id", true).maybeSingle();
      if (st?.file_retention === "NOW" && !job.file_deleted_at) await purgeFiles([job], "Deleted right after printing (setting)");
    }
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  if (action === "print-now") {
    if (job.status !== "PENDING") return send({ error: "Only pending jobs can be sent to the printer" }, 400);
    const { error } = await admin.from("qr_print_jobs").update({ release: true }).eq("id", id);
    if (!error) await ev("RELEASED", "Sent to printer by admin");
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  if (action === "reprint") {
    if (!["PRINTED", "FAILED"].includes(job.status)) return send({ error: "Job is not finished yet" }, 400);
    if (job.file_deleted_at) return send({ error: "The file was deleted after printing, so it cannot be reprinted. Ask the customer to send it again." }, 410);
    const { error } = await admin.from("qr_print_jobs").update({ status: "PENDING", release: true, error_message: null, printed_at: null }).eq("id", id);
    if (!error) await ev("REPRINT", "Re-queued by admin");
    return error ? send({ error: "Could not update job" }, 500) : send({ success: true });
  }
  // delete-job
  await ev("DELETED");
  await admin.storage.from(BUCKET).remove([job.file_path]);
  const { error } = await admin.from("qr_print_jobs").delete().eq("id", id);
  return error ? send({ error: "Could not delete job" }, 500) : send({ success: true });
});
