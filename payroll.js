(() => {
  "use strict";

  const SCHOOL = "ashiana";
  const RESOLVABLE_EXCEPTIONS = new Set(["MISSING_ATTENDANCE_REVIEW", "INCOMPLETE_PUNCH_PAIR", "INVALID_PUNCH_TIMESTAMP", "APPROVED_CORRECTION_REVIEW", "ABSENCE_REVIEW_REQUIRED", "LEAVE_REVIEW_REQUIRED", "EXCESS_OVERTIME_REVIEW", "MISSING_BANK_DETAILS", "SALARY_JUMP_REVIEW", "POTENTIAL_OVERTIME_REVIEW"]);
  const state = { client: null, permissions: {}, settings: null, components: [], structures: [], items: [], staff: [], profiles: [], assignments: [], leaveTreatments: [], statutoryRules: [], overtimeEntries: [], adjustments: [], auditEvents: [], periods: [], runs: [], currentRun: null, selfPayslips: [], selfPayslipOwner: "", loaded: false };
  const ACTIONS = ["payroll_view", "payroll_manage_settings", "payroll_manage_salary", "payroll_manage_overtime", "payroll_calculate", "payroll_resolve_exceptions", "payroll_approve", "payroll_lock", "payroll_export"];
  const el = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const user = () => { try { return typeof currentAuthUser !== "undefined" ? currentAuthUser : null; } catch (_) { return null; } };
  const client = () => window.__ashianaMainSupabaseClient || window.supabaseClient || null;
  const isAdmin = () => String(user()?.type || "").toUpperCase() === "ADMIN";
  const can = action => isAdmin() || state.permissions[action] === true;
  const status = (message, isError = false) => {
    const target = el("payroll-status"); if (target) target.textContent = String(message || "");
    const badge = el("payroll-status-badge"); if (badge) { badge.textContent = isError ? "Needs attention" : "Ready"; badge.className = `rounded-full px-3 py-1.5 text-[10px] font-extrabold ${isError ? "bg-rose-100 text-rose-700" : "bg-emerald-100 text-emerald-800"}`; }
  };
  const warn = message => { const target = el("payroll-alert"); if (!target) return; target.textContent = message || ""; target.classList.toggle("hidden", !message); };
  const setCardAccess = () => {
    const visibility = [
      ["payroll-settings-card", can("payroll_view")],
      ["payroll-component-card", can("payroll_view")],
      ["payroll-structure-card", can("payroll_view")],
      ["payroll-profile-card", can("payroll_view")],
      ["payroll-leave-card", can("payroll_view")],
      ["payroll-statutory-card", can("payroll_view")],
      ["payroll-overtime-card", can("payroll_view")],
      ["payroll-adjustment-card", can("payroll_view")],
      ["payroll-audit-card", can("payroll_manage_salary")],
      ["payroll-run-card", can("payroll_view")]
    ];
    visibility.forEach(([id, allowed]) => { const node = el(id); if (node) node.classList.toggle("hidden", !allowed); });
    [["payroll-save-settings", "payroll_manage_settings"], ["payroll-component-form", "payroll_manage_settings"], ["payroll-leave-form", "payroll_manage_settings"], ["payroll-statutory-form", "payroll_manage_settings"], ["payroll-profile-form", "payroll_manage_salary"], ["payroll-structure-form", "payroll_manage_salary"], ["payroll-assignment-form", "payroll_manage_salary"], ["payroll-overtime-form", "payroll_manage_overtime"], ["payroll-adjustment-form", "payroll_manage_salary"], ["payroll-run-form", "payroll_calculate"]].forEach(([id, action]) => {
      const node = el(id); if (node) node.classList.toggle("hidden", !can(action));
    });
  };
  const money = paise => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format((Number(paise) || 0) / 100);
  const paiseFromInput = value => Math.round((Number(value) || 0) * 100);
  const rupeesFromPaiseInput = value => Number(value || 0) / 100;
  const byId = (rows, id) => (rows || []).find(row => row.id === id);

  async function requireClient() {
    if (!state.client) state.client = client();
    if (!state.client) throw new Error("The Supabase connection is not ready. Please reopen Payroll.");
    return state.client;
  }
  async function loadPermissions() {
    const sb = await requireClient();
    if (isAdmin()) { state.permissions = Object.fromEntries(ACTIONS.map(action => [action, true])); return; }
    const { data, error } = await sb.rpc("payroll_my_permissions");
    if (error) throw error;
    state.permissions = data && typeof data === "object" ? data : {};
    if (!state.permissions.payroll_view) throw new Error("Payroll access is not enabled for your role. Ask an administrator to grant the Payroll page and view permission.");
  }
  async function loadPayrollData() {
    const sb = await requireClient();
    const requests = await Promise.all([
      sb.from("payroll_settings").select("*").eq("school_code", SCHOOL).maybeSingle(),
      sb.from("payroll_components").select("*").eq("school_code", SCHOOL).order("code"),
      sb.from("payroll_salary_structures").select("*").eq("school_code", SCHOOL).order("effective_from", { ascending: false }),
      sb.from("payroll_salary_structure_items").select("*"),
      sb.rpc("payroll_staff_directory"),
      sb.from("payroll_employee_profiles").select("staff_id,payroll_enabled,employment_start,employment_end,bank_account_last4,bank_ifsc,bank_details_verified_at"),
      sb.from("payroll_employee_assignments").select("id,staff_id,structure_id,effective_from,effective_to,approved_at").order("effective_from", { ascending: false }),
      sb.from("payroll_leave_treatments").select("leave_type_key,treatment,updated_at").order("leave_type_key"),
      sb.from("payroll_statutory_rules").select("id,jurisdiction_code,statutory_code,effective_from,effective_to,employee_rate_bps,employer_rate_bps,wage_ceiling_paise,source_reference,reviewed_by,reviewed_at").eq("school_code", SCHOOL).order("effective_from", { ascending: false }),
      sb.from("payroll_overtime_entries").select("id,staff_id,overtime_date,minutes,status,reason,reviewed_by,reviewed_at,review_note").order("overtime_date", { ascending: false }).limit(100),
      sb.from("payroll_adjustments").select("id,staff_id,component_id,effective_date,amount_paise,reason,status,reviewed_by,reviewed_at,review_note").order("effective_date", { ascending: false }).limit(100),
      sb.from("payroll_audit_events").select("id,action,entity_type,entity_id,details,actor_email,created_at").order("created_at", { ascending: false }).limit(100),
      sb.from("payroll_periods").select("id,period_start,period_end,pay_date").eq("school_code", SCHOOL).order("period_start", { ascending: false }),
      sb.from("payroll_runs").select("id,period_id,revision,status,created_at,calculated_at,approved_at,approved_by,locked_at").order("created_at", { ascending: false }).limit(60)
    ]);
    const names = ["settings", "components", "salary structures", "structure components", "staff directory", "employee profiles", "salary assignments", "leave mappings", "statutory rules", "overtime entries", "one-time pay adjustments", "audit events", "pay periods", "pay runs"];
    for (let i = 0; i < requests.length; i++) if (requests[i].error) throw new Error(`Could not load ${names[i]}: ${requests[i].error.message}`);
    state.settings = requests[0].data || null;
    state.components = requests[1].data || [];
    state.structures = requests[2].data || [];
    state.items = requests[3].data || [];
    state.staff = (requests[4].data || []).filter(row => String(row.status || "ACTIVE").toUpperCase() === "ACTIVE");
    state.profiles = requests[5].data || [];
    state.assignments = requests[6].data || [];
    state.leaveTreatments = requests[7].data || [];
    state.statutoryRules = requests[8].data || [];
    state.overtimeEntries = requests[9].data || [];
    state.adjustments = requests[10].data || [];
    state.auditEvents = requests[11].data || [];
    state.periods = requests[12].data || [];
    state.runs = requests[13].data || [];
    renderSettings(); renderComponents(); renderStructures(); renderAssignments(); renderEmployeeProfileForm(); renderLeaveTreatments(); renderStatutoryRules(); renderOvertimeEntries(); renderAdjustments(); renderAuditEvents(); renderRuns();
  }
  function renderSettings() {
    const settings = state.settings || {};
    if (el("payroll-jurisdiction")) el("payroll-jurisdiction").value = settings.jurisdiction_code || "IN-CH";
    if (el("payroll-proration")) el("payroll-proration").value = settings.proration_basis || "";
    if (el("payroll-absence-treatment")) el("payroll-absence-treatment").value = settings.absence_treatment || "";
    if (el("payroll-overtime-rate")) el("payroll-overtime-rate").value = settings.overtime_rate_paise_per_hour == null ? "" : rupeesFromPaiseInput(settings.overtime_rate_paise_per_hour);
    if (el("payroll-overtime-limit")) el("payroll-overtime-limit").value = settings.max_overtime_minutes_per_period == null ? "" : settings.max_overtime_minutes_per_period;
    if (el("payroll-salary-jump")) el("payroll-salary-jump").value = settings.salary_jump_threshold_bps == null ? "" : Number(settings.salary_jump_threshold_bps) / 100;
    const alert = settings.proration_basis && settings.absence_treatment ? "Payroll rules are configured. Approved leaves still require a treatment mapping before calculation." : "Complete payroll rules before calculating a run. The first draft requires a proration basis and absence treatment.";
    warn(alert);
  }
  async function savePayrollSettings() {
    if (!can("payroll_manage_settings")) return status("You do not have permission to edit payroll rules.", true);
    try {
      const sb = await requireClient();
      const basis = el("payroll-proration")?.value || "";
      const absence = el("payroll-absence-treatment")?.value || "";
      if (!basis || !absence) throw new Error("Choose both a proration basis and absence treatment before saving.");
      const overtimeInput = el("payroll-overtime-rate")?.value;
      const overtimeLimitInput = el("payroll-overtime-limit")?.value;
      const jumpInput = el("payroll-salary-jump")?.value;
      const row = {
        school_code: SCHOOL,
        jurisdiction_code: (el("payroll-jurisdiction")?.value || "IN-CH").trim().toUpperCase(),
        proration_basis: basis,
        absence_treatment: absence,
        overtime_rate_paise_per_hour: overtimeInput === "" ? null : paiseFromInput(overtimeInput),
        max_overtime_minutes_per_period: overtimeLimitInput === "" ? null : Math.max(0, Math.floor(Number(overtimeLimitInput))),
        salary_jump_threshold_bps: jumpInput === "" ? null : Math.round(Number(jumpInput) * 100),
        rules_version: (Number(state.settings?.rules_version) || 0) + 1,
        updated_at: new Date().toISOString(),
        updated_by: user()?.username || user()?.staffRecord?.email || "ADMIN"
      };
      const { error } = await sb.from("payroll_settings").upsert(row, { onConflict: "school_code" });
      if (error) throw error;
      status("Payroll rules saved. Existing runs keep their saved calculation snapshot.");
      await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderEmployeeProfileForm() {
    const select = el("payroll-profile-staff");
    if (!select) return;
    select.innerHTML = '<option value="">Choose staff</option>' + state.staff.map(s => `<option value="${esc(s.staff_id)}">${esc(s.full_name)} · ${esc(s.emp_id)}</option>`).join("");
    select.onchange = () => {
      const profile = state.profiles.find(p => p.staff_id === select.value) || {};
      if (el("payroll-profile-enabled")) el("payroll-profile-enabled").checked = profile.payroll_enabled === true;
      if (el("payroll-employment-start")) el("payroll-employment-start").value = profile.employment_start || "";
      if (el("payroll-employment-end")) el("payroll-employment-end").value = profile.employment_end || "";
      if (el("payroll-bank-last4")) el("payroll-bank-last4").value = profile.bank_account_last4 || "";
      if (el("payroll-bank-ifsc")) el("payroll-bank-ifsc").value = profile.bank_ifsc || "";
      if (el("payroll-bank-verified")) el("payroll-bank-verified").checked = Boolean(profile.bank_details_verified_at);
    };
  }
  async function savePayrollProfile(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_salary")) return status("You do not have permission to manage employee payroll profiles.", true);
    try {
      const staffId = el("payroll-profile-staff")?.value;
      const start = el("payroll-employment-start")?.value || null;
      const end = el("payroll-employment-end")?.value || null;
      const last4 = el("payroll-bank-last4")?.value.trim() || null;
      const ifsc = el("payroll-bank-ifsc")?.value.trim().toUpperCase() || null;
      const verified = el("payroll-bank-verified")?.checked === true;
      if (!staffId) throw new Error("Choose a staff member.");
      if (start && end && end < start) throw new Error("Employment end must be on or after the start date.");
      if (last4 && !/^\d{4}$/.test(last4)) throw new Error("Enter only the last four bank account digits.");
      if (verified && (!last4 || !ifsc)) throw new Error("Add the last four digits and IFSC before marking details verified.");
      const actor = user()?.staffRecord?.email || user()?.email || user()?.username || "ADMIN";
      const { error } = await (await requireClient()).from("payroll_employee_profiles").upsert({
        staff_id: staffId, payroll_enabled: el("payroll-profile-enabled")?.checked === true,
        employment_start: start, employment_end: end, bank_account_last4: last4, bank_ifsc: ifsc,
        bank_details_verified_at: verified ? new Date().toISOString() : null,
        bank_details_verified_by: verified ? actor : null, updated_at: new Date().toISOString(), updated_by: actor
      }, { onConflict: "staff_id" });
      if (error) throw error;
      status("Employee payroll profile saved."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderLeaveTreatments() {
    const host = el("payroll-leave-list"); if (!host) return;
    host.innerHTML = state.leaveTreatments.length ? state.leaveTreatments.map(row => `<div class="flex items-center justify-between rounded-lg border px-3 py-2"><span class="font-semibold">${esc(row.leave_type_key)}</span><span class="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-bold">${esc(row.treatment.replaceAll("_", " "))}</span></div>`).join("") : '<p class="rounded-xl bg-slate-50 p-3">No leave mappings saved. Approved leave types will block calculation until mapped.</p>';
  }
  async function savePayrollLeaveTreatment(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_settings")) return status("You do not have permission to manage leave treatments.", true);
    try {
      const key = el("payroll-leave-type")?.value.trim().toLowerCase();
      const treatment = el("payroll-leave-treatment")?.value;
      if (!key) throw new Error("Enter the leave type exactly as it appears in approved leave records.");
      const { error } = await (await requireClient()).from("payroll_leave_treatments").upsert({ leave_type_key: key, treatment, updated_by: user()?.email || user()?.username || "ADMIN", updated_at: new Date().toISOString() }, { onConflict: "leave_type_key" });
      if (error) throw error;
      event.target.reset(); status("Approved leave treatment saved."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderStatutoryRules() {
    const host = el("payroll-statutory-list"); if (!host) return;
    host.innerHTML = state.statutoryRules.length ? state.statutoryRules.map(rule => `<div class="rounded-lg border px-3 py-2"><div class="flex flex-wrap justify-between gap-2"><strong>${esc(rule.statutory_code)} · ${esc(rule.jurisdiction_code)}</strong><span class="text-[10px] text-slate-500">${esc(rule.effective_from)}${rule.effective_to ? ` → ${esc(rule.effective_to)}` : " onward"}</span></div><p class="mt-1 text-[10px] text-slate-600">Employee ${Number(rule.employee_rate_bps) / 100}% · Employer ${Number(rule.employer_rate_bps) / 100}% · Ceiling ${rule.wage_ceiling_paise == null ? "none" : esc(money(rule.wage_ceiling_paise))} · ${rule.reviewed_at ? "Reviewed" : "Not reviewed"}</p><p class="text-[10px] text-slate-500">${esc(rule.source_reference)}</p></div>`).join("") : '<p class="rounded-xl bg-slate-50 p-3">No statutory rules saved.</p>';
  }
  async function savePayrollStatutoryRule(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_settings")) return status("You do not have permission to manage statutory rules.", true);
    try {
      const code = el("payroll-statutory-code")?.value.trim().toUpperCase();
      const from = el("payroll-statutory-from")?.value; const to = el("payroll-statutory-to")?.value || null;
      if (!code || !from || (to && to < from)) throw new Error("Enter a valid rule code and effective date range.");
      if (!el("payroll-statutory-reviewed")?.checked) throw new Error("Confirm that you reviewed the rule before saving it.");
      const actor = user()?.staffRecord?.email || user()?.email || user()?.username || "ADMIN";
      const ceiling = el("payroll-statutory-ceiling")?.value;
      const row = { school_code: SCHOOL, jurisdiction_code: el("payroll-jurisdiction")?.value.trim().toUpperCase() || "IN-CH", statutory_code: code,
        effective_from: from, effective_to: to, employee_rate_bps: Math.round(Number(el("payroll-statutory-employee-rate")?.value) * 100),
        employer_rate_bps: Math.round(Number(el("payroll-statutory-employer-rate")?.value) * 100),
        wage_ceiling_paise: ceiling === "" ? null : paiseFromInput(ceiling), source_reference: el("payroll-statutory-source")?.value.trim(), reviewed_by: actor, reviewed_at: new Date().toISOString() };
      const { error } = await (await requireClient()).from("payroll_statutory_rules").insert(row);
      if (error) throw error;
      event.target.reset(); status("Reviewed statutory rule saved."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderOvertimeEntries() {
    const select = el("payroll-overtime-staff"); const host = el("payroll-overtime-list");
    if (select) select.innerHTML = '<option value="">Choose staff</option>' + state.staff.map(s => `<option value="${esc(s.staff_id)}">${esc(s.full_name)} · ${esc(s.emp_id)}</option>`).join("");
    if (!host) return;
    host.innerHTML = state.overtimeEntries.length ? state.overtimeEntries.map(entry => {
      const person = state.staff.find(s => s.staff_id === entry.staff_id) || {};
      const review = entry.status === "PENDING" && can("payroll_approve") ? `<div class="mt-2 flex gap-2"><button type="button" onclick="window.reviewPayrollOvertime?.('${esc(entry.id)}','APPROVED')" class="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white">Approve</button><button type="button" onclick="window.reviewPayrollOvertime?.('${esc(entry.id)}','REJECTED')" class="rounded-lg border px-2 py-1 text-[10px] font-bold">Reject</button></div>` : "";
      return `<article class="rounded-lg border px-3 py-2"><div class="flex flex-wrap justify-between gap-2"><strong>${esc(person.full_name || "Staff member")}</strong><span>${esc(entry.overtime_date)} · ${Number(entry.minutes)} min · ${esc(entry.status)}</span></div><p class="text-[10px] text-slate-600">${esc(entry.reason)}</p>${entry.review_note ? `<p class="text-[10px] text-slate-500">Review: ${esc(entry.review_note)}</p>` : ""}${review}</article>`;
    }).join("") : '<p class="rounded-xl bg-slate-50 p-3">No overtime entries yet.</p>';
  }
  async function createPayrollOvertime(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_overtime")) return status("You do not have permission to submit overtime.", true);
    try {
      const row = { staff_id: el("payroll-overtime-staff")?.value, overtime_date: el("payroll-overtime-date")?.value,
        minutes: Math.floor(Number(el("payroll-overtime-minutes")?.value)), reason: el("payroll-overtime-reason")?.value.trim(),
        created_by: user()?.staffRecord?.email || user()?.email || user()?.username || "ADMIN" };
      if (!row.staff_id || !row.overtime_date || row.minutes < 1 || !row.reason) throw new Error("Complete staff, date, minutes, and reason.");
      const { error } = await (await requireClient()).from("payroll_overtime_entries").insert(row);
      if (error) throw error;
      event.target.reset(); status("Overtime submitted for approval."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  async function reviewPayrollOvertime(entryId, decision) {
    if (!can("payroll_approve")) return status("You do not have permission to review overtime.", true);
    const note = window.prompt(`Enter the source checked and reason for ${decision.toLowerCase()} (at least 5 characters):`);
    if (!note) return;
    try {
      const { error } = await (await requireClient()).rpc("payroll_review_overtime", { p_entry_id: entryId, p_decision: decision, p_note: note });
      if (error) throw error;
      status(`Overtime ${decision.toLowerCase()} and audit logged.`); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderAdjustments() {
    const staffSelect = el("payroll-adjustment-staff"); const componentSelect = el("payroll-adjustment-component"); const host = el("payroll-adjustment-list");
    if (staffSelect) staffSelect.innerHTML = '<option value="">Choose staff</option>' + state.staff.map(s => `<option value="${esc(s.staff_id)}">${esc(s.full_name)} · ${esc(s.emp_id)}</option>`).join("");
    if (componentSelect) componentSelect.innerHTML = '<option value="">Choose fixed component</option>' + state.components.filter(c => c.active && c.calculation_method === "fixed_monthly" && ["earning", "employee_deduction"].includes(c.kind)).map(c => `<option value="${esc(c.id)}">${esc(c.code)} · ${esc(c.label)} (${esc(c.kind.replaceAll("_", " "))})</option>`).join("");
    if (!host) return;
    host.innerHTML = state.adjustments.length ? state.adjustments.map(item => {
      const person = state.staff.find(s => s.staff_id === item.staff_id) || {};
      const component = byId(state.components, item.component_id) || {};
      const review = item.status === "PENDING" && can("payroll_approve") ? `<div class="mt-2 flex gap-2"><button type="button" onclick="window.reviewPayrollAdjustment?.('${esc(item.id)}','APPROVED')" class="rounded-lg bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white">Approve</button><button type="button" onclick="window.reviewPayrollAdjustment?.('${esc(item.id)}','REJECTED')" class="rounded-lg border px-2 py-1 text-[10px] font-bold">Reject</button></div>` : "";
      return `<article class="rounded-lg border px-3 py-2"><div class="flex flex-wrap justify-between gap-2"><strong>${esc(person.full_name || "Staff member")} · ${esc(component.label || "Pay component")}</strong><span>${esc(item.effective_date)} · ${esc(money(item.amount_paise))} · ${esc(item.status)}</span></div><p class="text-[10px] text-slate-600">${esc(item.reason)}</p>${item.review_note ? `<p class="text-[10px] text-slate-500">Review: ${esc(item.review_note)}</p>` : ""}${review}</article>`;
    }).join("") : '<p class="rounded-xl bg-slate-50 p-3">No one-time adjustments yet.</p>';
  }
  async function createPayrollAdjustment(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_salary")) return status("You do not have permission to submit payroll adjustments.", true);
    try {
      const component = byId(state.components, el("payroll-adjustment-component")?.value);
      if (!component || !component.active || component.calculation_method !== "fixed_monthly" || !["earning", "employee_deduction"].includes(component.kind)) throw new Error("Choose an active fixed earnings or employee deduction component.");
      const amount = paiseFromInput(el("payroll-adjustment-amount")?.value);
      if (amount <= 0) throw new Error("Enter an amount greater than zero.");
      const row = { staff_id: el("payroll-adjustment-staff")?.value, component_id: component.id, effective_date: el("payroll-adjustment-date")?.value,
        amount_paise: amount, reason: el("payroll-adjustment-reason")?.value.trim(), created_by: user()?.staffRecord?.email || user()?.email || user()?.username || "ADMIN" };
      if (!row.staff_id || !row.effective_date || !row.reason) throw new Error("Complete staff, date, and reason.");
      const { error } = await (await requireClient()).from("payroll_adjustments").insert(row);
      if (error) throw error;
      event.target.reset(); status("One-time adjustment submitted for approval."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  async function reviewPayrollAdjustment(adjustmentId, decision) {
    if (!can("payroll_approve")) return status("You do not have permission to review payroll adjustments.", true);
    const note = window.prompt(`Enter the source checked and reason for ${decision.toLowerCase()} (at least 5 characters):`);
    if (!note) return;
    try {
      const { error } = await (await requireClient()).rpc("payroll_review_adjustment", { p_adjustment_id: adjustmentId, p_decision: decision, p_note: note });
      if (error) throw error;
      status(`One-time adjustment ${decision.toLowerCase()} and audit logged.`); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  async function createPayrollComponent(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_settings")) return status("You do not have permission to edit salary components.", true);
    try {
      const sb = await requireClient();
      const method = el("payroll-component-method").value;
      const base = el("payroll-component-base").value.trim().toUpperCase();
      const statutory = el("payroll-component-statutory").value.trim().toUpperCase();
      if (method === "percentage" && !base) throw new Error("Enter a base component code for percentage components.");
      if (method === "statutory" && !statutory) throw new Error("Enter the reviewed statutory rule code.");
      const row = {
        school_code: SCHOOL,
        code: el("payroll-component-code").value.trim().toUpperCase(),
        label: el("payroll-component-label").value.trim(),
        kind: el("payroll-component-kind").value,
        calculation_method: method,
        base_component_code: method === "percentage" ? base : null,
        statutory_code: method === "statutory" ? statutory : null,
        taxable: el("payroll-component-taxable").checked,
        included_in_statutory_wage: el("payroll-component-wage").checked,
        prorate_on_unpaid_days: el("payroll-component-prorate")?.checked === true
      };
      if (method === "overtime" && row.kind !== "earning") throw new Error("Overtime components must be earnings.");
      if (method === "late_deduction" && row.kind !== "employee_deduction") throw new Error("Late mark components must be employee deductions.");
      const { error } = await sb.from("payroll_components").insert(row);
      if (error) throw error;
      event.target.reset();
      status("Salary component added.");
      await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderComponents() {
    const host = el("payroll-component-list"); if (!host) return;
    if (!state.components.length) { host.innerHTML = '<p class="rounded-xl bg-slate-50 p-3">No components yet. Add the school’s approved earnings and deductions.</p>'; return; }
    host.innerHTML = '<div class="overflow-x-auto rounded-xl border"><table class="w-full text-left text-[11px]"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2">Component</th><th class="p-2">Kind / method</th><th class="p-2">Tax / wage base</th><th class="p-2">Status</th></tr></thead><tbody>' + state.components.map(c => `<tr class="border-t"><td class="p-2 font-bold">${esc(c.label)}<span class="block font-mono text-[10px] text-slate-500">${esc(c.code)}</span></td><td class="p-2">${esc(c.kind)}<span class="block text-slate-500">${esc(c.calculation_method)}${c.statutory_code ? ` · ${esc(c.statutory_code)}` : ""}</span></td><td class="p-2">${c.taxable ? "Taxable" : "Not taxable"}<span class="block text-slate-500">${c.included_in_statutory_wage ? "Included" : "Excluded"}</span></td><td class="p-2">${c.active ? "Active" : "Inactive"}</td></tr>`).join("") + '</tbody></table></div>';
  }
  async function createPayrollStructure(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_salary")) return status("You do not have permission to manage salary structures.", true);
    try {
      const sb = await requireClient();
      const name = el("payroll-structure-name").value.trim();
      const start = el("payroll-structure-start").value;
      const end = el("payroll-structure-end").value || null;
      if (end && end < start) throw new Error("The end date cannot be before the start date.");
      const { data: existing, error: readError } = await sb.from("payroll_salary_structures").select("version").eq("school_code", SCHOOL).eq("name", name);
      if (readError) throw readError;
      const version = Math.max(0, ...(existing || []).map(item => Number(item.version) || 0)) + 1;
      const { error } = await sb.from("payroll_salary_structures").insert({ school_code: SCHOOL, name, version, effective_from: start, effective_to: end, created_by: user()?.username || user()?.staffRecord?.email || "ADMIN" });
      if (error) throw error;
      event.target.reset(); status("Salary structure created. Add its component amounts below."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderStructures() {
    const host = el("payroll-structure-list"); const select = el("payroll-assignment-structure");
    if (select) select.innerHTML = '<option value="">Choose salary structure</option>' + state.structures.filter(x => x.active).map(s => `<option value="${esc(s.id)}">${esc(s.name)} · v${esc(s.version)}</option>`).join("");
    if (!host) return;
    if (!state.structures.length) { host.innerHTML = '<p class="rounded-xl bg-slate-50 p-3">No salary structures created yet.</p>'; return; }
    host.innerHTML = state.structures.map(structure => {
      const items = state.items.filter(item => item.structure_id === structure.id);
      const itemRows = items.map(item => {
        const component = byId(state.components, item.component_id) || {};
        return `<div class="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"><span><strong>${esc(component.label || "Component")}</strong><span class="ml-2 font-mono text-[10px] text-slate-500">${esc(component.code || "")}</span></span><span class="text-right">${component.calculation_method === "percentage" ? `${Number(item.rate_bps || 0) / 100}%` : component.calculation_method === "statutory" ? "Rule driven" : component.calculation_method === "overtime" ? "Approved OT" : component.calculation_method === "late_deduction" ? `${money(item.amount_paise)} / late mark` : money(item.amount_paise)}</span></div>`;
      }).join("");
      const options = state.components.filter(c => c.active).map(c => `<option value="${esc(c.id)}">${esc(c.code)} · ${esc(c.label)}</option>`).join("");
      const form = can("payroll_manage_salary") ? `<form class="grid gap-2 border-t bg-slate-50 p-3 sm:grid-cols-[minmax(140px,1fr)_110px_110px_auto]" onsubmit="window.addPayrollStructureItem?.(event,'${esc(structure.id)}')"><select name="component_id" required class="rounded-lg border bg-white p-2 text-[11px]"><option value="">Add component</option>${options}</select><input name="amount_rupees" type="number" min="0" step="0.01" placeholder="Monthly ₹" class="rounded-lg border p-2 text-[11px]"><input name="percent" type="number" min="0" max="1000" step="0.01" placeholder="Rate %" class="rounded-lg border p-2 text-[11px]"><button class="rounded-lg bg-emerald-700 px-3 py-2 text-[11px] font-bold text-white">Add line</button></form>` : "";
      return `<article class="overflow-hidden rounded-xl border border-slate-200"><div class="flex flex-wrap items-center justify-between gap-2 bg-slate-50 px-3 py-2.5"><strong>${esc(structure.name)} · v${esc(structure.version)}</strong><span class="text-[10px] text-slate-500">${esc(structure.effective_from)}${structure.effective_to ? ` → ${esc(structure.effective_to)}` : " → ongoing"}</span></div>${items.length ? itemRows : '<p class="p-3 text-[11px] text-slate-500">No component lines yet.</p>'}${form}</article>`;
    }).join("");
  }
  async function addPayrollStructureItem(event, structureId) {
    event?.preventDefault?.();
    if (!can("payroll_manage_salary")) return status("You do not have permission to edit salary structures.", true);
    try {
      const form = event.target; const component = byId(state.components, form.elements.component_id.value);
      if (!component) throw new Error("Choose an active salary component.");
      const amount = paiseFromInput(form.elements.amount_rupees.value);
      const rateBps = Math.round(Number(form.elements.percent.value || 0) * 100);
      if (["fixed_monthly", "late_deduction"].includes(component.calculation_method) && amount <= 0) throw new Error(component.calculation_method === "late_deduction" ? "Enter a per-late-mark deduction greater than zero." : "Enter a monthly amount greater than zero.");
      if (component.calculation_method === "percentage" && rateBps <= 0) throw new Error("Enter a percentage greater than zero.");
      const { error } = await state.client.from("payroll_salary_structure_items").insert({ school_code: SCHOOL, structure_id: structureId, component_id: component.id, amount_paise: ["fixed_monthly", "late_deduction"].includes(component.calculation_method) ? amount : 0, rate_bps: component.calculation_method === "percentage" ? rateBps : null });
      if (error) throw error;
      status("Salary structure line added."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  function renderAssignments() {
    const staffSelect = el("payroll-assignment-staff"); const list = el("payroll-assignment-list");
    if (staffSelect) staffSelect.innerHTML = '<option value="">Choose active staff member</option>' + state.staff.map(s => `<option value="${esc(s.staff_id)}">${esc(s.full_name)} · ${esc(s.emp_id)}</option>`).join("");
    if (!list) return;
    if (!state.assignments.length) { list.innerHTML = '<p class="rounded-xl bg-slate-50 p-3">No employee salary assignments yet.</p>'; return; }
    list.innerHTML = '<div class="overflow-x-auto rounded-xl border"><table class="w-full text-left text-[11px]"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2">Employee</th><th class="p-2">Structure</th><th class="p-2">Effective dates</th></tr></thead><tbody>' + state.assignments.map(a => {
      const person = state.staff.find(x => x.staff_id === a.staff_id) || {};
      const structure = byId(state.structures, a.structure_id) || {};
      return `<tr class="border-t"><td class="p-2 font-semibold">${esc(person.full_name || "Former staff")}<span class="block text-slate-500">${esc(person.emp_id || "")}</span></td><td class="p-2">${esc(structure.name || "Structure")}</td><td class="p-2">${esc(a.effective_from)}${a.effective_to ? ` → ${esc(a.effective_to)}` : " → ongoing"}</td></tr>`;
    }).join("") + '</tbody></table></div>';
  }
  async function assignPayrollStructure(event) {
    event?.preventDefault?.();
    if (!can("payroll_manage_salary")) return status("You do not have permission to assign salaries.", true);
    try {
      const sb = await requireClient(); const staffId = el("payroll-assignment-staff").value; const structureId = el("payroll-assignment-structure").value; const start = el("payroll-assignment-start").value;
      if (!staffId || !structureId || !start) throw new Error("Choose a staff member, structure, and effective date.");
      const { error } = await sb.rpc("payroll_assign_structure", { p_staff_id: staffId, p_structure_id: structureId, p_effective_from: start });
      if (error) throw error;
      status("Salary assignment saved with an effective date."); await loadPayrollData();
    } catch (error) { status(error.message || error, true); }
  }
  async function createPayrollRun(event) {
    event?.preventDefault?.();
    if (!can("payroll_calculate")) return status("You do not have permission to create payroll runs.", true);
    try {
      const values = [el("payroll-period-start").value, el("payroll-period-end").value, el("payroll-pay-date").value];
      if (!values.every(Boolean)) throw new Error("Enter the pay-period start, end, and pay date.");
      if (values[1] < values[0]) throw new Error("The period end must be on or after the start date.");
      const { data, error } = await state.client.rpc("payroll_create_run", { p_period_start: values[0], p_period_end: values[1], p_pay_date: values[2] });
      if (error) throw error;
      status("Draft run created. Calculate it to review attendance and salary exceptions."); await loadPayrollData(); await openPayrollRun(data);
    } catch (error) { status(error.message || error, true); }
  }
  function renderAuditEvents() {
    const host = el("payroll-audit-list"); if (!host) return;
    host.innerHTML = state.auditEvents.length ? state.auditEvents.map(entry => {
      const details = JSON.stringify(entry.details || {}, null, 2);
      const at = entry.created_at ? new Date(entry.created_at).toLocaleString("en-IN") : "";
      return `<details class="rounded-lg border px-3 py-2"><summary class="cursor-pointer"><span class="font-bold">${esc(entry.action)}</span><span class="ml-2 text-slate-600">${esc(entry.entity_type)} · ${esc(entry.actor_email || "System")}</span><span class="float-right text-[10px] text-slate-500">${esc(at)}</span></summary><div class="mt-2 text-[10px] text-slate-600">Record: ${esc(entry.entity_id || "—")}</div><pre class="mt-2 max-h-64 overflow-auto rounded-lg bg-slate-50 p-2 text-[10px]">${esc(details)}</pre></details>`;
    }).join("") : '<p class="rounded-xl bg-slate-50 p-3">No audit events recorded yet.</p>';
  }
  function renderRuns() {
    const host = el("payroll-run-list"); if (!host) return;
    if (!state.runs.length) { host.innerHTML = '<p class="rounded-xl bg-slate-50 p-3">No payroll runs yet.</p>'; return; }
    host.innerHTML = state.runs.map(run => {
      const period = byId(state.periods, run.period_id) || {};
      const badge = { DRAFT: "bg-slate-100 text-slate-700", CALCULATED: "bg-amber-100 text-amber-800", APPROVED: "bg-blue-100 text-blue-800", LOCKED: "bg-emerald-100 text-emerald-800" }[run.status] || "bg-slate-100 text-slate-700";
      return `<button type="button" onclick="window.openPayrollRun?.('${esc(run.id)}')" class="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left hover:border-emerald-300"><span><strong>${esc(period.period_start || "Period")} → ${esc(period.period_end || "")}</strong><span class="ml-2 text-[10px] text-slate-500">Pay date ${esc(period.pay_date || "")} · revision ${esc(run.revision)}</span></span><span class="rounded-full px-2.5 py-1 text-[10px] font-extrabold ${badge}">${esc(run.status)}</span></button>`;
    }).join("");
  }
  async function openPayrollRun(runId) {
    try {
      const sb = await requireClient();
      const run = byId(state.runs, runId); if (!run) throw new Error("Pay run not found. Refresh the list and try again.");
      const period = byId(state.periods, run.period_id) || {};
      const [employeeResult, lineResult, exceptionResult, approvalResult] = await Promise.all([
        sb.from("payroll_run_employees").select("*").eq("run_id", runId).order("emp_id_snapshot"),
        sb.from("payroll_run_lines").select("*").eq("run_id", runId).order("staff_id"),
        sb.from("payroll_exceptions").select("*").eq("run_id", runId).order("severity"),
        sb.from("payroll_approvals").select("*").eq("run_id", runId).order("created_at")
      ]);
      for (const result of [employeeResult,lineResult,exceptionResult,approvalResult]) if (result.error) throw result.error;
      state.currentRun = { ...run, period, employees: employeeResult.data || [], lines: lineResult.data || [], exceptions: exceptionResult.data || [], approvals: approvalResult.data || [] };
      renderRunDetail();
    } catch (error) { status(error.message || error, true); }
  }
  function renderRunDetail() {
    const run = state.currentRun; const host = el("payroll-run-detail"); if (!run || !host) return;
    const blocking = run.exceptions.filter(x => x.severity === "blocking" && !x.resolved_at);
    const total = key => run.employees.reduce((sum, row) => sum + Number(row[key] || 0), 0);
    const actions = [];
    if (can("payroll_calculate") && ["DRAFT","CALCULATED"].includes(run.status)) actions.push(`<button type="button" onclick="window.calculatePayrollRun?.('${esc(run.id)}')" class="rounded-lg bg-emerald-800 px-3 py-2 text-[11px] font-bold text-white">${run.status === "DRAFT" ? "Calculate run" : "Recalculate draft"}</button>`);
    if (can("payroll_approve") && run.status === "CALCULATED") actions.push(`<button type="button" ${blocking.length ? "disabled title=\"Resolve blocking flags first\"" : ""} onclick="window.approvePayrollRun?.('${esc(run.id)}')" class="rounded-lg bg-blue-700 px-3 py-2 text-[11px] font-bold text-white disabled:opacity-40">Approve</button>`);
    if (can("payroll_lock") && run.status === "APPROVED") {
      const sameApprover = String(user()?.email || "").toLowerCase() === String(run.approved_by || "").toLowerCase();
      actions.push(sameApprover
        ? '<span class="rounded-lg bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800">A different authorized user must lock this run.</span>'
        : `<button type="button" onclick="window.lockPayrollRun?.('${esc(run.id)}')" class="rounded-lg bg-emerald-950 px-3 py-2 text-[11px] font-bold text-white">Lock run</button>`);
    }
    if (can("payroll_export") && run.status === "LOCKED") actions.push(`<button type="button" onclick="window.exportPayrollCsv?.('${esc(run.id)}')" class="rounded-lg border border-emerald-200 bg-white px-3 py-2 text-[11px] font-bold text-emerald-800">Download payroll CSV</button>`);
    if (can("payroll_export") && run.status === "LOCKED") actions.push(`<button type="button" onclick="window.exportPayrollStatutoryCsv?.('${esc(run.id)}')" class="rounded-lg border border-blue-200 bg-white px-3 py-2 text-[11px] font-bold text-blue-800">Download statutory worksheet</button>`);
    const exceptionHtml = run.exceptions.length ? run.exceptions.map(item => {
      const person = state.staff.find(row => row.staff_id === item.staff_id);
      const canResolve = RESOLVABLE_EXCEPTIONS.has(item.exception_code);
      const action = !item.resolved_at && canResolve && can("payroll_resolve_exceptions")
        ? `<button type="button" onclick="window.resolvePayrollException?.('${esc(item.id)}')" class="rounded-lg bg-white px-2.5 py-1.5 text-[10px] font-bold text-slate-700">Resolve with note</button>`
        : !item.resolved_at && item.severity === "blocking" && !canResolve ? '<span class="text-[10px] font-semibold text-rose-700">Fix the source, then recalculate</span>' : "";
      return `<div class="flex flex-wrap items-start justify-between gap-2 rounded-xl border ${item.severity === "blocking" ? "border-rose-200 bg-rose-50" : "border-amber-200 bg-amber-50"} p-3"><span class="min-w-0"><strong class="block text-[11px]">${person ? `${esc(person.full_name)} · ` : ""}${esc(item.exception_code)} · ${esc(item.severity)}</strong><span class="block text-[11px]">${esc(item.message)}</span>${item.resolved_at ? `<span class="mt-1 block text-[10px] text-slate-500">Resolved: ${esc(item.resolution_note)}</span>` : ""}</span>${action}</div>`;
    }).join("") : '<p class="rounded-xl bg-emerald-50 p-3 text-xs text-emerald-800">No calculation exceptions.</p>';
    const employees = run.employees.map(employee => {
      const lines = run.lines.filter(line => line.staff_id === employee.staff_id);
      return `<tr class="border-t"><td class="p-2 font-semibold">${esc(employee.staff_name_snapshot)}<span class="block text-[10px] text-slate-500">${esc(employee.emp_id_snapshot)}</span></td><td class="p-2 text-right">${Number(employee.present_days)} / ${Number(employee.scheduled_units)}</td><td class="p-2 text-right">${Number(employee.late_days)}</td><td class="p-2 text-right"><span class="block">Approved ${Number(employee.overtime_minutes)}m</span><span class="block text-[9px] text-amber-700">Punch candidate ${Number(employee.potential_overtime_minutes || 0)}m</span></td><td class="p-2 text-right">${money(employee.gross_paise)}</td><td class="p-2 text-right">${money(employee.employee_deductions_paise)}</td><td class="p-2 text-right font-bold">${money(employee.net_paise)}</td><td class="p-2">${run.status === "LOCKED" && can("payroll_export") ? `<button type="button" onclick="window.printPayrollPayslip?.('${esc(run.id)}','${esc(employee.staff_id)}')" class="rounded-lg border px-2 py-1 text-[10px] font-bold">Payslip</button>` : ""}</td></tr>`;
    }).join("");
    host.innerHTML = `<article class="overflow-hidden rounded-2xl border border-emerald-200"><header class="flex flex-wrap items-center justify-between gap-3 bg-emerald-950 p-3 text-white"><div><h4 class="text-sm font-extrabold">Run review · ${esc(run.period.period_start)} → ${esc(run.period.period_end)}</h4><p class="text-[10px] text-emerald-100">${esc(run.status)} · ${run.employees.length} employees · pay date ${esc(run.period.pay_date)}</p></div><div class="flex flex-wrap gap-2">${actions.join("")}</div></header><div class="grid gap-2 bg-slate-50 p-3 sm:grid-cols-4"><div class="rounded-xl bg-white p-2"><span class="text-[9px] text-slate-500">GROSS</span><strong class="block text-xs">${money(total("gross_paise"))}</strong></div><div class="rounded-xl bg-white p-2"><span class="text-[9px] text-slate-500">DEDUCTIONS</span><strong class="block text-xs">${money(total("employee_deductions_paise"))}</strong></div><div class="rounded-xl bg-white p-2"><span class="text-[9px] text-slate-500">EMPLOYER CONTRIBUTIONS</span><strong class="block text-xs">${money(total("employer_contributions_paise"))}</strong></div><div class="rounded-xl bg-white p-2"><span class="text-[9px] text-slate-500">NET PAY</span><strong class="block text-xs">${money(total("net_paise"))}</strong></div></div><div class="space-y-2 p-3"><h5 class="text-xs font-extrabold">Exceptions and review flags ${blocking.length ? `· ${blocking.length} blocking` : ""}</h5>${exceptionHtml}</div><div class="overflow-x-auto"><table class="w-full min-w-[840px] text-left text-[11px]"><thead class="bg-slate-50 text-slate-500"><tr><th class="p-2">Employee</th><th class="p-2 text-right">Attendance</th><th class="p-2 text-right">Late marks</th><th class="p-2 text-right">Overtime</th><th class="p-2 text-right">Gross</th><th class="p-2 text-right">Deductions</th><th class="p-2 text-right">Net</th><th class="p-2">Slip</th></tr></thead><tbody>${employees || '<tr><td colspan="8" class="p-4 text-slate-500">Calculate the draft to populate payroll results.</td></tr>'}</tbody></table></div>${run.approvals.length ? `<div class="border-t p-3 text-[10px] text-slate-500">Approved by ${esc(run.approvals[0].reviewer_email)} · ${esc(run.approvals[0].created_at)}</div>` : ""}</article>`;
  }
  async function calculatePayrollRun(runId) {
    if (!can("payroll_calculate")) return status("You do not have permission to calculate payroll.", true);
    try { const { error } = await state.client.rpc("payroll_calculate_run", { p_run_id: runId }); if (error) throw error; status("Run calculated. Review all blocking flags before approval."); await loadPayrollData(); await openPayrollRun(runId); }
    catch (error) { status(error.message || error, true); }
  }
  async function resolvePayrollException(exceptionId) {
    if (!can("payroll_resolve_exceptions")) return status("You do not have permission to resolve payroll flags.", true);
    const note = window.prompt("Enter the review action and source checked (at least 5 characters):"); if (!note) return;
    try { const { error } = await state.client.rpc("payroll_resolve_exception", { p_exception_id: exceptionId, p_note: note }); if (error) throw error; status("Exception resolution recorded in the audit trail."); await openPayrollRun(state.currentRun.id); }
    catch (error) { status(error.message || error, true); }
  }
  async function approvePayrollRun(runId) {
    if (!can("payroll_approve")) return status("You do not have permission to approve payroll.", true);
    const note = window.prompt("Approval note (optional):", "Reviewed payroll summary and exceptions."); if (note === null) return;
    try { const { error } = await state.client.rpc("payroll_approve_run", { p_run_id: runId, p_note: note }); if (error) throw error; status("Payroll run approved. A different authorized user must lock it."); await loadPayrollData(); await openPayrollRun(runId); }
    catch (error) { status(error.message || error, true); }
  }
  async function lockPayrollRun(runId) {
    if (!can("payroll_lock")) return status("You do not have permission to lock payroll.", true);
    if (!window.confirm("Lock this approved payroll run? Locked results cannot be edited.")) return;
    try { const { error } = await state.client.rpc("payroll_lock_run", { p_run_id: runId }); if (error) throw error; status("Payroll run locked. Payslips and reports are now available."); await loadPayrollData(); await openPayrollRun(runId); }
    catch (error) { status(error.message || error, true); }
  }
  function csvCell(value) { return `"${String(value ?? "").replace(/"/g, '""')}"`; }
  function saveCsv(name, rows) {
    const csv = rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const link = document.createElement("a"); link.href = url; link.download = name; document.body.appendChild(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function exportPayrollCsv(runId) {
    const run = state.currentRun?.id === runId ? state.currentRun : null;
    if (!can("payroll_export") || !run || run.status !== "LOCKED") return status("Only an authorized user can export a locked payroll run.", true);
    const rows = [["Period start","Period end","Employee ID","Employee","Component code","Component","Kind","Amount INR"]];
    run.lines.forEach(line => { const employee = run.employees.find(row => row.staff_id === line.staff_id) || {}; rows.push([run.period.period_start,run.period.period_end,employee.emp_id_snapshot,employee.staff_name_snapshot,line.component_code,line.component_label,line.kind,rupeesFromPaiseInput(line.amount_paise).toFixed(2)]); });
    if (!run.lines.length) run.employees.forEach(employee => rows.push([run.period.period_start,run.period.period_end,employee.emp_id_snapshot,employee.staff_name_snapshot,"TOTAL","Net pay","net_pay",rupeesFromPaiseInput(employee.net_paise).toFixed(2)]));
    saveCsv(`payroll-${run.period.period_start}-${run.period.period_end}.csv`, rows);
  }
  function exportPayrollStatutoryCsv(runId) {
    const run = state.currentRun?.id === runId ? state.currentRun : null;
    if (!can("payroll_export") || !run || run.status !== "LOCKED") return status("Statutory worksheets are available only from locked runs.", true);
    const rows = [["Period start", "Period end", "Employee ID", "Employee", "Component code", "Rule code", "Kind", "Capped wage base INR", "Wage ceiling INR", "Applied rate %", "Amount INR"]];
    run.lines.filter(line => line.calculation_basis?.statutory_code).forEach(line => {
      const employee = run.employees.find(row => row.staff_id === line.staff_id) || {};
      const basis = line.calculation_basis || {};
      rows.push([run.period.period_start, run.period.period_end, employee.emp_id_snapshot, employee.staff_name_snapshot, line.component_code, basis.statutory_code, line.kind,
        basis.statutory_wage_base_paise == null ? "" : rupeesFromPaiseInput(basis.statutory_wage_base_paise).toFixed(2),
        basis.wage_ceiling_paise == null ? "" : rupeesFromPaiseInput(basis.wage_ceiling_paise).toFixed(2),
        basis.applied_rate_bps == null ? "" : (Number(basis.applied_rate_bps) / 100).toFixed(2), rupeesFromPaiseInput(line.amount_paise).toFixed(2)]);
    });
    if (rows.length === 1) return status("This run has no statutory component lines to export.", true);
    saveCsv(`statutory-${run.period.period_start}-${run.period.period_end}.csv`, rows);
  }
  function printPayrollPayslip(runId, staffId) {
    const run = state.currentRun?.id === runId ? state.currentRun : null;
    if (!can("payroll_export") || !run || run.status !== "LOCKED") return status("Payslips are available only from locked runs.", true);
    const employee = run.employees.find(row => row.staff_id === staffId); if (!employee) return;
    const lines = run.lines.filter(row => row.staff_id === staffId);
    const popup = window.open("", "_blank", "width=850,height=900"); if (!popup) return status("Allow pop-ups to print the payslip.", true);
    const detail = lines.map(line => `<tr><td>${esc(line.component_label)}</td><td>${esc(line.kind.replaceAll("_", " "))}</td><td class="amount">${esc(money(line.amount_paise))}</td></tr>`).join("");
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Payslip</title><style>body{font:14px Arial,sans-serif;color:#18342a;padding:32px;max-width:800px;margin:auto}header{border-bottom:3px solid #08734f;padding-bottom:16px}h1{margin:0 0 4px;color:#07553d}small{color:#64748b}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:20px 0}.meta div{padding:10px;background:#f4faf6;border-radius:8px}table{width:100%;border-collapse:collapse}th,td{padding:10px;border-bottom:1px solid #dbe7df;text-align:left}.amount{text-align:right}.net{margin-top:18px;padding:14px;background:#eaf7ef;font-weight:bold;text-align:right}@media print{body{padding:0}}</style></head><body><header><h1>Ashiana Public School</h1><small>Salary payslip · Locked payroll record</small></header><div class="meta"><div><b>Employee</b><br>${esc(employee.staff_name_snapshot)} (${esc(employee.emp_id_snapshot)})</div><div><b>Pay period</b><br>${esc(run.period.period_start)} to ${esc(run.period.period_end)}</div><div><b>Department</b><br>${esc(employee.department_snapshot)}</div><div><b>Pay date</b><br>${esc(run.period.pay_date)}</div></div><table><thead><tr><th>Component</th><th>Type</th><th class="amount">Amount</th></tr></thead><tbody>${detail}</tbody></table><div class="net">Gross ${esc(money(employee.gross_paise))} · Deductions ${esc(money(employee.employee_deductions_paise))} · Net pay ${esc(money(employee.net_paise))}</div><p><small>Generated from locked run revision ${esc(run.revision)}. This payslip is an informational payroll record.</small></p><script>window.onload=()=>window.print()<\/script></body></html>`);
    popup.document.close();
  }
  async function loadPayrollPage() {
    if (!el("admin-tab-payroll")) return;
    try {
      status("Checking Payroll permissions…");
      await loadPermissions(); setCardAccess();
      if (!can("payroll_view")) throw new Error("Payroll access is not enabled for your role.");
      status("Loading salary structures and payroll records…");
      await loadPayrollData(); state.loaded = true; status("Payroll data loaded. Configure rules and salary assignments before creating a run.");
    } catch (error) {
      setCardAccess(); status(error.message || error, true);
      if (String(error?.message || "").match(/schema cache|Could not find the table/i)) warn("Payroll database migration is not applied yet. Apply the new payroll_foundation migration before using this screen.");
    }
  }
  async function openMyPayrollPayslips() {
    try {
      state.selfPayslips = []; state.selfPayslipOwner = "";
      const sb = client(); if (!sb) throw new Error("The payroll connection is unavailable.");
      const { data, error } = await sb.rpc("payroll_own_payslips"); if (error) throw error;
      const slips = Array.isArray(data) ? data : [];
      state.selfPayslips = slips;
      state.selfPayslipOwner = String(user()?.staffRecord?.email || user()?.email || "").trim().toLowerCase();
      const dialog = document.createElement("dialog"); dialog.className = "w-[min(92vw,760px)] rounded-2xl p-0 shadow-2xl backdrop:bg-slate-950/60";
      dialog.innerHTML = `<section class="overflow-hidden rounded-2xl bg-white"><header class="flex items-center justify-between bg-emerald-950 p-4 text-white"><div><h2 class="font-extrabold">My Payslips</h2><p class="text-[11px] text-emerald-100">Locked payroll records for your account</p></div><button type="button" data-close class="rounded-lg bg-white/10 px-3 py-2 text-xs font-bold">Close</button></header><div class="max-h-[70vh] space-y-3 overflow-auto p-4">${slips.length ? slips.map(slip => `<article class="rounded-xl border p-3"><div class="flex flex-wrap items-start justify-between gap-3"><div><strong>${esc(slip.period_start)} → ${esc(slip.period_end)}</strong><p class="text-[11px] text-slate-500">Pay date ${esc(slip.pay_date)}</p></div><div class="text-right"><small class="text-slate-500">Net pay</small><strong class="block">${esc(money(slip.net_paise))}</strong></div></div><p class="mt-2 text-xs text-slate-600">Gross ${esc(money(slip.gross_paise))} · Deductions ${esc(money(slip.deductions_paise))}</p><div class="mt-2 space-y-1">${(slip.lines || []).map(line => `<div class="flex justify-between border-t pt-1 text-[11px]"><span>${esc(line.label)} · ${esc(line.kind.replaceAll("_"," "))}</span><b>${esc(money(line.amount_paise))}</b></div>`).join("")}</div><button type="button" onclick="window.printMyPayrollPayslip?.('${esc(slip.run_id)}')" class="mt-3 rounded-lg border border-emerald-200 px-3 py-2 text-[11px] font-bold text-emerald-800">Print / Save PDF</button></article>`).join("") : '<p class="rounded-xl bg-slate-50 p-4 text-sm text-slate-600">No locked payslips are available yet.</p>'}</div></section>`;
      document.body.append(dialog); dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close()); dialog.addEventListener("close", () => dialog.remove(), { once: true }); dialog.showModal();
    } catch (error) { state.selfPayslips = []; state.selfPayslipOwner = ""; if (window.showToast) window.showToast(error.message || "Could not load your payslips.", "error"); else window.alert(error.message || "Could not load your payslips."); }
  }
  function printMyPayrollPayslip(runId) {
    const currentEmail = String(user()?.staffRecord?.email || user()?.email || "").trim().toLowerCase();
    if (state.selfPayslipOwner && currentEmail !== state.selfPayslipOwner) return window.showToast?.("Sign in again to view this payslip.", "error");
    const slip = state.selfPayslips.find(row => row.run_id === runId);
    if (!slip) return window.showToast?.("Payslip not found. Reopen My Payslips and retry.", "error");
    const popup = window.open("", "_blank", "width=850,height=900");
    if (!popup) return window.showToast?.("Allow pop-ups to print your payslip.", "error");
    const rows = (slip.lines || []).map(line => `<tr><td>${esc(line.label)}</td><td>${esc(line.kind.replaceAll("_", " "))}</td><td>${esc(money(line.amount_paise))}</td></tr>`).join("");
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>My payslip</title><style>body{font:14px Arial,sans-serif;color:#18342a;padding:32px;max-width:800px;margin:auto}header{border-bottom:3px solid #08734f;padding-bottom:16px}h1{margin:0 0 4px;color:#07553d}small{color:#64748b}.meta{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:20px 0}.meta div{padding:10px;background:#f4faf6;border-radius:8px}table{width:100%;border-collapse:collapse}th,td{padding:10px;border-bottom:1px solid #dbe7df;text-align:left}.net{margin-top:18px;padding:14px;background:#eaf7ef;font-weight:bold;text-align:right}@media print{body{padding:0}}</style></head><body><header><h1>Ashiana Public School</h1><small>Salary payslip · Locked payroll record</small></header><div class="meta"><div><b>Employee</b><br>${esc(slip.employee_name)} (${esc(slip.employee_id)})</div><div><b>Department</b><br>${esc(slip.department)}</div><div><b>Pay period</b><br>${esc(slip.period_start)} to ${esc(slip.period_end)}</div><div><b>Pay date</b><br>${esc(slip.pay_date)}</div></div><table><thead><tr><th>Component</th><th>Type</th><th>Amount</th></tr></thead><tbody>${rows}</tbody></table><div class="net">Gross ${esc(money(slip.gross_paise))} · Deductions ${esc(money(slip.deductions_paise))} · Net pay ${esc(money(slip.net_paise))}</div><script>window.onload=()=>window.print()<\/script></body></html>`);
    popup.document.close();
  }

  window.loadPayrollPage = loadPayrollPage;
  window.savePayrollSettings = savePayrollSettings;
  window.createPayrollComponent = createPayrollComponent;
  window.createPayrollStructure = createPayrollStructure;
  window.savePayrollProfile = savePayrollProfile;
  window.savePayrollLeaveTreatment = savePayrollLeaveTreatment;
  window.savePayrollStatutoryRule = savePayrollStatutoryRule;
  window.createPayrollOvertime = createPayrollOvertime;
  window.reviewPayrollOvertime = reviewPayrollOvertime;
  window.createPayrollAdjustment = createPayrollAdjustment;
  window.reviewPayrollAdjustment = reviewPayrollAdjustment;
  window.addPayrollStructureItem = addPayrollStructureItem;
  window.assignPayrollStructure = assignPayrollStructure;
  window.createPayrollRun = createPayrollRun;
  window.openPayrollRun = openPayrollRun;
  window.calculatePayrollRun = calculatePayrollRun;
  window.resolvePayrollException = resolvePayrollException;
  window.approvePayrollRun = approvePayrollRun;
  window.lockPayrollRun = lockPayrollRun;
  window.exportPayrollCsv = exportPayrollCsv;
  window.exportPayrollStatutoryCsv = exportPayrollStatutoryCsv;
  window.printPayrollPayslip = printPayrollPayslip;
  window.openMyPayrollPayslips = openMyPayrollPayslips;
  window.printMyPayrollPayslip = printMyPayrollPayslip;
})();
