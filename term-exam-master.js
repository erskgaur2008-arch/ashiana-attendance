/* Term & Exam Master module for #admin-tab-report-cards.
   Manages public.school_terms and public.school_exams and syncs directly with
   Exam & Subject Assignment, Admit Cards, Marks Entry & Report Cards. */
(function () {
  "use strict";
  const EXAM_TYPES = [
    "Unit Test-I", "Unit Test-II", "Unit Test-III", "Unit Test-IV",
    "Internal Assessment-I", "Internal Assessment-II",
    "Internal Assessment-III", "Internal Assessment-IV",
    "Half-Yearly", "Annual", "Term I", "Term II", "Unit Test", "Term", "Other"
  ];
  const STATUSES = ["Draft", "Active", "Completed"];
  let state = { sessions: [], terms: [], termRows: [], exams: [] };
  let editingTermId = null;
  let editingExamId = null;
  let migrationMissing = false;

  const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const $ = (id) => document.getElementById(id);
  const db = () => window.__ashianaMainSupabaseClient || (typeof supabaseClient !== "undefined" ? supabaseClient : null);

  function setMsg(id, text, isError) {
    const el = $(id);
    if (!el) return;
    el.className = "ashiana-tem-msg " + (isError ? "is-error" : "is-ok");
    el.textContent = text;
    el.classList.remove("hidden");
  }

  function installSection() {
    const host = $("admin-tab-report-cards");
    if (!host || $("ashiana-term-exam-master")) return;
    const sec = document.createElement("section");
    sec.id = "ashiana-term-exam-master";
    sec.className = "bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5";
    sec.innerHTML =
      '<div class="flex flex-wrap items-center justify-between gap-2 mb-4">' +
        '<div>' +
          '<h3 class="text-base font-extrabold text-slate-900">Term &amp; Exam Master</h3>' +
          '<p class="text-xs text-slate-500 mt-0.5">Terms and Exams created here automatically sync with Exam Assignment, Admit Cards, Marks Entry &amp; Report Cards.</p>' +
        '</div>' +
        '<div class="flex items-center gap-2">' +
          '<span class="ashiana-tem-link-chip">Linked to all exam modules</span>' +
          '<button type="button" id="tem-refresh-btn" class="ashiana-tem-outline-btn">↻ Refresh</button>' +
        '</div>' +
      '</div>' +
      '<div id="tem-migration-note" class="hidden ashiana-tem-warn mb-4"></div>' +
      '<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)]">' +
        '<!-- TERM MASTER -->' +
        '<div class="ashiana-tem-card">' +
          '<div class="flex items-center justify-between mb-3"><h4 class="text-sm font-extrabold text-slate-800">Terms</h4><span id="tem-term-count" class="ashiana-tem-count">0</span></div>' +
          '<form id="tem-term-form" class="grid grid-cols-[1fr_76px] gap-2 mb-3">' +
            '<input id="tem-term-name" type="text" maxlength="60" placeholder="Term name (e.g. Term I, Pre-Board)" class="ashiana-tem-input" required>' +
            '<input id="tem-term-order" type="number" min="0" max="9999" value="30" title="Display order" class="ashiana-tem-input">' +
            '<label class="flex items-center gap-2 text-xs font-semibold text-slate-600"><input id="tem-term-active" type="checkbox" checked class="accent-[#087ab7]"> Active</label>' +
            '<div class="flex gap-1.5 justify-end">' +
              '<button type="button" id="tem-term-cancel" class="hidden ashiana-tem-outline-btn">Cancel</button>' +
              '<button type="submit" id="tem-term-save" class="ashiana-tem-primary-btn">+ Save Term</button>' +
            '</div>' +
          '</form>' +
          '<div id="tem-term-msg" class="hidden mb-2" role="status"></div>' +
          '<div id="tem-term-list" class="space-y-1.5 max-h-60 overflow-y-auto"></div>' +
        '</div>' +
        '<!-- EXAM MASTER -->' +
        '<div class="ashiana-tem-card">' +
          '<div class="flex items-center justify-between mb-3"><h4 class="text-sm font-extrabold text-slate-800">Exams</h4><span id="tem-exam-count" class="ashiana-tem-count">0</span></div>' +
          '<form id="tem-exam-form" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 mb-3">' +
            '<select id="tem-exam-session" class="ashiana-tem-input" required><option value="">Session...</option></select>' +
            '<select id="tem-exam-term" class="ashiana-tem-input" required><option value="">Term...</option></select>' +
            '<input id="tem-exam-name" type="text" maxlength="100" placeholder="Exam name (e.g. Pre-Board I)" class="ashiana-tem-input" required>' +
            '<select id="tem-exam-type" class="ashiana-tem-input">' + EXAM_TYPES.map((t) => '<option value="' + esc(t) + '">' + esc(t) + "</option>").join("") + "</select>" +
            '<select id="tem-exam-status" class="ashiana-tem-input">' + STATUSES.map((s) => '<option value="' + esc(s) + '"' + (s === "Active" ? " selected" : "") + ">" + esc(s) + "</option>").join("") + "</select>" +
            '<div class="flex gap-1.5">' +
              '<button type="button" id="tem-exam-cancel" class="hidden ashiana-tem-outline-btn">Cancel</button>' +
              '<button type="submit" id="tem-exam-save" class="flex-1 ashiana-tem-primary-btn">+ Save Exam</button>' +
            '</div>' +
          '</form>' +
          '<div id="tem-exam-msg" class="hidden mb-2" role="status"></div>' +
          '<div class="overflow-x-auto max-h-60 rounded-xl border border-slate-200">' +
            '<table class="w-full text-left text-xs">' +
              '<thead><tr><th class="p-2">Exam</th><th class="p-2">Term</th><th class="p-2">Session</th><th class="p-2">Status</th><th class="p-2 text-right">Edit</th></tr></thead>' +
              '<tbody id="tem-exam-tbody"></tbody>' +
            '</table>' +
          '</div>' +
        '</div>' +
      '</div>';

    const firstSection = host.querySelector(":scope > section");
    if (firstSection) host.insertBefore(sec, firstSection);
    else host.prepend(sec);

    $("tem-refresh-btn").addEventListener("click", loadMaster);
    $("tem-term-cancel").addEventListener("click", resetTermForm);
    $("tem-exam-cancel").addEventListener("click", resetExamForm);
    $("tem-term-form").addEventListener("submit", saveTerm);
    $("tem-exam-form").addEventListener("submit", saveExam);
  }

  function resetTermForm() {
    editingTermId = null;
    $("tem-term-name").value = "";
    $("tem-term-order").value = "30";
    $("tem-term-active").checked = true;
    $("tem-term-save").textContent = "+ Save Term";
    $("tem-term-cancel").classList.add("hidden");
  }

  function resetExamForm() {
    editingExamId = null;
    $("tem-exam-name").value = "";
    $("tem-exam-type").value = "Other";
    $("tem-exam-status").value = "Active";
    $("tem-exam-save").textContent = "+ Save Exam";
    $("tem-exam-cancel").classList.add("hidden");
  }

  function render() {
    const terms = state.termRows.length
      ? state.termRows
      : (state.terms || []).map((name, i) => ({
          id: null, name, sort_order: (i + 1) * 10, active: true,
          exam_count: state.exams.filter((e) => e.term === name).length
        }));
    $("tem-term-count").textContent = String(terms.length);
    $("tem-exam-count").textContent = String(state.exams.length);

    const sessionSel = $("tem-exam-session");
    const prevSess = sessionSel.value;
    sessionSel.innerHTML = '<option value="">Session...</option>' + state.sessions.map((s) =>
      '<option value="' + esc(s.id) + '">' + esc(s.label) + (s.is_active ? " · Active" : "") + "</option>"
    ).join("");
    if (prevSess) sessionSel.value = prevSess;
    else {
      const active = state.sessions.find((s) => s.is_active);
      if (active) sessionSel.value = active.id;
    }

    const termSel = $("tem-exam-term");
    const prevTerm = termSel.value;
    termSel.innerHTML = '<option value="">Term...</option>' + terms.filter((t) => t.active !== false).map((t) =>
      '<option value="' + esc(t.id || t.name) + '">' + esc(t.name) + "</option>"
    ).join("");
    if (prevTerm) termSel.value = prevTerm;

    $("tem-term-list").innerHTML = terms.length ? terms.map((t) =>
      '<div class="ashiana-tem-term-row">' +
        '<div><b>' + esc(t.name) + '</b> <small>' + Number(t.exam_count || 0) + ' exam(s)</small></div>' +
        '<div class="flex items-center gap-1.5">' +
          '<span class="ashiana-tem-status ' + (t.active === false ? "is-muted" : "is-ok") + '">' + (t.active === false ? "Inactive" : "Active") + '</span>' +
          (t.id ? '<button type="button" data-edit-term="' + esc(t.id) + '" class="ashiana-tem-mini-btn">Edit</button>' : "") +
        '</div>' +
      '</div>'
    ).join("") : '<p class="text-xs text-slate-500 p-2">No terms found.</p>';

    $("tem-exam-tbody").innerHTML = state.exams.length ? state.exams.map((e) =>
      '<tr class="border-t border-slate-100">' +
        '<td class="p-2 font-bold">' + esc(e.name) + '<div class="text-[10px] font-normal text-slate-400">' + esc(e.type || "") + '</div></td>' +
        '<td class="p-2 whitespace-nowrap"><span class="ashiana-tem-pill">' + esc(e.term || "Other") + '</span></td>' +
        '<td class="p-2 whitespace-nowrap text-slate-500">' + esc(e.session || "") + '</td>' +
        '<td class="p-2 whitespace-nowrap"><span class="ashiana-tem-status ' + (e.status === "Active" ? "is-ok" : e.status === "Completed" ? "is-done" : "is-muted") + '">' + esc(e.status || "Draft") + '</span></td>' +
        '<td class="p-2 text-right"><button type="button" data-edit-exam="' + esc(e.id) + '" class="ashiana-tem-mini-btn">Edit</button></td>' +
      '</tr>'
    ).join("") : '<tr><td colspan="5" class="p-4 text-center text-slate-500">No exams configured yet.</td></tr>';

    $("tem-term-list").querySelectorAll("[data-edit-term]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = state.termRows.find((x) => String(x.id) === btn.dataset.editTerm);
        if (!t) return;
        editingTermId = t.id;
        $("tem-term-name").value = t.name;
        $("tem-term-order").value = String(t.sort_order ?? 30);
        $("tem-term-active").checked = t.active !== false;
        $("tem-term-save").textContent = "Update Term";
        $("tem-term-cancel").classList.remove("hidden");
      });
    });
    $("tem-exam-tbody").querySelectorAll("[data-edit-exam]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const e = state.exams.find((x) => String(x.id) === btn.dataset.editExam);
        if (!e) return;
        editingExamId = e.id;
        $("tem-exam-session").value = e.session_id || "";
        $("tem-exam-term").value = e.term_id || e.term || "";
        $("tem-exam-name").value = e.name || "";
        $("tem-exam-type").value = e.type || "Other";
        $("tem-exam-status").value = e.status || "Active";
        $("tem-exam-save").textContent = "Update Exam";
        $("tem-exam-cancel").classList.remove("hidden");
      });
    });

    const note = $("tem-migration-note");
    if (note) {
      if (migrationMissing) {
        note.textContent = "Showing existing Terms & Exams. To add/edit custom Terms, apply migration supabase/migrations/20261222120000_term_and_exam_master.sql in Supabase.";
        note.classList.remove("hidden");
      } else {
        note.classList.add("hidden");
      }
    }
  }

  async function loadMaster() {
    installSection();
    const client = db();
    if (!client) return;
    if (typeof currentAuthUser !== "undefined" && String(currentAuthUser?.type || "").toUpperCase() !== "ADMIN") return;
    try {
      const { data, error } = await client.rpc("report_card_assignment_options");
      if (error) throw error;
      state = {
        sessions: Array.isArray(data?.sessions) ? data.sessions : [],
        terms: Array.isArray(data?.terms) ? data.terms : ["Term I", "Term II", "Other"],
        termRows: Array.isArray(data?.term_rows) ? data.term_rows : [],
        exams: Array.isArray(data?.exams) ? data.exams : []
      };
      migrationMissing = !state.termRows.length;
      render();
    } catch (e) {
      setMsg("tem-term-msg", e?.message || "Could not load terms & exams.", true);
    }
  }

  async function saveTerm(event) {
    event.preventDefault();
    const client = db();
    if (!client) return;
    const name = $("tem-term-name").value.trim();
    const sort_order = Number($("tem-term-order").value) || 30;
    const active = $("tem-term-active").checked;
    if (!name) return;
    const btn = $("tem-term-save");
    btn.disabled = true;
    try {
      const { data, error } = await client.rpc("admin_upsert_school_term", {
        p_id: editingTermId, p_name: name, p_sort_order: sort_order, p_active: active
      });
      if (error) throw error;
      if (!data?.success) throw new Error("Term could not be saved.");
      setMsg("tem-term-msg", editingTermId ? "Term updated and synced." : "Term created and linked to exam modules.", false);
      resetTermForm();
      await loadMaster();
      if (typeof window.refreshAdminReportCardAssignments === "function") await window.refreshAdminReportCardAssignments();
    } catch (e) {
      setMsg("tem-term-msg", e?.message || String(e), true);
    } finally {
      btn.disabled = false;
    }
  }

  async function saveExam(event) {
    event.preventDefault();
    const client = db();
    if (!client) return;
    const btn = $("tem-exam-save");
    btn.disabled = true;
    try {
      const { data, error } = await client.rpc("admin_upsert_school_exam", {
        p_id: editingExamId,
        p_academic_session_id: $("tem-exam-session").value || null,
        p_term_id: $("tem-exam-term").value || null,
        p_exam_name: $("tem-exam-name").value.trim(),
        p_exam_type: $("tem-exam-type").value,
        p_status: $("tem-exam-status").value
      });
      if (error) throw error;
      if (!data?.success) throw new Error("Exam could not be saved.");
      setMsg("tem-exam-msg", editingExamId ? "Exam updated across report cards & admit cards." : "Exam created and linked to exam modules.", false);
      resetExamForm();
      await loadMaster();
      if (typeof window.refreshAdminReportCardAssignments === "function") await window.refreshAdminReportCardAssignments();
    } catch (e) {
      setMsg("tem-exam-msg", e?.message || String(e), true);
    } finally {
      btn.disabled = false;
    }
  }

  window.refreshAdminTermExamMaster = loadMaster;
  const boot = () => {
    installSection();
    const prior = window.openAdminMenuPage;
    if (typeof prior === "function" && !window.__temWrappedOpen) {
      window.__temWrappedOpen = true;
      window.openAdminMenuPage = function (page) {
        const res = prior.apply(this, arguments);
        if (page === "report-cards") {
          installSection();
          window.setTimeout(loadMaster, 60);
        }
        return res;
      };
    }
    const tab = $("admin-tab-report-cards");
    if (tab && !tab.classList.contains("hidden")) void loadMaster();
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
