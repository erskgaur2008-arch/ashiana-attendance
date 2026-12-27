import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const edge = readFileSync("supabase/functions/qr-print/index.ts", "utf8");
const customer = readFileSync("print.html", "utf8");
const agent = readFileSync("print-agent/agent.mjs", "utf8");
const counter = readFileSync("qr-print-counter.html", "utf8");
const pricing = readFileSync("supabase/functions/qr-print/pricing.ts", "utf8");
const balancing = readFileSync("supabase/functions/qr-print/printer-balancing.ts", "utf8");

test("customer service rates are loaded from the selected counter", () => {
  assert.match(edge, /from\("qr_print_services"\)/);
  assert.match(edge, /price_paise/);
  assert.match(edge, /pricing_snapshot:\s*pricingSnapshot/);
  assert.match(edge, /service_options:\s*selectedServices/);
  assert.doesNotMatch(edge, /input\.price_paise/);
  assert.match(customer, /selectedServiceKeys\(\)/);
  assert.match(customer, /service_options:selectedServiceKeys\(\)/);
});

test("customer upload retries are idempotent", () => {
  assert.match(edge, /idempotency_key:\s*idempotencyKey/);
  assert.match(edge, /eq\("idempotency_key", idempotencyKey\)/);
  assert.match(edge, /tracking_token_hash/);
  assert.match(edge, /already_finalized/);
  assert.match(customer, /indexedDB\.open\(OFFLINE_DB,1\)/);
  assert.match(customer, /idempotency_key:crypto\.randomUUID\(\)/);
  assert.match(customer, /addEventListener\("online",drainOfflineQueue\)/);
  assert.match(customer, /window\.setTimeout\(async\(\)=>/);
});

test("page scaling options are passed to SumatraPDF", () => {
  assert.match(edge, /page_scaling:/);
  assert.match(agent, /fit:\s*"fit"/);
  assert.match(agent, /actual:\s*"noscale"/);
  assert.match(agent, /shrink:\s*"shrink"/);
  assert.match(counter, /value="actual"/);
  assert.match(counter, /value="shrink"/);
});

test("photocopy creation is counter-authenticated and station scoped", () => {
  assert.match(edge, /"counter-create-photocopy"/);
  assert.match(edge, /station_id:\s*station\.id/);
  assert.match(edge, /source_type:\s*"COUNTER_PHOTOCOPY"/);
  assert.match(counter, /id="photocopy-camera"/);
  assert.match(counter, /id="photocopy-submit"/);
});

test("queue-capacity and timeout recovery fail closed and remain station scoped", () => {
  assert.match(edge, /Could not verify print queue capacity/);
  assert.match(edge, /eq\("station_id", st\.id\).*eq\("status", "PRINTING"\)/s);
});

test("loyalty rewards are hashed, reserved, settled, and released idempotently", () => {
  const migration = readFileSync("supabase/migrations/20261224130000_printsetu_loyalty_idempotency.sql", "utf8");
  assert.match(edge, /printsetu_reserve_loyalty_reward/);
  assert.match(edge, /printsetu_settle_loyalty_reward/);
  assert.match(edge, /printsetu_release_loyalty_reward/);
  assert.match(edge, /printsetu_record_loyalty_earning/);
  assert.match(edge, /printsetu-loyalty-v1/);
  assert.match(edge, /loyalty_phone_hash:\s*loyaltyPhoneHashValue/);
  assert.match(migration, /loyalty_phone_hash is distinct from p_phone_hash/);
  assert.match(migration, /primary key references public\.qr_print_jobs\(id\)/);
  assert.match(migration, /on conflict \(job_id\) do nothing/);
  assert.match(migration, /free_prints_redeemed = free_prints_redeemed \+ 1/);
  assert.match(migration, /revoke all on function public\.printsetu_reserve_loyalty_reward/);
  assert.match(customer, /redeem-loyalty/);
});

test("printer telemetry declares normalized error detail before offline detection", () => {
  const statusLine = agent.indexOf('const status = String(row.printer_status || "").toLowerCase();');
  const detailLine = agent.indexOf('const detail = String(row.detected_error || "").toLowerCase();');
  const offlineLine = agent.indexOf('const offline = row.work_offline === true || status.includes("offline") || detail.includes("offline");');
  assert.ok(statusLine >= 0 && detailLine > statusLine && offlineLine > detailLine,
    "detail must be initialized before offline detection to avoid a temporal-dead-zone ReferenceError");
});

test("printer low-paper and low-toner conditions produce warning state", () => {
  assert.match(agent, /const warning = \/low paper\|low toner\|toner low\|paper low\//);
  assert.match(agent, /failed \? "ERROR" : warning \? "WARNING"/);
  assert.match(edge, /"WARNING"/);
  assert.match(balancing, /\["READY", "PRINTING"\]/);
});

test("Windows printer numeric states fail closed for offline, stopped, and door-open conditions", () => {
  assert.match(agent, /7 = 'Door open'/);
  assert.match(agent, /7 = 'Offline'/);
  assert.match(agent, /6 = 'Stopped Printing'/);
  assert.match(agent, /door open/i);
  assert.match(agent, /if\s*\(-not\s+\$mappedStatus\)\s*\{\s*\$mappedStatus\s*=\s*[\'"]Unknown[\'"]\s*\}\s*;\s*\$printerStatus\s*=\s*\$mappedStatus/);
  assert.match(agent, /if\s*\(-not\s+\$mappedStatus\)\s*\{\s*\$mappedStatus\s*=\s*[\'"]Unknown[\'"]\s*\}/i);
  assert.match(agent, /else\s*\{\s*\$printerStatus\s*=\s*[\'"]Unknown[\'"]\s*\}/i);
  assert.ok(agent.includes("else { $printerStatus = 'Unknown' }; [pscustomobject]@{"), "printer telemetry output must remain inside the Get-Printer loop");
});

test("printer telemetry and load balancing exclude unhealthy printers", () => {
  assert.match(agent, /Get-Printer/);
  assert.match(agent, /Get-PrintJob/);
  assert.match(edge, /qr_print_printer_status/);
  assert.match(edge, /auto_balance_enabled/);
  assert.match(balancing, /\["READY", "PRINTING"\]/);
  assert.match(edge, /queue_length/);
  assert.match(counter, /auto-balance-enabled/);
  assert.match(counter, /printer-health/);
});

test("customer live tracking polls with a hashed server token", () => {
  assert.match(edge, /track-status/);
  assert.match(edge, /tracking_token_hash/);
  assert.match(customer, /setInterval\(refresh,7000\)/);
});

test("per-page extra-service pricing uses the uploaded document's server-derived page count", () => {
  assert.match(edge, /countDocumentPages/);
  assert.match(edge, /calculateExtraServicePricing/);
  assert.match(pricing, /PDFDocument\.load/);
  assert.match(pricing, /pageCount \* copies/);
  assert.match(pricing, /unit === "ORDER" \? 1 : unit === "COPY" \? copies : pageCount \* copies/);
  assert.doesNotMatch(edge, /input\.page_count/);
});

test("agent dispatch uses the tested safe printer-selection function", () => {
  assert.match(edge, /choosePrinterForJob/);
  assert.match(balancing, /\["READY", "PRINTING"\]/);
  assert.match(balancing, /queue_length/);
  assert.match(balancing, /healthy\[0\]\?\.printer_name/);
  assert.match(balancing, /localeCompare/);
});

test("manual printed confirmation preserves reserved free-print rewards", () => {
  assert.match(edge, /if \(job\.pricing_snapshot\?\.free_print_reward === true\)/);
  assert.match(edge, /The free-print reward could not be confirmed/);
});

test("Indian +91 phone formatting maps to the same loyalty key", () => {
  assert.match(edge, /digits\.length === 12 && digits\.startsWith\("91"\)/);
  assert.match(edge, /normalizeLoyaltyPhone\(phone\)/);
});

test("customer document print layout remains responsive on narrow screens", () => {
  assert.match(customer, /PrintSetu document print: responsive form and preview layout/);
  assert.match(customer, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(customer, /\.row\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(customer, /input,select,textarea\{display:block;width:100%;max-width:100%;min-width:0/);
  assert.match(customer, /#send,#toolActs,#toolActs button\{width:100%/);
});

test("counter document-print iframe is constrained to the available mobile width", () => {
  assert.match(counter, /printsetu-document-print-responsive/);
  assert.match(counter, /#view-docprint\{min-width:0;width:100%;max-width:100%;overflow:hidden\}/);
  assert.match(counter, /#frame-docprint\{display:block;width:100%;max-width:100%;min-width:0/);
  assert.match(counter, /@media\(max-width:600px\)/);
});

test("counter customer-history search strips LIKE wildcards and bounds phone digits", () => {
  assert.match(edge, /const rawPhone = String\(input\.phone \|\| ""\);/);
  assert.match(edge, /rawPhone\.replace\(\/\\D\/g, ""\)\.slice\(0, 15\)/);
  assert.match(edge, /if \(phone\.length < 5\)/);
  assert.match(edge, /ilike\("phone", "%" \+ phone \+ "%"/);
  assert.doesNotMatch(edge, /ilike\("phone", "%" \+ rawPhone/);
});


test("counter printer-pool save handler is unique and persists pools plus balancing flag", () => {
  const handlers = counter.match(/async function savePrinters\(\)/g) || [];
  assert.equal(handlers.length, 1, "only one effective savePrinters handler may exist");
  const start = counter.indexOf("async function savePrinters()");
  const end = counter.indexOf("function updateAutoPrintUI()", start);
  const handler = counter.slice(start, end);
  assert.match(handler, /bw_printers:bwPool/);
  assert.match(handler, /color_printers:colorPool/);
  assert.match(handler, /auto_balance_enabled:\$\("auto-balance-enabled"\)\.checked/);
});

test("closed-counter upload enforcement remains server-side for online and offline queue replay", () => {
  assert.match(edge, /station\.is_open\s*===\s*false/);
  assert.match(edge, /action\s*===\s*"create-upload"/);
  assert.match(customer, /drainOfflineQueue\(\)/);
});


const printerWarningMigration = readFileSync("supabase/migrations/20261227050000_printsetu_printer_warning_state.sql", "utf8");

test("driver-reported WARNING telemetry is accepted by schema but excluded from load balancing", () => {
  assert.match(agent, /warning \? "WARNING"/);
  assert.match(edge, /"WARNING"/);
  assert.match(printerWarningMigration, /state in \('READY','PRINTING','WARNING','PAUSED','OFFLINE','ERROR','UNKNOWN'\)/);
  assert.match(balancing, /\["READY", "PRINTING"\]/);
  assert.doesNotMatch(balancing, /\["READY", "PRINTING", "WARNING"\]/);
});

test("document templates tool is wired into the customer portal and counter dashboard", () => {
  const templates = readFileSync("document-templates.js", "utf8");
  assert.match(templates, /window\.DocumentTemplates\s*=\s*\{\s*mount:\s*mount\s*\}/);
  assert.match(templates, /resume:\s*\{/);
  assert.match(templates, /affidavit:\s*\{/);
  assert.match(templates, /bonafide:\s*\{/);
  assert.match(customer, /id="tabTpl"/);
  assert.match(customer, /document-templates\.js/);
  assert.match(customer, /window\.DocumentTemplates\.mount/);
  assert.match(counter, /data-view="templates"/);
  assert.match(counter, /print\.html\?tool=tpl/);
});
