// PrintSetu - print agent. Runs on the school computer that is connected to the printer.
// It polls the qr-print Edge Function, downloads each job, prints it silently on the printer
// selected in the admin page, and reports Printed / Failed back (shown in the admin report).
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { execFile } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse((await readFile(join(here, "config.json"), "utf8")).replace(/^\uFEFF/, ""));
const FN = String(cfg.supabaseUrl || "").replace(/\/$/, "") + "/functions/v1/qr-print";
const HEAD = { "content-type": "application/json", apikey: cfg.anonKey, "x-agent-key": cfg.agentKey };
const POLL_MS = Math.max(3, Number(cfg.pollSeconds) || 5) * 1000;
const BUNDLED_SUMATRA = join(here, "SumatraPDF.exe"); // shipped by Setup.exe
const SUMATRA = cfg.sumatraPath || (existsSync(BUNDLED_SUMATRA) ? BUNDLED_SUMATRA : "C:\\Program Files\\SumatraPDF\\SumatraPDF.exe");
const DRY = cfg.dryRun === true; // test mode: log instead of printing
const EXT = {
  "application/pdf": ".pdf", "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "text/plain": ".txt",
  "application/msword": ".doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-powerpoint": ".ppt", "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
};
const log = (...a) => console.log(new Date().toLocaleString(), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function run(cmd, args, timeout = 120000) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout, windowsHide: true, maxBuffer: 1 << 20 }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message || "command failed").toString().trim().slice(0, 250)));
      else resolve(stdout.toString());
    });
  });
}
async function call(action, body = {}) {
  const r = await fetch(FN, { method: "POST", headers: HEAD, body: JSON.stringify({ action, ...body }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error(j.error || "HTTP " + r.status);
  return j;
}

let printerCache = { at: 0, list: [] };
async function listPrinters() {
  if (Date.now() - printerCache.at < 60000) return printerCache.list;
  if (DRY) return (printerCache = { at: Date.now(), list: cfg.dryRunPrinters || ["Test Printer"] }).list;
  try {
    const out = await run("powershell.exe", ["-NoProfile", "-Command", "Get-Printer | Select-Object -ExpandProperty Name | ConvertTo-Json -Compress"], 20000);
    const parsed = out.trim() ? JSON.parse(out) : [];
    printerCache = { at: Date.now(), list: (Array.isArray(parsed) ? parsed : [parsed]).map(String) };
  } catch (e) { log("Could not list printers:", e.message); }
  return printerCache.list;
}

async function printerTelemetry(printers) {
  if (DRY) return printers.map(name => ({ printer_name: name, state: "READY", queue_length: 0, paper_level_percent: null, toner_level_percent: null, supplies: {}, status_detail: "Dry-run telemetry" }));
  const script = "$wmi = Get-CimInstance Win32_Printer -ErrorAction SilentlyContinue; Get-Printer | ForEach-Object { $p = $_; $n = @(Get-PrintJob -PrinterName $p.Name -ErrorAction SilentlyContinue).Count; $w = $wmi | Where-Object { $_.Name -eq $p.Name } | Select-Object -First 1; $err = [int]($w.DetectedErrorState); $detail = @{ 3 = 'Low paper'; 4 = 'Out of paper'; 5 = 'Low toner'; 6 = 'Out of toner'; 7 = 'Door open'; 8 = 'Paper jam'; 9 = 'Offline'; 10 = 'Service requested'; 11 = 'Output bin full' }[$err]; $printerStatus = [string]$p.PrinterStatus; if ($w) { $wmiStatus = [int]$w.PrinterStatus; $mappedStatus = @{ 3 = 'Idle'; 4 = 'Printing'; 5 = 'Warmup'; 6 = 'Stopped Printing'; 7 = 'Offline' }[$wmiStatus]; if (-not $mappedStatus) { $mappedStatus = 'Unknown' }; $printerStatus = $mappedStatus } else { $printerStatus = 'Unknown' } }; [pscustomobject]@{ name = $p.Name; printer_status = $printerStatus; work_offline = [bool]$p.WorkOffline; detected_error = [string]$detail; queue_length = [int]$n } } | ConvertTo-Json -Compress";
  try {
    const out = await run("powershell.exe", ["-NoProfile", "-Command", script], 20000);
    const parsed = out.trim() ? JSON.parse(out) : [];
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    return rows.filter(row => printers.includes(String(row.name))).map(row => {
      const status = String(row.printer_status || "").toLowerCase();
      const detail = String(row.detected_error || "").toLowerCase();
      const offline = row.work_offline === true || status.includes("offline") || detail.includes("offline");
      const failed = /error|paused|stopped|out of paper|out of toner|paper jam|door open|service requested|output bin full/.test(status + " " + detail);
      const warning = /low paper|low toner|toner low|paper low/.test(status + " " + detail);
      const queue = Math.max(0, Number(row.queue_length) || 0);
      return {
        printer_name: String(row.name).slice(0, 120),
        state: offline ? "OFFLINE" : failed ? "ERROR" : warning ? "WARNING" : queue > 0 || status.includes("print") ? "PRINTING" : "READY",
        queue_length: queue,
        paper_level_percent: null,
        toner_level_percent: null,
        supplies: {},
        status_detail: [status, detail].filter(Boolean).join(" · ") || (offline ? "Offline" : "Status not exposed by driver"),
      };
    });
  } catch (error) {
    log("Could not read printer health:", error.message);
    return printers.map(name => ({ printer_name: name, state: "UNKNOWN", queue_length: 0, paper_level_percent: null, toner_level_percent: null, supplies: {}, status_detail: "Printer driver did not report status" }));
  }
}

const PS_WORD = `param($Path,$Printer,$Copies)
$w=New-Object -ComObject Word.Application; $w.Visible=$false; $w.DisplayAlerts=0
try{ $d=$w.Documents.Open($Path,$false,$true); $w.ActivePrinter=$Printer; $d.PrintOut(); $d.Close($false) } finally { $w.Quit() }`;
const PS_PPT = `param($Path,$Printer,$Copies)
$p=New-Object -ComObject PowerPoint.Application
try{ $s=$p.Presentations.Open($Path,-1,0,0); $s.PrintOptions.ActivePrinter=$Printer; $s.PrintOptions.NumberOfCopies=[int]$Copies; $s.PrintOptions.PrintInBackground=0; $s.PrintOut(); $s.Close() } finally { $p.Quit() }`;

async function printFile(job, file) {
  const printer = String(job.printer || "").trim(), ext = EXT[job.mime_type];
  if (!printer) throw new Error("No printer was assigned to this job.");
  const installed = await listPrinters();
  if (!installed.includes(printer)) throw new Error("Selected printer is not currently installed/available: " + printer);
  if (DRY) { log("[dry-run] would print", file, "on", printer, JSON.stringify({ copies: job.copies, paper: job.paper, color: job.is_color, duplex: job.is_duplex })); return; }
  if (ext === ".pdf" || ext === ".jpg" || ext === ".png" || ext === ".webp") {
    if (!existsSync(SUMATRA)) throw new Error("SumatraPDF not found at " + SUMATRA);
    const paper = { A4: "paper=A4", A3: "paper=A3", Legal: "paper=legal" }[job.paper];
    const scale = ({ fit: "fit", actual: "noscale", shrink: "shrink" })[job.page_scaling] || "fit";
    const settings = [job.copies + "x", job.is_duplex ? "duplexlong" : "simplex", job.is_color ? "color" : "monochrome", paper, scale].filter(Boolean).join(",");
    await run(SUMATRA, ["-print-to", printer, "-print-settings", settings, "-silent", file]);
  } else if (ext === ".txt") {
    for (let i = 0; i < job.copies; i++) await run("notepad.exe", ["/pt", file, printer]);
  } else if (ext === ".doc" || ext === ".docx" || ext === ".ppt" || ext === ".pptx") {
    const ps = join(dirname(file), ext.startsWith(".d") ? "word.ps1" : "ppt.ps1");
    await writeFile(ps, ext.startsWith(".d") ? PS_WORD : PS_PPT);
    const times = ext.startsWith(".d") ? job.copies : 1; // Word: one PrintOut per copy; PowerPoint sets copies itself
    for (let i = 0; i < times; i++) await run("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", ps, "-Path", file, "-Printer", printer, "-Copies", String(job.copies)], 180000);
  } else throw new Error("Unsupported file type " + job.mime_type);
}

async function handle(job) {
  const dir = join(tmpdir(), "qr-print", job.id);
  const file = join(dir, "job" + (EXT[job.mime_type] || ".bin"));
  log("Printing", job.file_name, "→", job.printer);
  try {
    await mkdir(dir, { recursive: true });
    const r = await fetch(job.url);
    if (!r.ok) throw new Error("Could not download file (HTTP " + r.status + ")");
    await writeFile(file, Buffer.from(await r.arrayBuffer()));
    await printFile(job, file);
    await call("agent-report", { job_id: job.id, ok: true });
    log("Done:", job.file_name);
  } catch (e) {
    log("FAILED:", job.file_name, e.message);
    try { await call("agent-report", { job_id: job.id, ok: false, error: e.message }); } catch (e2) { log("Could not report failure:", e2.message); }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

// Remember which counter this PC is, so the "customer QR" shortcut can open the right QR page.
let savedStation = "";
async function rememberStation(st) {
  if (!st || !st.id || DRY) return;
  const text = JSON.stringify({ id: String(st.id), name: String(st.name || "") });
  if (text === savedStation) return;
  try { await writeFile(join(here, "station.json"), text); savedStation = text; } catch (e) { log("Could not save station.json:", e.message); }
}

log("PrintSetu agent started" + (DRY ? " (dry-run)" : ""));
let lastPollError = "";
for (;;) {
  try {
    const printers = await listPrinters();
    const reply = await call("agent-poll", { printers, printer_status: await printerTelemetry(printers) });
    const { job } = reply;
    await rememberStation(reply.station);
    if (lastPollError) { log("Connection restored"); lastPollError = ""; }
    if (job) { await handle(job); continue; } // check for the next job right away
  } catch (e) { if (e.message !== lastPollError) { log("Poll error:", e.message); lastPollError = e.message; } }
  await sleep(POLL_MS);
}
