(() => {
  "use strict";

  const TABLE = "admission_leads";
  const ACTIVITY_TABLE = "admission_lead_activities";
  const STATUS_LABELS = {
    NEW: "New", CONTACTED: "Contacted", FOLLOW_UP: "Follow-up",
    VISIT_SCHEDULED: "Visit scheduled", APPLIED: "Applied", ADMITTED: "Admitted",
    NOT_INTERESTED: "Not interested", INVALID: "Invalid"
  };
  const SOURCE_LABELS = {
    INSTAGRAM: "Instagram", FACEBOOK: "Facebook", META: "Meta (unmapped)",
    WHATSAPP: "WhatsApp", PHONE: "Phone", WALK_IN: "Walk-in",
    REFERRAL: "Referral", WEBSITE: "Website", OTHER: "Other"
  };
  const VALID_SOURCES = new Set(Object.keys(SOURCE_LABELS));
  let client = null;
  let currentUser = null;
  let leads = [];
  let formMappings = [];
  let selectedLeadId = "";
  let busy = false;

  const byId = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
  const setStatus = (message, isError = false) => {
    const node = byId("admission-leads-status");
    if (!node) return;
    node.textContent = message;
    node.classList.toggle("border-rose-200", isError);
    node.classList.toggle("bg-rose-50", isError);
    node.classList.toggle("text-rose-800", isError);
    node.classList.toggle("border-slate-200", !isError);
    node.classList.toggle("bg-slate-50", !isError);
    node.classList.toggle("text-slate-700", !isError);
  };
  const setBusy = value => {
    busy = value;
    document.querySelectorAll("#admin-tab-admission-leads button[type=submit], #admission-lead-import, #admission-leads-export, #admission-lead-list [data-admission-quick-save]").forEach(button => {
      button.disabled = value;
      button.classList.toggle("opacity-60", value);
    });
  };
  const labelFor = (map, value) => map[String(value || "")] || String(value || "—");
  const formatDate = value => {
    if (!value) return "No date set";
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? "No date set" : date.toLocaleString();
  };
  const toLocalDateTimeInput = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? "" : new Date(date.valueOf() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  };
  const normalizeSource = value => {
    const key = String(value || "OTHER").trim().toUpperCase().replace(/[ -]+/g, "_");
    if (key === "INSTAGRAM_ADS" || key === "IG") return "INSTAGRAM";
    if (key === "FACEBOOK_ADS" || key === "FB") return "FACEBOOK";
    if (key === "WALKIN") return "WALK_IN";
    return VALID_SOURCES.has(key) ? key : "OTHER";
  };
  const parseImportedDate = value => {
    const raw = String(value || "").trim();
    if (!raw) return null;
    const dateOnly = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
    if (dateOnly) {
      const day = Number(dateOnly[1]), month = Number(dateOnly[2]), year = Number(dateOnly[3]);
      const parsed = new Date(year, month - 1, day);
      if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
      return parsed.toISOString();
    }
    const isoDateOnly = raw.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (isoDateOnly) {
      const year = Number(isoDateOnly[1]), month = Number(isoDateOnly[2]), day = Number(isoDateOnly[3]);
      const parsed = new Date(year, month - 1, day);
      if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) return null;
      return parsed.toISOString();
    }
    if (/^\d{10}$/.test(raw) || /^\d{13}$/.test(raw)) {
      const parsed = new Date(raw.length === 10 ? Number(raw) * 1000 : Number(raw));
      return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
    }
    const parsed = new Date(raw);
    return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
  };

  function filteredLeads() {
    const query = String(byId("admission-lead-search")?.value || "").trim().toLowerCase();
    const status = byId("admission-lead-status-filter")?.value || "";
    const source = byId("admission-lead-source-filter")?.value || "";
    const fromValue = byId("admission-lead-date-from")?.value || "";
    const toValue = byId("admission-lead-date-to")?.value || "";
    const fromDate = fromValue ? new Date(`${fromValue}T00:00:00`) : null;
    const toDate = toValue ? new Date(`${toValue}T00:00:00`) : null;
    if (fromDate && toDate && fromDate > toDate) return [];
    const toExclusive = toDate ? new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate() + 1) : null;
    return leads.filter(lead => {
      if (status && lead.status !== status) return false;
      if (source && lead.source_platform !== source) return false;
      const created = new Date(lead.created_at);
      if ((fromDate || toExclusive) && Number.isNaN(created.valueOf())) return false;
      if (fromDate && created < fromDate) return false;
      if (toExclusive && created >= toExclusive) return false;
      if (!query) return true;
      return [lead.guardian_name, lead.phone, lead.email, lead.guardian_address, lead.child_name, lead.requested_class, lead.source_detail, lead.source_campaign, lead.source_ad]
        .some(value => String(value || "").toLowerCase().includes(query));
    });
  }

  function renderCounts() {
    const now = Date.now();
    const open = leads.filter(lead => !["ADMITTED", "NOT_INTERESTED", "INVALID"].includes(lead.status)).length;
    const due = leads.filter(lead => lead.next_follow_up_at && new Date(lead.next_follow_up_at).valueOf() <= now && !["ADMITTED", "NOT_INTERESTED", "INVALID"].includes(lead.status)).length;
    const visits = leads.filter(lead => lead.status === "VISIT_SCHEDULED").length;
    const admitted = leads.filter(lead => lead.status === "ADMITTED").length;
    [["admission-leads-count-open", open], ["admission-leads-count-due", due], ["admission-leads-count-visits", visits], ["admission-leads-count-admitted", admitted]].forEach(([id, value]) => {
      if (byId(id)) byId(id).textContent = String(value);
    });
  }

  function renderList() {
    const list = byId("admission-lead-list");
    if (!list) return;
    const rows = filteredLeads();
    if (!rows.length) {
      list.innerHTML = `<div class="rounded-xl bg-slate-50 p-5 text-center text-xs text-slate-500">${leads.length ? "No enquiries match those filters." : "No enquiries yet. Add one, import a CSV, or connect a Meta Lead Form."}</div>`;
      return;
    }
    list.innerHTML = rows.map(lead => {
      const due = lead.next_follow_up_at && new Date(lead.next_follow_up_at).valueOf() <= Date.now() && !["ADMITTED", "NOT_INTERESTED", "INVALID"].includes(lead.status);
      const dialNumber = String(lead.phone || "").replace(/[^\d+]/g, "");
      const canCall = dialNumber.replace(/\D/g, "").length >= 5;
      const statusOptions = Object.entries(STATUS_LABELS).map(([value, label]) =>
        `<option value="${value}" ${lead.status === value ? "selected" : ""}>${escapeHtml(label)}</option>`
      ).join("");
      return `<article class="rounded-xl border ${selectedLeadId === lead.id ? "border-emerald-400 bg-emerald-50/40" : "border-slate-200 bg-white"} p-3">
        <div class="flex flex-wrap items-start justify-between gap-3">
          <div class="min-w-0 flex-1"><div class="flex flex-wrap items-center gap-2"><h3 class="truncate text-sm font-extrabold text-slate-900">${escapeHtml(lead.guardian_name)}</h3><span class="rounded-full bg-slate-100 px-2 py-1 text-[9px] font-bold text-slate-600">${escapeHtml(labelFor(STATUS_LABELS, lead.status))}</span>${due ? `<span class="rounded-full bg-rose-50 px-2 py-1 text-[9px] font-bold text-rose-700">Follow-up due</span>` : ""}</div>
            <p class="mt-1 text-xs text-slate-600">${escapeHtml(lead.phone)}${lead.email ? ` · ${escapeHtml(lead.email)}` : ""}</p>
            <p class="mt-1 text-[10px] font-semibold text-emerald-800">Enquiry date: ${escapeHtml(lead.created_at ? new Date(lead.created_at).toLocaleDateString() : "Date unavailable")}</p>
            ${lead.guardian_address ? `<p class="mt-1 line-clamp-2 text-[10px] text-slate-500">${escapeHtml(lead.guardian_address)}</p>` : ""}
            <p class="mt-1 text-[10px] text-slate-500">${lead.child_name ? `Child: ${escapeHtml(lead.child_name)} · ` : ""}${lead.requested_class ? `Class: ${escapeHtml(lead.requested_class)} · ` : ""}${escapeHtml(labelFor(SOURCE_LABELS, lead.source_platform))}${lead.source_campaign ? ` · ${escapeHtml(lead.source_campaign)}` : ""}</p>
            <p class="mt-1 text-[10px] text-slate-500">${lead.assigned_to ? `Assigned: ${escapeHtml(lead.assigned_to)} · ` : "Unassigned · "}${lead.next_follow_up_at ? `Next: ${escapeHtml(formatDate(lead.next_follow_up_at))}` : "No follow-up scheduled"}</p>
          </div>
        </div>
        <div class="mt-3 flex flex-wrap gap-2">
          ${canCall ? `<a href="tel:${escapeHtml(dialNumber)}" aria-label="Call ${escapeHtml(lead.guardian_name)}" class="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-extrabold text-emerald-800">☎ Call</a>` : `<span aria-disabled="true" class="inline-flex min-h-10 items-center rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] font-bold text-slate-400">☎ No phone</span>`}
          <button type="button" data-admission-quick-followup="${escapeHtml(lead.id)}" aria-expanded="false" class="inline-flex min-h-10 items-center justify-center rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] font-extrabold text-amber-800">Follow-up Status</button>
          <button type="button" data-admission-open-lead="${escapeHtml(lead.id)}" class="ml-auto inline-flex min-h-10 items-center justify-center rounded-lg border border-emerald-200 px-3 py-2 text-[11px] font-extrabold text-emerald-800">Manage</button>
        </div>
        <div data-admission-quick-panel="${escapeHtml(lead.id)}" class="hidden mt-3 rounded-xl border border-amber-100 bg-amber-50/50 p-3">
          <div class="grid gap-2 sm:grid-cols-2">
            <label class="text-[10px] font-bold text-slate-700">Follow-up status
              <select data-admission-quick-status class="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs">${statusOptions}</select>
            </label>
            <label class="text-[10px] font-bold text-slate-700">Next follow-up (optional)
              <input data-admission-quick-date type="datetime-local" value="${escapeHtml(toLocalDateTimeInput(lead.next_follow_up_at))}" class="mt-1 w-full rounded-lg border border-slate-300 bg-white p-2.5 text-xs">
            </label>
          </div>
          <p class="mt-2 text-[10px] text-slate-500">Leave the date blank to keep the existing follow-up schedule.</p>
          <div class="mt-2 flex justify-end">
            <button type="button" data-admission-quick-save="${escapeHtml(lead.id)}" class="rounded-lg bg-amber-700 px-4 py-2.5 text-[11px] font-extrabold text-white">Save status</button>
          </div>
        </div>
      </article>`;
    }).join("");
    list.querySelectorAll("[data-admission-quick-followup]").forEach(button => button.addEventListener("click", () => {
      const panel = Array.from(list.querySelectorAll("[data-admission-quick-panel]")).find(item => item.dataset.admissionQuickPanel === button.dataset.admissionQuickFollowup);
      if (!panel) return;
      const opening = panel.classList.contains("hidden");
      panel.classList.toggle("hidden", !opening);
      button.setAttribute("aria-expanded", String(opening));
    }));
    list.querySelectorAll("[data-admission-quick-save]").forEach(button => button.addEventListener("click", () => saveQuickFollowup(button)));
  }

  async function saveQuickFollowup(button) {
    if (busy) return;
    const leadId = String(button.dataset.admissionQuickSave || "");
    const lead = leads.find(item => item.id === leadId);
    const panel = button.closest("[data-admission-quick-panel]");
    const status = panel?.querySelector("[data-admission-quick-status]")?.value || "";
    const localDate = String(panel?.querySelector("[data-admission-quick-date]")?.value || "");
    if (!lead || !Object.prototype.hasOwnProperty.call(STATUS_LABELS, status)) {
      setStatus("Choose a valid follow-up status.", true);
      return;
    }
    const followUpDate = localDate ? new Date(localDate) : null;
    if (followUpDate && Number.isNaN(followUpDate.valueOf())) {
      setStatus("Enter a valid follow-up date and time.", true);
      return;
    }
    const changes = { status };
    if (localDate) changes.next_follow_up_at = followUpDate.toISOString();
    try {
      setBusy(true);
      const { error } = await client.from(TABLE).update(changes).eq("id", leadId).eq("school_code", "ashiana");
      if (error) throw error;
      await refresh();
      setStatus("Follow-up status saved and added to the lead history.");
    } catch (error) {
      setStatus(`Could not save follow-up status: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  function renderMappings() {
    const list = byId("admission-meta-form-mapping-list");
    if (!list) return;
    if (!formMappings.length) {
      list.innerHTML = `<p class="rounded-lg bg-slate-50 p-3">No Meta form mappings saved. Incoming Meta leads will be marked as “Meta (unmapped)”.</p>`;
      return;
    }
    list.innerHTML = formMappings.map(mapping => `<div class="flex items-center justify-between gap-3 rounded-lg border border-slate-100 p-2"><span class="min-w-0 break-all"><strong class="font-bold text-slate-700">${escapeHtml(labelFor(SOURCE_LABELS, mapping.source_platform))}</strong><span class="ml-1 text-slate-500">Form ${escapeHtml(mapping.meta_form_id)}</span>${mapping.active ? "" : `<span class="ml-1 text-rose-600">(inactive)</span>`}</span><button type="button" data-admission-toggle-map="${escapeHtml(mapping.id)}" data-active="${mapping.active ? "true" : "false"}" class="shrink-0 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-bold text-slate-600">${mapping.active ? "Deactivate" : "Activate"}</button></div>`).join("");
    list.querySelectorAll("[data-admission-toggle-map]").forEach(button => button.addEventListener("click", () => toggleMapping(button.dataset.admissionToggleMap, button.dataset.active !== "true")));
  }

  async function refresh() {
    if (!client) return;
    setStatus("Loading admission enquiries…");
    const pageSize = 1000;
    const loaded = [];
    for (let offset = 0; offset < 100000; offset += pageSize) {
      const result = await client.from(TABLE).select("id,guardian_name,phone,email,guardian_address,child_name,requested_class,academic_session,source_platform,source_campaign,source_ad,source_detail,meta_form_id,status,assigned_to,next_follow_up_at,inquiry_notes,created_at,updated_at").eq("school_code", "ashiana").order("created_at", { ascending: false }).range(offset, offset + pageSize - 1);
      if (result.error) throw result.error;
      loaded.push(...(result.data || []));
      if ((result.data || []).length < pageSize) break;
    }
    leads = loaded;
    const mappingResult = await client.from("admission_meta_form_mappings").select("id,meta_form_id,source_platform,active").eq("school_code", "ashiana").order("meta_form_id");
    if (mappingResult.error) throw mappingResult.error;
    formMappings = mappingResult.data || [];
    renderCounts();
    renderList();
    renderMappings();
    setStatus(`${leads.length} admission ${leads.length === 1 ? "enquiry" : "enquiries"} loaded. Changes are recorded in the follow-up history.`);
  }

  function fillLeadDetail(lead) {
    const panel = byId("admission-lead-detail");
    const form = byId("admission-lead-update-form");
    if (!panel || !form || !lead) return;
    panel.classList.remove("hidden");
    panel.style.removeProperty("display");
    byId("admission-lead-detail-title").textContent = `${lead.guardian_name}${lead.child_name ? ` · ${lead.child_name}` : ""}`;
    byId("admission-lead-detail-subtitle").textContent = `${lead.phone}${lead.email ? ` · ${lead.email}` : ""}${lead.requested_class ? ` · ${lead.requested_class}` : ""} · ${labelFor(SOURCE_LABELS, lead.source_platform)}`;
    form.elements.status.value = lead.status || "NEW";
    form.elements.assigned_to.value = lead.assigned_to || "";
    form.elements.next_follow_up_at.value = toLocalDateTimeInput(lead.next_follow_up_at);
    form.elements.inquiry_notes.value = lead.inquiry_notes || "";
    form.elements.guardian_address.value = lead.guardian_address || "";
  }

  async function selectLead(id) {
    selectedLeadId = String(id || "");
    renderList();
    const lead = leads.find(item => item.id === selectedLeadId);
    if (!lead) return;
    fillLeadDetail(lead);
    byId("admission-lead-detail")?.scrollIntoView({ behavior: "smooth", block: "start" });
    const list = byId("admission-lead-activity-list");
    list.textContent = "Loading history…";
    const { data, error } = await client.from(ACTIVITY_TABLE).select("id,action,details,actor_label,created_at").eq("lead_id", selectedLeadId).order("created_at", { ascending: false }).limit(100);
    if (error) {
      list.textContent = `Could not load follow-up history: ${error.message}`;
      return;
    }
    const events = data || [];
    if (!events.length) {
      list.innerHTML = `<p class="rounded-lg bg-slate-50 p-3">No follow-up history is recorded yet.</p>`;
      return;
    }
    list.innerHTML = events.map(event => {
      let summary = "Details updated";
      if (event.action === "CREATED") summary = `Enquiry received from ${labelFor(SOURCE_LABELS, event.details?.source_platform)}`;
      if (event.action === "NOTE") summary = String(event.details?.note || "Follow-up note");
      if (event.action === "UPDATED") {
        const changeLabels = Object.keys(event.details || {}).map(key => {
          const value = event.details[key];
          if (key === "status") return `Status: ${labelFor(STATUS_LABELS, value?.from)} → ${labelFor(STATUS_LABELS, value?.to)}`;
          if (key === "assigned_to") return `Assignment: ${value?.to || "unassigned"}`;
          if (key === "next_follow_up_at") return `Follow-up scheduled: ${value?.to ? formatDate(value.to) : "cleared"}`;
          if (key === "inquiry_notes") return "Enquiry notes updated";
          if (key === "guardian_address") return "Home address updated";
          if (["guardian_name", "phone", "email", "child_name", "requested_class", "academic_session", "source_platform"].includes(key)) return `${key.replaceAll("_", " ")} updated`;
          return key.replaceAll("_", " ");
        });
        summary = changeLabels.join(" · ") || summary;
      }
      return `<article class="rounded-lg border border-slate-100 p-3"><div class="flex flex-wrap justify-between gap-1"><strong class="text-slate-700">${escapeHtml(summary)}</strong><time class="text-slate-400">${escapeHtml(formatDate(event.created_at))}</time></div><p class="mt-1 text-slate-500">${escapeHtml(event.actor_label || "School user")}</p></article>`;
    }).join("");
  }

  async function saveLead(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const row = {
      school_code: "ashiana",
      guardian_name: String(values.get("guardian_name") || "").trim(),
      phone: String(values.get("phone") || "").trim(),
      email: String(values.get("email") || "").trim() || null,
      guardian_address: String(values.get("guardian_address") || "").trim() || null,
      child_name: String(values.get("child_name") || "").trim() || null,
      requested_class: String(values.get("requested_class") || "").trim() || null,
      academic_session: String(values.get("academic_session") || "").trim() || null,
      source_platform: normalizeSource(values.get("source_platform")),
      source_detail: String(values.get("source_detail") || "").trim() || null,
      inquiry_notes: String(values.get("inquiry_notes") || "").trim() || null,
      status: "NEW"
    };
    if (row.guardian_name.length < 2 || row.phone.length < 5) {
      setStatus("Enter a parent or guardian name and a valid contact phone number.", true);
      return;
    }
    try {
      setBusy(true);
      const { error } = await client.from(TABLE).insert(row);
      if (error) throw error;
      form.reset();
      form.elements.source_platform.value = "OTHER";
      await refresh();
      setStatus("Enquiry saved.");
    } catch (error) {
      setStatus(`Could not save enquiry: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  async function updateLead(event) {
    event.preventDefault();
    if (busy || !selectedLeadId) return;
    const values = new FormData(event.currentTarget);
    const followUpLocal = String(values.get("next_follow_up_at") || "");
    const followUpDate = followUpLocal ? new Date(followUpLocal) : null;
    if (followUpDate && Number.isNaN(followUpDate.valueOf())) {
      setStatus("Enter a valid follow-up date and time.", true);
      return;
    }
    try {
      setBusy(true);
      const { error } = await client.from(TABLE).update({
        status: String(values.get("status") || "NEW"),
        assigned_to: String(values.get("assigned_to") || "").trim().toLowerCase() || null,
        next_follow_up_at: followUpDate ? followUpDate.toISOString() : null,
        inquiry_notes: String(values.get("inquiry_notes") || "").trim() || null,
        guardian_address: String(values.get("guardian_address") || "").trim() || null
      }).eq("id", selectedLeadId).eq("school_code", "ashiana");
      if (error) throw error;
      await refresh();
      const lead = leads.find(item => item.id === selectedLeadId);
      if (lead) await selectLead(lead.id);
      setStatus("Follow-up details saved and added to the history.");
    } catch (error) {
      setStatus(`Could not update enquiry: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  async function addNote(event) {
    event.preventDefault();
    if (busy || !selectedLeadId) return;
    const input = byId("admission-lead-new-note");
    const note = String(input?.value || "").trim();
    if (!note || note.length > 2000) return;
    try {
      setBusy(true);
      const { data: authData, error: authError } = await client.auth.getUser();
      if (authError || !authData?.user?.id) throw authError || new Error("Sign in again before recording a note.");
      const { error } = await client.from(ACTIVITY_TABLE).insert({
        lead_id: selectedLeadId,
        action: "NOTE",
        details: { note },
        actor_id: authData.user.id,
        actor_label: authData.user.email || currentUser?.staffRecord?.name || currentUser?.username || "School user"
      });
      if (error) throw error;
      input.value = "";
      await selectLead(selectedLeadId);
      setStatus("Follow-up note added.");
    } catch (error) {
      setStatus(`Could not add follow-up note: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  async function toggleMapping(id, active) {
    if (busy) return;
    try {
      setBusy(true);
      const { error } = await client.from("admission_meta_form_mappings").update({ active }).eq("id", id).eq("school_code", "ashiana");
      if (error) throw error;
      await refresh();
      setStatus(`Meta form mapping ${active ? "activated" : "deactivated"}.`);
    } catch (error) {
      setStatus(`Could not update form mapping: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  async function saveMapping(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const metaFormId = String(values.get("meta_form_id") || "").trim();
    if (!metaFormId) return;
    try {
      setBusy(true);
      const { error } = await client.from("admission_meta_form_mappings").upsert({
        school_code: "ashiana", meta_form_id: metaFormId,
        source_platform: normalizeSource(values.get("source_platform")), active: true
      }, { onConflict: "school_code,meta_form_id" });
      if (error) throw error;
      form.reset();
      await refresh();
      setStatus("Meta form platform mapping saved.");
    } catch (error) {
      setStatus(`Could not save Meta mapping: ${error.message || "Database request failed."}`, true);
    } finally { setBusy(false); }
  }

  function parseCsv(text) {
    const rows = [];
    let row = [], cell = "", quoted = false;
    for (let i = 0; i < text.length; i += 1) {
      const char = text[i];
      if (quoted && char === '"' && text[i + 1] === '"') { cell += '"'; i += 1; }
      else if (char === '"') quoted = !quoted;
      else if (char === "," && !quoted) { row.push(cell); cell = ""; }
      else if ((char === "\n" || char === "\r") && !quoted) {
        if (char === "\r" && text[i + 1] === "\n") i += 1;
        row.push(cell); cell = "";
        if (row.some(value => value.trim())) rows.push(row);
        row = [];
      } else cell += char;
    }
    row.push(cell);
    if (row.some(value => value.trim())) rows.push(row);
    if (quoted) throw new Error("CSV has a quotation mark that was not closed.");
    if (!rows.length) return [];
    const headers = rows.shift().map(header => header.trim().toLowerCase().replace(/\s+/g, "_").replace(/[^a-z0-9_]/g, ""));
    const aliases = { parent_name: "guardian_name", guardian: "guardian_name", parent_guardian_name: "guardian_name", parentguardian_name: "guardian_name", phone_number: "phone", mobile: "phone", child_name_: "child_name", class: "requested_class", class_of_interest: "requested_class", choose_class: "requested_class", session: "academic_session", source: "source_platform", notes: "inquiry_notes", campaign: "source_detail", street_address: "guardian_address", created_time: "created_at", lead_date: "created_at", enquiry_date: "created_at", enquirydate: "created_at", inquiry_date: "created_at", date: "created_at", date_created: "created_at", created_date: "created_at", lead_created_at: "created_at", timestamp: "created_at" };
    const mapped = headers.map(header => aliases[header] || header);
    if (!mapped.includes("guardian_name") || !mapped.includes("phone")) throw new Error("CSV must include guardian_name and phone columns.");
    return rows.map(values => Object.fromEntries(mapped.map((key, index) => [key, String(values[index] || "").trim()])));
  }

  async function importCsv() {
    const file = byId("admission-lead-csv")?.files?.[0];
    if (!file || busy) { setStatus("Choose a CSV file to import.", true); return; }
    if (file.size > 2 * 1024 * 1024) { setStatus("CSV file must be 2 MB or smaller.", true); return; }
    try {
      setBusy(true);
      const records = parseCsv(await file.text());
      if (!records.length) throw new Error("CSV has no data rows.");
      if (records.length > 1000) throw new Error("Import up to 1,000 rows per file.");
      const accepted = [], invalid = [];
      let unparsedDates = 0;
      records.forEach((record, index) => {
        const guardianName = String(record.guardian_name || "").trim();
        const phone = String(record.phone || "").trim();
        const email = String(record.email || "").trim();
        if (guardianName.length < 2 || guardianName.length > 160 || phone.length < 5 || phone.length > 40 || email.length > 254 || String(record.child_name || "").length > 160 || String(record.requested_class || "").length > 80 || String(record.academic_session || "").length > 30 || String(record.guardian_address || "").length > 500 || String(record.source_detail || record.source_campaign || "").length > 500 || String(record.inquiry_notes || "").length > 4000) { invalid.push(index + 2); return; }
        const createdAt = parseImportedDate(record.created_at);
        if (record.created_at && !createdAt) { unparsedDates += 1; invalid.push(index + 2); return; }
        accepted.push({
          school_code: "ashiana", guardian_name: guardianName, phone,
          email: email || null,
          guardian_address: String(record.guardian_address || "").trim() || null,
          child_name: String(record.child_name || "").trim() || null,
          requested_class: String(record.requested_class || "").trim() || null,
          academic_session: String(record.academic_session || "").trim() || null,
          source_platform: normalizeSource(record.source_platform),
          source_detail: String(record.source_detail || record.source_campaign || "").trim() || null,
          inquiry_notes: String(record.inquiry_notes || "").trim() || null,
          ...(createdAt ? { created_at: createdAt } : {})
        });
      });
      if (!accepted.length) throw new Error("No rows had both a guardian name and valid phone.");
      const { error } = await client.from(TABLE).insert(accepted);
      if (error) throw error;
      const inserted = accepted.length;
      byId("admission-lead-csv").value = "";
      await refresh();
      setStatus(`Imported ${inserted} enquiries.${invalid.length ? ` Skipped ${invalid.length} row(s) with missing or overlong fields.` : ""}${unparsedDates ? ` Skipped ${unparsedDates} row(s) with unrecognized enquiry dates.` : ""}`);
    } catch (error) {
      setStatus(`CSV import failed: ${error.message || "Could not read this file."}`, true);
    } finally { setBusy(false); }
  }

  function downloadImportTemplate() {
    const headers = ["guardian_name", "phone", "email", "guardian_address", "child_name", "requested_class", "academic_session", "source_platform", "created_at", "inquiry_notes"];
    const sample = ["Parent Name", "9876543210", "parent@example.com", "Sector 46, Chandigarh", "Child Name", "Nursery", "2026-27", "WALK_IN", "17/12/2026", "Initial enquiry"];
    const blob = new Blob(["\uFEFF", [headers, sample].map(row => row.map(csvCell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "Ashiana-Admission-Leads-Import-Template.csv";
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }

  function csvCell(value) {
    const text = String(value ?? "");
    return `"${text.replace(/"/g, '""')}"`;
  }
  function exportCsv() {
    const headers = ["guardian_name", "phone", "email", "guardian_address", "child_name", "requested_class", "academic_session", "source_platform", "source_campaign", "source_detail", "status", "assigned_to", "next_follow_up_at", "inquiry_notes", "created_at"];
    const lines = [headers.map(csvCell).join(","), ...filteredLeads().map(lead => headers.map(key => csvCell(lead[key])).join(","))];
    const blob = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `Ashiana-Admission-Leads-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(anchor); anchor.click(); anchor.remove(); URL.revokeObjectURL(url);
  }

  function bindUi() {
    const leadList = byId("admission-lead-list");
    if (leadList && !leadList.dataset.manageHandlerBound) {
      leadList.dataset.manageHandlerBound = "true";
      leadList.addEventListener("click", event => {
        const button = event.target.closest("[data-admission-open-lead]");
        if (!button || !leadList.contains(button)) return;
        event.preventDefault();
        event.stopPropagation();
        selectLead(button.dataset.admissionOpenLead);
      });
    }
    byId("admission-lead-form")?.addEventListener("submit", saveLead);
    byId("admission-lead-update-form")?.addEventListener("submit", updateLead);
    byId("admission-lead-note-form")?.addEventListener("submit", addNote);
    byId("admission-meta-form-mapping")?.addEventListener("submit", saveMapping);
    byId("admission-lead-import")?.addEventListener("click", importCsv);
    byId("admission-leads-export")?.addEventListener("click", exportCsv);
    ["admission-lead-search", "admission-lead-status-filter", "admission-lead-source-filter", "admission-lead-date-from", "admission-lead-date-to"].forEach(id => byId(id)?.addEventListener("input", renderList));
    byId("admission-lead-date-clear")?.addEventListener("click", () => { byId("admission-lead-date-from").value = ""; byId("admission-lead-date-to").value = ""; renderList(); });
    byId("admission-lead-template")?.addEventListener("click", downloadImportTemplate);
    byId("admission-lead-detail-close")?.addEventListener("click", () => {
      selectedLeadId = "";
      byId("admission-lead-detail")?.classList.add("hidden");
      renderList();
    });
  }

  window.AdmissionLeads = {
    async load(context = {}) {
      if (context.client) client = context.client;
      if (context.user) currentUser = context.user;
      if (!client) { setStatus("Sign in with a school account to manage admission leads.", true); return; }
      try { await refresh(); }
      catch (error) { setStatus(`Could not load admission leads: ${error.message || "Apply the admissions migration and check role access."}`, true); }
    }
  };

  bindUi();
})();
