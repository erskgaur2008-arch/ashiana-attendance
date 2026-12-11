(() => {
  "use strict";

  const CLASS_ORDER = ["PRE-NURSERY", "NURSERY", "LKG", "UKG", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const CLASS_ALIASES = { "PRE-NUR": "PRE-NURSERY", "PRE NUR": "PRE-NURSERY", "PRE NURSERY": "PRE-NURSERY", "NUR": "NURSERY" };
  const state = { sessions: [], source: null, students: [], groups: [], catalogClasses: [], catalogSections: [], previewKey: "" };
  const byId = (id) => document.getElementById(id);
  const client = () => window.__ashianaMainSupabaseClient || window.supabaseClient || window.supabase || null;

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (char) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[char]);
  }

  function setStatus(message, isError = false) {
    const host = byId("academic-rollover-status");
    if (!host) return;
    host.className = "mt-4 rounded-xl border p-3 text-xs " + (isError
      ? "border-rose-200 bg-rose-50 text-rose-900"
      : "border-slate-200 bg-slate-50 text-slate-700");
    host.textContent = message;
  }

  function normalizeLabel(value) {
    const label = String(value || "").trim().replace(/[–—]/g, "-");
    const match = label.match(/^(\d{4})-(\d{2}|\d{4})$/);
    if (!match) return label;
    return match[1] + "-" + (match[2].length === 2 ? match[1].slice(0, 2) + match[2] : match[2]);
  }

  function labelYear(value) {
    const match = normalizeLabel(value).match(/^(\d{4})-(\d{4})$/);
    return match ? { start: Number(match[1]), end: Number(match[2]) } : null;
  }

  function calendarSessionLabel() {
    const now = new Date();
    const start = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return start + "-" + (start + 1);
  }

  function dateOnly(year, month, day) {
    return year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  }

  function defaultDates(label) {
    const parsed = labelYear(label) || labelYear(calendarSessionLabel());
    return { start: dateOnly(parsed.start, 4, 1), end: dateOnly(parsed.end, 3, 31) };
  }

  function nextLabel(label) {
    const parsed = labelYear(label);
    return parsed ? (parsed.start + 1) + "-" + (parsed.end + 1) : "2027-2028";
  }

  function plusYear(dateValue) {
    const parts = String(dateValue || "").split("-").map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return "";
    return dateOnly(parts[0] + 1, parts[1], Math.min(parts[2], parts[1] === 2 && parts[2] === 29 ? 28 : parts[2]));
  }

  function progression(className) {
    const current = canonicalClassName(className);
    const index = CLASS_ORDER.indexOf(current);
    if (index < 0) return { className: current, status: "ENROLLED" };
    if (index === CLASS_ORDER.length - 1) return { className: current, status: "PASSOUT" };
    return { className: CLASS_ORDER[index + 1], status: "ENROLLED" };
  }

  function canonicalClassName(className) {
    const raw = String(className || "").trim().toUpperCase().replace(/^CLASS\s+/, "");
    return CLASS_ALIASES[raw] || raw;
  }

  function catalogClassForName(className) {
    const exact = state.catalogClasses.find((row) => row.class_name === className);
    return exact || state.catalogClasses.find((row) => canonicalClassName(row.class_name) === canonicalClassName(className));
  }

  function rosterGroupKey(student) {
    return JSON.stringify([
      String(student.class_name || "").trim().toUpperCase(),
      String(student.section || "").trim().toUpperCase(),
    ]);
  }

  function clearPreview() {
    state.previewKey = "";
    const preview = byId("academic-rollover-preview");
    const apply = byId("academic-rollover-apply-button");
    if (preview) preview.classList.add("hidden");
    if (apply) apply.disabled = true;
  }

  function updateHeaderSession(session) {
    if (!session) return;
    if (typeof window.__ashianaRegisterAdminAcademicSession === "function") {
      window.__ashianaRegisterAdminAcademicSession(session.label);
    }
    if (typeof window.__ashianaSetAdminAcademicSession === "function") {
      window.__ashianaSetAdminAcademicSession(session.label);
    } else {
      const header = byId("admin-selected-academic-session");
      if (header) header.textContent = session.label.replace("-", "–");
    }
  }

  async function fetchAllStudents(db) {
    const rows = [];
    for (let from = 0; from < 20000; from += 1000) {
      const { data, error } = await db.from("student_roster")
        .select("id,student_name,enroll_no,class_name,section,roll_no,status")
        .eq("school_code", "ashiana").eq("status", "ACTIVE")
        .order("class_name").order("section").order("roll_no").order("student_name")
        .range(from, from + 999);
      if (error) throw error;
      rows.push(...(data || []));
      if (!data || data.length < 1000) return rows;
    }
    throw new Error("More than 20,000 active students were found. Ask an administrator to review the roster before rollover.");
  }

  function prepareCreateForm() {
    const labelInput = byId("academic-rollover-current-label");
    const startInput = byId("academic-rollover-current-start");
    const endInput = byId("academic-rollover-current-end");
    if (!labelInput || !startInput || !endInput) return;
    const label = calendarSessionLabel();
    const dates = defaultDates(label);
    if (!labelInput.value) labelInput.value = label;
    if (!startInput.value) startInput.value = dates.start;
    if (!endInput.value) endInput.value = dates.end;
    if (!state.sessions.length) {
      const details = byId("academic-rollover-create-current");
      if (details) details.open = true;
    }
  }

  function renderExistingSessions(sessions) {
    const wrap = byId("academic-rollover-existing-wrap");
    const host = byId("academic-rollover-existing-sessions");
    if (!wrap || !host) return;
    const available = sessions.filter((session) => !session.is_active);
    wrap.classList.toggle("hidden", !available.length);
    host.innerHTML = available.map((session) => (
      '<button type="button" data-activate-academic-session="' + escapeHtml(session.id) + '" class="rounded-xl border border-amber-300 bg-white p-3 text-left text-xs font-bold text-amber-950 hover:bg-amber-100">' +
      'Set ' + escapeHtml(session.label) + ' as current <span class="block mt-1 font-normal text-amber-800">' + escapeHtml(session.starts_on) + ' to ' + escapeHtml(session.ends_on) + '</span></button>'
    )).join("");
  }

  function buildGroups(students) {
    const grouped = new Map();
    students.forEach((student) => {
      const key = rosterGroupKey(student);
      if (!grouped.has(key)) {
        const defaultMove = progression(student.class_name);
        grouped.set(key, {
          key,
          className: String(student.class_name || "").trim(),
          section: String(student.section || "").trim(),
          count: 0,
          targetClass: defaultMove.className,
          targetSection: String(student.section || "").trim(),
          enrollmentStatus: defaultMove.status,
        });
      }
      grouped.get(key).count += 1;
    });
    state.groups = [...grouped.values()].sort((a, b) =>
      a.className.localeCompare(b.className, undefined, { numeric: true }) ||
      a.section.localeCompare(b.section, undefined, { numeric: true }));
  }

  function renderGroups() {
    const tbody = byId("academic-rollover-mapping-rows");
    const badge = byId("academic-rollover-mapping-count");
    if (!tbody) return;
    if (!state.groups.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="p-4 text-center text-slate-500">No active students were found. You can still create an empty session.</td></tr>';
      if (badge) badge.textContent = "0 classes";
      return;
    }
    const classes = [...new Set([...CLASS_ORDER, ...state.catalogClasses.map((row) => row.class_name), ...state.groups.map((group) => group.className).filter(Boolean)].map(canonicalClassName))];
    tbody.innerHTML = state.groups.map((group) => {
      const options = classes.map((className) => '<option value="' + escapeHtml(className) + '" ' + (className === group.targetClass ? "selected" : "") + '>' + escapeHtml(className) + '</option>').join("");
      const targetClass = catalogClassForName(group.targetClass);
      const targetSections = targetClass ? state.catalogSections.filter((row) => row.class_id === targetClass.id && row.active).map((row) => row.section) : [];
      const sectionField = state.catalogClasses.length
        ? '<select data-move-section class="w-24 rounded-lg border border-slate-300 bg-white p-2 text-xs">' +
          '<option value="">' + (targetSections.length ? 'Select section' : 'Add section in Classes &amp; Subjects') + '</option>' +
          targetSections.map((section) => '<option value="' + escapeHtml(section) + '" ' + (section === group.targetSection ? 'selected' : '') + '>' + escapeHtml(section) + '</option>').join("") + '</select>'
        : '<input data-move-section maxlength="20" class="w-24 rounded-lg border border-slate-300 p-2 text-xs" value="' + escapeHtml(group.targetSection) + '">';
      return '<tr data-rollover-group="' + escapeHtml(group.key) + '">' +
        '<td class="p-3 font-bold text-slate-800">' + escapeHtml(group.className) + ' · ' + escapeHtml(group.section) + '</td>' +
        '<td class="p-3">' + group.count.toLocaleString("en-IN") + '</td>' +
        '<td class="p-3"><select data-move-class class="w-full min-w-24 rounded-lg border border-slate-300 p-2 text-xs">' + options + '</select></td>' +
        '<td class="p-3">' + sectionField + '</td>' +
        '<td class="p-3"><select data-move-status class="w-full min-w-32 rounded-lg border border-slate-300 p-2 text-xs">' +
        '<option value="ENROLLED" ' + (group.enrollmentStatus === "ENROLLED" ? "selected" : "") + '>Continue / promote</option>' +
        '<option value="PASSOUT" ' + (group.enrollmentStatus === "PASSOUT" ? "selected" : "") + '>Pass out</option>' +
        '<option value="LEFT" ' + (group.enrollmentStatus === "LEFT" ? "selected" : "") + '>Left / transferred</option>' +
        '</select></td></tr>';
    }).join("");
    if (badge) badge.textContent = state.groups.length.toLocaleString("en-IN") + " class/section groups";
    tbody.querySelectorAll("[data-move-status]").forEach((select) => updateMoveFields(select.closest("tr")));
  }

  function refreshMoveSections(row) {
    const select = row?.querySelector("select[data-move-section]");
    if (!select) return;
    const className = row.querySelector("[data-move-class]")?.value || "";
    const classRow = catalogClassForName(className);
    const sections = classRow ? state.catalogSections.filter((item) => item.class_id === classRow.id && item.active).map((item) => item.section) : [];
    const prior = select.value;
    select.innerHTML = '<option value="">' + (sections.length ? 'Select section' : 'Add section in Classes &amp; Subjects') + '</option>' +
      sections.map((section) => '<option value="' + escapeHtml(section) + '">' + escapeHtml(section) + '</option>').join("");
    if (sections.includes(prior)) select.value = prior;
  }

  function updateMoveFields(row) {
    if (!row) return;
    const isEnrolled = row.querySelector("[data-move-status]")?.value === "ENROLLED";
    const classInput = row.querySelector("[data-move-class]");
    const sectionInput = row.querySelector("[data-move-section]");
    if (classInput) classInput.disabled = !isEnrolled;
    if (sectionInput) sectionInput.disabled = !isEnrolled;
  }

  function readGroupDecisions() {
    const tbody = byId("academic-rollover-mapping-rows");
    const result = new Map();
    tbody?.querySelectorAll("tr[data-rollover-group]").forEach((row) => {
      result.set(row.dataset.rolloverGroup, {
        className: String(row.querySelector("[data-move-class]")?.value || "").trim(),
        section: String(row.querySelector("[data-move-section]")?.value || "").trim(),
        status: String(row.querySelector("[data-move-status]")?.value || "").trim().toUpperCase(),
      });
    });
    return result;
  }

  function buildMoves(decisions) {
    return state.students.map((student) => {
      const choice = decisions.get(rosterGroupKey(student));
      if (!choice) throw new Error("A class or section mapping is missing. Refresh the page and try again.");
      if (choice.status === "ENROLLED" && (!choice.className || !choice.section)) {
        throw new Error("Enter a new class and section for every continuing group.");
      }
      if (choice.status === "ENROLLED" && state.catalogClasses.length) {
        const classRow = catalogClassForName(choice.className);
        if (!classRow || !state.catalogSections.some((row) => row.class_id === classRow.id && row.section === choice.section && row.active)) {
          throw new Error("Choose a class and section configured in Classes & Subjects before applying this rollover.");
        }
      }
      return {
        student_id: student.id,
        expected_class_name: student.class_name,
        expected_section: student.section,
        expected_roll_no: student.roll_no,
        class_name: choice.status === "ENROLLED" ? choice.className : null,
        section: choice.status === "ENROLLED" ? choice.section : null,
        enrollment_status: choice.status,
      };
    });
  }

  function currentPreviewKey() {
    return JSON.stringify({
      targetLabel: byId("academic-rollover-target-label")?.value.trim(),
      startsOn: byId("academic-rollover-target-start")?.value,
      endsOn: byId("academic-rollover-target-end")?.value,
      copyFees: !!byId("academic-rollover-copy-fees")?.checked,
      copyExams: !!byId("academic-rollover-copy-exams")?.checked,
      decisions: [...readGroupDecisions().entries()],
      students: state.students.length,
    });
  }

  function validateTargetForm() {
    const label = String(byId("academic-rollover-target-label")?.value || "").trim();
    const startsOn = byId("academic-rollover-target-start")?.value || "";
    const endsOn = byId("academic-rollover-target-end")?.value || "";
    if (!/^(\d{4})-(\d{2}|\d{4})$/.test(label)) throw new Error("Use a session label like 2027-2028.");
    if (!startsOn || !endsOn || startsOn > endsOn) throw new Error("Enter a valid start and end date for the new session.");
    if (state.source?.ends_on && startsOn <= state.source.ends_on) throw new Error("The new session must start after the current session ends.");
    const normalizedTarget = normalizeLabel(label);
    if (state.sessions.some((session) => normalizeLabel(session.label) === normalizedTarget)) {
      throw new Error("That academic session already exists. Choose another label or review the existing session.");
    }
  }

  function showPreview() {
    try {
      validateTargetForm();
      const decisions = readGroupDecisions();
      buildMoves(decisions);
      const totals = { ENROLLED: 0, PASSOUT: 0, LEFT: 0 };
      const targetGroups = new Map();
      state.groups.forEach((group) => {
        const choice = decisions.get(group.key);
        totals[choice.status] += group.count;
        if (choice.status === "ENROLLED") {
          const key = choice.className + " · " + choice.section;
          targetGroups.set(key, (targetGroups.get(key) || 0) + group.count);
        }
      });
      const copyFees = !!byId("academic-rollover-copy-fees")?.checked;
      const copyExams = !!byId("academic-rollover-copy-exams")?.checked;
      const targetLabel = String(byId("academic-rollover-target-label").value).trim();
      const groupedSummary = [...targetGroups.entries()].sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }))
        .map(([name, count]) => '<li>' + escapeHtml(name) + ': ' + count.toLocaleString("en-IN") + '</li>').join("");
      const preview = byId("academic-rollover-preview");
      preview.innerHTML = '<strong>Review ' + escapeHtml(state.source.label) + ' → ' + escapeHtml(targetLabel) + '</strong>' +
        '<p class="mt-2">' + totals.ENROLLED.toLocaleString("en-IN") + ' continuing/promoted · ' + totals.PASSOUT.toLocaleString("en-IN") + ' pass-outs · ' + totals.LEFT.toLocaleString("en-IN") + ' left/transferred.</p>' +
        (groupedSummary ? '<p class="mt-2 font-bold">New class totals</p><ul class="mt-1 list-inside list-disc">' + groupedSummary + '</ul>' : '') +
        '<p class="mt-2">' + (copyFees ? 'Fee structures will be copied with due dates cleared.' : 'Fee structures will not be copied.') + ' ' + (copyExams ? 'Exam and subject setup will be copied as drafts with dates and marks excluded.' : 'Exam setup will not be copied.') + ' Old attendance, exam results, fee accounts, payment submissions, receipts, and ledger entries stay with ' + escapeHtml(state.source.label) + '.</p>' +
        '<p class="mt-2 font-semibold">The active session and current student class/section/roll values will change when you apply this rollover.</p>';
      preview.classList.remove("hidden");
      state.previewKey = currentPreviewKey();
      byId("academic-rollover-apply-button").disabled = false;
      setStatus("Preview is ready. Review the counts and class mappings before applying.");
    } catch (error) {
      clearPreview();
      setStatus(error?.message || "Could not prepare the rollover preview.", true);
    }
  }

  async function loadAcademicSessionRollover() {
    const db = client();
    if (!db) {
      setStatus("The Supabase connection is not ready. Refresh the page and try again.", true);
      return;
    }
    clearPreview();
    byId("academic-rollover-setup")?.classList.add("hidden");
    byId("academic-rollover-workflow")?.classList.add("hidden");
    setStatus("Loading academic sessions and the active student roster…");
    try {
      const { data: sessions, error: sessionError } = await db.from("academic_sessions")
        .select("id,label,starts_on,ends_on,is_active")
        .eq("school_code", "ashiana")
        .order("starts_on", { ascending: false });
      if (sessionError) throw sessionError;
      state.sessions = sessions || [];
      renderExistingSessions(state.sessions);
      const active = state.sessions.find((session) => session.is_active);
      if (!active) {
        state.source = null;
        state.students = [];
        byId("academic-rollover-setup")?.classList.remove("hidden");
        prepareCreateForm();
        setStatus(state.sessions.length
          ? "No active academic session is set. Activate the session whose roster is currently in use, or create the current session first."
          : "No academic sessions are configured yet. Set up the current session first; the current roster will be captured before rollover.");
        return;
      }

      state.source = active;
      updateHeaderSession(active);
      const sessionsLabel = byId("academic-rollover-source-label");
      const sessionsDates = byId("academic-rollover-source-dates");
      if (sessionsLabel) sessionsLabel.textContent = active.label;
      if (sessionsDates) sessionsDates.textContent = "· " + active.starts_on + " to " + active.ends_on;
      const targetLabel = byId("academic-rollover-target-label");
      const targetStart = byId("academic-rollover-target-start");
      const targetEnd = byId("academic-rollover-target-end");
      if (targetLabel) targetLabel.value = nextLabel(active.label);
      if (targetStart) targetStart.value = plusYear(active.starts_on) || defaultDates(nextLabel(active.label)).start;
      if (targetEnd) targetEnd.value = plusYear(active.ends_on) || defaultDates(nextLabel(active.label)).end;

      state.students = await fetchAllStudents(db);
      state.catalogClasses = [];
      state.catalogSections = [];
      try {
        const [classResult, sectionResult] = await Promise.all([
          db.from("school_classes").select("id,class_name").eq("school_code", "ashiana").eq("active", true),
          db.from("school_class_sections").select("class_id,section,active").eq("school_code", "ashiana").eq("active", true),
        ]);
        if (!classResult.error && !sectionResult.error) {
          state.catalogClasses = classResult.data || [];
          state.catalogSections = sectionResult.data || [];
        }
      } catch (catalogError) {
        console.warn("Class catalogue is unavailable during rollover:", catalogError?.message || catalogError);
      }
      buildGroups(state.students);
      renderGroups();
      const count = byId("academic-rollover-student-count");
      if (count) count.textContent = state.students.length.toLocaleString("en-IN") + " active student records will be reviewed.";
      byId("academic-rollover-setup")?.classList.add("hidden");
      byId("academic-rollover-workflow")?.classList.remove("hidden");
      setStatus("Ready to prepare the next session. Review every class/section mapping before applying.");
    } catch (error) {
      setStatus("Could not load rollover data. " + (error?.message || "Apply the academic session rollover migration, then refresh."), true);
    }
  }

  async function createCurrentSession(event) {
    event.preventDefault();
    const db = client();
    const button = byId("academic-rollover-create-button");
    const label = String(byId("academic-rollover-current-label")?.value || "").trim();
    const startsOn = byId("academic-rollover-current-start")?.value;
    const endsOn = byId("academic-rollover-current-end")?.value;
    if (!/^(\d{4})-(\d{2}|\d{4})$/.test(label) || !startsOn || !endsOn || startsOn > endsOn) {
      setStatus("Enter a valid current session label and date range. Confirm the school’s actual dates.", true);
      return;
    }
    if (button) { button.disabled = true; button.textContent = "Saving current session…"; }
    try {
      const { error } = await db.rpc("admin_create_academic_session", {
        p_label: label, p_starts_on: startsOn, p_ends_on: endsOn, p_make_active: true,
      });
      if (error) throw error;
      setStatus("Current session saved. Loading its roster snapshot…");
      await loadAcademicSessionRollover();
    } catch (error) {
      setStatus(error?.message || "Could not save the current session.", true);
    } finally {
      if (button) { button.disabled = false; button.textContent = "Save and activate current session"; }
    }
  }

  async function activateSession(sessionId) {
    const db = client();
    setStatus("Setting the selected year as current…");
    try {
      const { error } = await db.rpc("admin_set_active_academic_session", { p_session_id: sessionId });
      if (error) throw error;
      await loadAcademicSessionRollover();
    } catch (error) {
      setStatus(error?.message || "Could not activate the selected session.", true);
    }
  }

  async function applyRollover() {
    if (!state.source) return setStatus("No current source session is available.", true);
    if (!state.previewKey || state.previewKey !== currentPreviewKey()) {
      clearPreview();
      return setStatus("The rollover details changed. Prepare a fresh preview before applying.", true);
    }
    const db = client();
    try {
      validateTargetForm();
      const decisions = readGroupDecisions();
      const moves = buildMoves(decisions);
      const targetLabel = String(byId("academic-rollover-target-label").value).trim();
      const startsOn = byId("academic-rollover-target-start").value;
      const endsOn = byId("academic-rollover-target-end").value;
      const copyFees = !!byId("academic-rollover-copy-fees")?.checked;
      const copyExams = !!byId("academic-rollover-copy-exams")?.checked;
      if (!window.confirm("Apply the " + state.source.label + " → " + targetLabel + " rollover? This will change the active session and current roster classes. The database will retain the previous session snapshot and historical records.")) return;

      const button = byId("academic-rollover-apply-button");
      if (button) { button.disabled = true; button.textContent = "Applying rollover…"; }
      setStatus("Applying the rollover in one database transaction…");
      const { data, error } = await db.rpc("admin_rollover_academic_session", {
        p_source_session_id: state.source.id,
        p_target_label: targetLabel,
        p_target_starts_on: startsOn,
        p_target_ends_on: endsOn,
        p_student_moves: moves,
        p_copy_exam_setup: copyExams,
        p_copy_fee_structures: copyFees,
      });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      updateHeaderSession({ label: result?.target_label || targetLabel });
      const successMessage = "Rollover complete: " + (result?.enrolled_count || 0) + " enrolled, " +
        (result?.passout_count || 0) + " pass-outs, " + (result?.left_count || 0) + " left/transferred, and " +
        (result?.copied_exam_config_count || 0) + " exam subject configurations and " +
        (result?.copied_fee_structure_count || 0) + " fee structures copied. Old attendance and fee transactions remain in the previous session.";
      await loadAcademicSessionRollover();
      setStatus(successMessage);
    } catch (error) {
      setStatus(error?.message || "Rollover failed. No session changes were committed.", true);
    } finally {
      const button = byId("academic-rollover-apply-button");
      if (button) { button.disabled = true; button.textContent = "Apply rollover"; }
    }
  }

  function bind() {
    const createForm = byId("academic-rollover-create-form");
    const previewButton = byId("academic-rollover-preview-button");
    const applyButton = byId("academic-rollover-apply-button");
    const mappingRows = byId("academic-rollover-mapping-rows");
    if (createForm && createForm.dataset.bound !== "1") {
      createForm.dataset.bound = "1";
      createForm.addEventListener("submit", createCurrentSession);
    }
    if (previewButton && previewButton.dataset.bound !== "1") {
      previewButton.dataset.bound = "1";
      previewButton.addEventListener("click", showPreview);
    }
    if (applyButton && applyButton.dataset.bound !== "1") {
      applyButton.dataset.bound = "1";
      applyButton.addEventListener("click", applyRollover);
    }
    if (mappingRows && mappingRows.dataset.bound !== "1") {
      mappingRows.dataset.bound = "1";
      mappingRows.addEventListener("change", (event) => {
        const row = event.target.closest("tr");
        if (event.target.matches("[data-move-class]")) refreshMoveSections(row);
        updateMoveFields(row);
        clearPreview();
      });
      mappingRows.addEventListener("input", clearPreview);
    }
    ["academic-rollover-target-label", "academic-rollover-target-start", "academic-rollover-target-end", "academic-rollover-copy-fees", "academic-rollover-copy-exams"].forEach((id) => {
      const element = byId(id);
      if (element && element.dataset.bound !== "1") {
        element.dataset.bound = "1";
        element.addEventListener("input", clearPreview);
        element.addEventListener("change", clearPreview);
      }
    });
    const host = byId("academic-rollover-existing-sessions");
    if (host && host.dataset.bound !== "1") {
      host.dataset.bound = "1";
      host.addEventListener("click", (event) => {
        const button = event.target.closest("[data-activate-academic-session]");
        if (button) activateSession(button.dataset.activateAcademicSession);
      });
    }
  }

  window.loadAcademicSessionRollover = async () => {
    bind();
    await loadAcademicSessionRollover();
  };
})();
