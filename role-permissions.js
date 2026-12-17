(() => {
  "use strict";

  const TABLE = "role_portal_module_permissions";
  const DEFAULTS = {
    STAFF: {
      punch: true, history: true, students: false, communication: true,
      leave: true, profile: true, biometric: true, fees: true, tasks: true
    },
    TEACHER: {
      punch: true, history: true, students: true, communication: true,
      leave: true, profile: true, biometric: true, fees: true, tasks: true
    },
    STUDENT: {
      profile: true, mentor: true, classmates: true, notice: true,
      attendance: true, "report-card": true, fees: true, homework: true,
      timetable: true, leave: true, calendar: true, "id-card": true,
      "event-photos": true, messages: true
    }
  };
  const SCHOOL_STAFF_ROLES = [
    { key: "TEACHER", label: "Teaching Staff", description: "Teacher modules for PGT, TGT, PRT, and Pre-Primary teaching staff." },
    { key: "STAFF", label: "General Staff", description: "Common staff portal modules." },
    { key: "PRINCIPAL", label: "Principal", description: "Principal-authorized modules assigned by the administrator." },
    { key: "IT_ADMINISTRATOR", label: "IT Administrator", description: "IT-authorized modules assigned by the administrator." },
    { key: "OFFICE_ADMIN", label: "Office Admin", description: "Administrative modules assigned by the administrator." },
    { key: "ADMINISTRATION", label: "Administration", description: "Administrative modules assigned by the administrator." },
    { key: "ACCOUNTANT", label: "Accountant", description: "Fees and accounts modules assigned by the administrator." },
    { key: "RECEPTIONIST", label: "Receptionist", description: "Admissions and enquiry role; only existing portal pages can be assigned." },
    { key: "LIBRARIAN", label: "Librarian", description: "Librarian role. A dedicated library module is not currently in the portal." },
    { key: "TRANSPORT_MANAGER", label: "Transport Manager", description: "For staff designations; dedicated Transport Manager accounts use separate access controls." }
  ];
  const SCHOOL_STAFF_ROLE_KEYS = SCHOOL_STAFF_ROLES.map(role => role.key);
  const SPECIALIST_MODULE_DEFAULTS = {
    punch: true, history: true, students: false, communication: true,
    leave: true, profile: true, biometric: false, fees: false, tasks: false
  };
  for (const role of SCHOOL_STAFF_ROLES) {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, role.key)) {
      DEFAULTS[role.key] = { ...SPECIALIST_MODULE_DEFAULTS };
    }
  }
  const ADMIN_PAGE_GROUPS = [
    {
      group: "Students & Academics",
      items: [
        { page: "student-portal", key: "admin_student_portal", label: "Student Portal", icon: "panels-top-left" },
        { page: "report-cards", key: "admin_report_cards", label: "Report Cards", icon: "clipboard-check" },
        { page: "exam-admit-cards", key: "admin_exam_admit_cards", label: "Admit Cards", icon: "ticket-check" },
        { page: "students", key: "admin_students", label: "Students", icon: "graduation-cap" },
        { page: "transfer-certificate", key: "admin_issue_certificate", label: "Issue Certificate", icon: "file-check-2" },
        { page: "transfer-certificate-archive", key: "admin_certificate_archive", label: "Issued Certificate Archive", icon: "archive" }
      ]
    },
    {
      group: "Teachers & Staff",
      items: [
        { page: "faculty", key: "admin_faculty", label: "Faculty", icon: "users" },
        { page: "staff-tasks", key: "admin_staff_tasks", label: "Staff Tasks", icon: "list-checks" },
        { page: "role-permissions", key: "admin_role_permissions", label: "Role Permissions", icon: "shield-check", locked: true, note: "Only administrators can manage role permissions." },
        { page: "live-location", key: "admin_live_location", label: "Live Staff Location", icon: "map-pin" }
      ]
    },
    {
      group: "Attendance & Reports",
      items: [
        { page: "student-attendance", key: "admin_student_attendance", label: "View Students Attendance", icon: "clipboard-check" },
        { page: "attendance-report", key: "admin_attendance_report", label: "Attendance Report", icon: "clipboard-list" },
        { page: "analytics", key: "admin_analytics", label: "Analytics 2.0", icon: "chart-no-axes-combined" },
        { page: "report", key: "admin_report", label: "Report", icon: "file-spreadsheet" },
        { page: "working-days", key: "admin_working_days", label: "Monthly Working Days", icon: "calendar-days" },
        { page: "push-monitor", key: "admin_push_monitor", label: "Push Monitor", icon: "bell-ring" }
      ]
    },
    {
      group: "School Services",
      items: [
        { page: "attendance-rules", key: "admin_attendance_rules", label: "Attendance Rules", icon: "sliders-horizontal" },
        { page: "leaves", key: "admin_leaves", label: "Leaves", icon: "calendar-check" },
        { page: "corrections", key: "admin_corrections", label: "Corrections", icon: "file-pen" },
        { page: "fees-management", key: "admin_fees_management", label: "Fees Management", icon: "wallet" },
        { page: "payroll", key: "admin_payroll", label: "Payroll", icon: "wallet-cards" },
        { page: "transport", key: "admin_transport", label: "Transport Tracking", icon: "bus-front" },
        { page: "school-settings", key: "admin_school_settings", label: "School Settings", icon: "school" },
        { page: "my-vcard", key: "admin_my_vcard", label: "My VCard", icon: "contact-round" }
      ]
    },
    {
      group: "Communications & Parents",
      items: [
        { page: "communication", key: "admin_communication", label: "Communication", icon: "messages-square" },
        { page: "parent-messages", key: "admin_parent_messages", label: "Parent Messages", icon: "message-square-text" },
        { page: "admission-leads", key: "admin_admission_leads", label: "Admission Leads", icon: "user-round-search" },
        { page: "event-gallery", key: "admin_event_gallery", label: "Event Photo Gallery", icon: "images" },
        { page: "qr-print", key: "admin_qr_print", label: "QR se Print", icon: "printer" }
      ]
    }
  ];
  for (const role of SCHOOL_STAFF_ROLE_KEYS) {
    for (const group of ADMIN_PAGE_GROUPS) {
      for (const item of group.items) DEFAULTS[role][item.key] = false;
    }
  }
  const MODULES = {
    STAFF: [
      ["punch", "Punch & attendance"], ["history", "Attendance history"],
      ["students", "Student attendance", "Teacher designation required"],
      ["tasks", "Assigned tasks", "View assignments and submit progress updates"],
      ["communication", "Staff communication"], ["leave", "Leave requests"],
      ["profile", "Staff profile"], ["biometric", "Biometric settings"],
      ["fees", "Fee confirmations", "Existing Principal authorization is still required"]
    ],
    TEACHER: [
      ["punch", "Punch & attendance"], ["history", "Attendance history"],
      ["students", "Student attendance"], ["communication", "Staff communication"],
      ["leave", "Leave requests"], ["profile", "Staff profile"],
      ["biometric", "Biometric settings"],
      ["tasks", "Assigned tasks", "View assignments and submit progress updates"],
      ["fees", "Fee confirmations", "Existing Principal authorization is still required"]
    ],
    STUDENT: [
      ["profile", "Profile"], ["mentor", "Your mentor"],
      ["classmates", "Classmates"], ["notice", "Notices"],
      ["messages", "Family messages", "Parents and guardians can contact an assigned teacher, Principal, or School Administration."],
      ["attendance", "Attendance"], ["report-card", "Report card"],
      ["fees", "Fees management"], ["homework", "Homework"],
      ["timetable", "Timetable"], ["leave", "Leave requests"],
      ["calendar", "School calendar"], ["id-card", "ID card"],
      ["event-photos", "Event photos (view only)", "Students can browse published school event galleries."]
    ]
  };
  for (const role of SCHOOL_STAFF_ROLE_KEYS) {
    if (!MODULES[role]) MODULES[role] = MODULES.STAFF;
  }
  const ROLE_LABELS = {
    ...Object.fromEntries(SCHOOL_STAFF_ROLES.map(role => [role.key, role.label])),
    STUDENT: "Student"
  };
  const PAYROLL_ACTIONS = [
    ["payroll_view", "View payroll and payslips", "Read employee payroll totals and line items."],
    ["payroll_manage_settings", "Manage payroll rules", "Edit components, leave treatment, and reviewed statutory rules."],
    ["payroll_manage_salary", "Manage salary and adjustments", "Manage structures, employee payroll profiles, and one-time earnings or deductions."],
    ["payroll_manage_overtime", "Manage overtime entries", "Record overtime requests for approval."],
    ["payroll_calculate", "Create and calculate runs", "Build or recalculate draft payroll runs."],
    ["payroll_resolve_exceptions", "Resolve payroll exceptions", "Record a reason for reviewing a flagged item."],
    ["payroll_approve", "Approve runs and pay items", "Approve calculated runs, overtime entries, and one-time adjustments."],
    ["payroll_lock", "Lock payroll runs", "Finalize an approved run; the approver cannot lock their own run."],
    ["payroll_export", "Export payslips and reports", "Download payslips and statutory worksheets from locked runs."]
  ];

  function isSchoolStaffRole(role) {
    return SCHOOL_STAFF_ROLE_KEYS.includes(String(role || "").toUpperCase());
  }

  function roleDescription(role) {
    return SCHOOL_STAFF_ROLES.find(item => item.key === role)?.description ||
      (role === "STUDENT" ? "Student portal modules." : "");
  }

  let activeRole = "";
  let activeIdentity = "";
  let activePermissions = {};
  let activeReady = false;
  let activeLoad = null;
  let adminClient = null;
  let adminUser = null;
  let adminPermissions = {};
  let adminPayrollActions = {};
  let adminPayrollSchemaReady = false;
  let selectedAdminRole = "TEACHER";

  function cloneDefaults(role) {
    return { ...(DEFAULTS[role] || {}) };
  }

  function eventPermissionsChanged() {
    window.dispatchEvent(new CustomEvent("ashiana-role-permissions-updated", {
      detail: { role: activeRole, ready: activeReady }
    }));
  }

  function canOpen(moduleKey) {
    if (!activeRole || activeRole === "ADMIN") return true;
    if (!activeReady) return false;
    if (activeRole !== "TEACHER" && moduleKey === "students") return false;
    return Object.prototype.hasOwnProperty.call(activePermissions, moduleKey)
      ? activePermissions[moduleKey] === true
      : cloneDefaults(activeRole)[moduleKey] === true;
  }

  function canOpenAdminPage(page) {
    if (activeRole === "ADMIN") return true;
    if (!activeRole) return false;
    if (!activeReady || !isSchoolStaffRole(activeRole)) return false;
    const item = ADMIN_PAGE_GROUPS.flatMap(group => group.items).find(entry => entry.page === page);
    return Boolean(item && !item.locked && canOpen(item.key));
  }

  function hasAnyAdminPage() {
    return isSchoolStaffRole(activeRole) && activeReady &&
      ADMIN_PAGE_GROUPS.some(group => group.items.some(item => !item.locked && canOpen(item.key)));
  }

  function isReady() {
    return !activeRole || activeRole === "ADMIN" || activeReady;
  }

  function mergeRows(role, rows) {
    const merged = cloneDefaults(role);
    for (const row of Array.isArray(rows) ? rows : []) {
      if (row && typeof row.module_key === "string" &&
          Object.prototype.hasOwnProperty.call(merged, row.module_key)) {
        merged[row.module_key] = row.enabled === true;
      }
    }
    if (role !== "TEACHER") merged.students = false;
    return merged;
  }

  async function readStudentToken() {
    try {
      const nativeToken = await window.AshianaNative?.getStudentSessionToken?.();
      if (nativeToken) return String(nativeToken);
    } catch (_) {}
    try {
      return String(sessionStorage.getItem("aps_student_session_token_v1") ||
        localStorage.getItem("aps_student_session_token_v1") || "");
    } catch (_) {
      return "";
    }
  }

  async function loadForUser({ client, user, role, studentToken } = {}) {
    const normalizedRole = String(role || user?.type || "").toUpperCase();
    if (normalizedRole === "ADMIN") {
      activeRole = "ADMIN";
      activeIdentity = "ADMIN";
      activePermissions = {};
      activeReady = true;
      eventPermissionsChanged();
      return;
    }
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, normalizedRole)) return;

    const identity = normalizedRole === "STUDENT"
      ? String(user?.studentRecord?.id || user?.studentRecord?.enroll_no || "student")
      : String(user?.staffRecord?.id || user?.staffRecord?.email || user?.email || "staff");
    const loadKey = `${normalizedRole}:${identity}`;
    if (activeIdentity === loadKey && activeReady) return;
    if (activeIdentity === loadKey && activeLoad) return activeLoad;

    activeRole = normalizedRole;
    activeIdentity = loadKey;
    activePermissions = {};
    activeReady = false;
    eventPermissionsChanged();

    activeLoad = (async () => {
      let permissions = cloneDefaults(normalizedRole);
      try {
        if (!client) throw new Error("The portal data connection is unavailable.");
        if (normalizedRole === "STUDENT") {
          const token = String(studentToken || await readStudentToken());
          if (!/^[a-f0-9]{64}$/i.test(token)) throw new Error("Student session is unavailable.");
          const { data, error } = await client.rpc("student_role_portal_permissions", { p_token: token });
          if (error) throw error;
          if (!data?.success || !data?.permissions) throw new Error("Student permissions could not be loaded.");
          permissions = { ...permissions, ...data.permissions };
        } else {
          const { data, error } = await client.from(TABLE)
            .select("module_key,enabled")
            .eq("role", normalizedRole);
          if (error) throw error;
          permissions = mergeRows(normalizedRole, data);
        }
      } catch (error) {
        console.warn("Role module permissions could not be loaded; using existing role defaults.", error?.message || error);
        if (normalizedRole === "STAFF") permissions.students = false;
      }

      if (activeIdentity !== loadKey) return;
      activePermissions = permissions;
      activeReady = true;
      activeLoad = null;
      eventPermissionsChanged();
    })();
    return activeLoad;
  }

  function setStatus(message, isError = false) {
    const status = document.getElementById("role-permission-status");
    if (!status) return;
    status.textContent = message;
    status.classList.toggle("text-rose-600", isError);
    status.classList.toggle("text-emerald-700", !isError);
  }

  function selectedRoleRows() {
    const role = selectedAdminRole;
    const inputs = [...document.querySelectorAll("[data-role-permission-key]")].filter(input => adminPayrollSchemaReady || input.dataset.rolePermissionKey !== "admin_payroll");
    return inputs.map(input => ({
      role,
      module_key: input.dataset.rolePermissionKey,
      enabled: (input.dataset.rolePermissionKey === "students" && role !== "TEACHER") ||
        (input.dataset.rolePermissionKey === "tasks" && !["STAFF", "TEACHER"].includes(role))
        ? false : input.checked,
      updated_by: String(adminUser?.username || adminUser?.email || "ADMIN"),
      updated_at: new Date().toISOString()
    }));
  }

  function selectedPayrollActionRows() {
    if (!isSchoolStaffRole(selectedAdminRole)) return [];
    return [...document.querySelectorAll("[data-payroll-action-key]")].map(input => ({
      role: selectedAdminRole,
      action_key: input.dataset.payrollActionKey,
      enabled: input.checked,
      updated_by: String(adminUser?.username || adminUser?.email || "ADMIN"),
      updated_at: new Date().toISOString()
    }));
  }

  function renderRolePermissions() {
    const select = document.getElementById("role-permission-role");
    const list = document.getElementById("role-permission-list");
    if (!select || !list) return;
    selectedAdminRole = select.value in MODULES ? select.value : "TEACHER";
    const role = selectedAdminRole;
    const current = { ...cloneDefaults(role), ...(adminPermissions[role] || {}) };
    if (role !== "TEACHER") current.students = false;
    const summary = document.getElementById("role-permission-role-description");
    if (summary) summary.textContent = roleDescription(role);
    const portalModules = MODULES[role].map(([key, label, note]) => {
      const locked = (key === "students" && role !== "TEACHER") ||
        (key === "tasks" && !["STAFF", "TEACHER"].includes(role));
      const checked = current[key] === true;
      const lockText = locked && key === "students" ? "Teaching Staff role required" :
        locked && key === "tasks" ? "Available to Teaching Staff and General Staff" :
        (role === "STUDENT" && key === "event-photos" ? note : "");
      const lockNote = lockText ? `<span class="block text-[11px] text-slate-500">${lockText}</span>` : "";
      return `<label class="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 ${locked ? "opacity-70" : "cursor-pointer"}">
        <span class="min-w-0"><strong class="block text-sm text-slate-800">${label}</strong>${lockNote}</span>
        <input type="checkbox" class="h-5 w-5 shrink-0 accent-emerald-700" data-role-permission-key="${key}" ${checked ? "checked" : ""} ${locked ? "disabled" : ""} aria-label="Allow ${label} for ${ROLE_LABELS[role]}">
      </label>`;
    }).join("");
    const adminPages = isSchoolStaffRole(role)
      ? `<div class="col-span-full mt-3 border-t border-slate-200 pt-4"><h4 class="text-sm font-extrabold text-slate-800">Admin Portal page access</h4><p class="mt-1 text-xs text-slate-500">Grant access to individual Admin Portal pages for ${ROLE_LABELS[role]}. Data and actions remain subject to the existing database permissions.</p></div>` +
        ADMIN_PAGE_GROUPS.map(group => `<div class="col-span-full mt-2"><h5 class="text-xs font-extrabold uppercase tracking-wide text-emerald-800">${group.group}</h5></div>` +
        group.items.filter(item => adminPayrollSchemaReady || item.key !== "admin_payroll").map(item => {
            const locked = item.locked === true;
            const checked = !locked && current[item.key] === true;
            const lockNote = item.note ? `<span class="block text-[11px] text-slate-500">${item.note}</span>` : "";
            return `<label class="flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-4 py-3 ${locked ? "opacity-70" : "cursor-pointer"}">
              <span class="min-w-0"><strong class="block text-sm text-slate-800">${item.label}</strong>${lockNote}</span>
              <input type="checkbox" class="h-5 w-5 shrink-0 accent-emerald-700" data-role-permission-key="${item.key}" ${checked ? "checked" : ""} ${locked ? "disabled" : ""} aria-label="Allow ${item.label} for ${ROLE_LABELS[role]}">
            </label>`;
          }).join("")
        ).join("")
      : `<div class="col-span-full mt-3 border-t border-slate-200 pt-4"><p class="text-xs text-slate-500">Admin Portal page access is available for school staff roles.</p></div>`;
    const heading = role === "STUDENT" ? "Student portal access" : `${ROLE_LABELS[role]} access`;
    const payrollActions = isSchoolStaffRole(role) && adminPayrollSchemaReady
      ? `<div class="col-span-full mt-3 border-t border-slate-200 pt-4"><h4 class="text-sm font-extrabold text-slate-800">Payroll actions</h4><p class="mt-1 mb-3 text-xs text-slate-500">An employee must have both the Payroll page enabled and the action permission below. Every action defaults to off.</p></div>` +
        PAYROLL_ACTIONS.map(([key,label,note]) => `<label class="flex items-center justify-between gap-4 rounded-xl border border-amber-100 bg-amber-50/40 px-4 py-3 cursor-pointer"><span class="min-w-0"><strong class="block text-sm text-slate-800">${label}</strong><span class="block text-[11px] text-slate-500">${note}</span></span><input type="checkbox" class="h-5 w-5 shrink-0 accent-emerald-700" data-payroll-action-key="${key}" ${adminPayrollActions[role]?.[key] === true ? "checked" : ""} aria-label="Allow ${label} for ${ROLE_LABELS[role]}"></label>`).join("")
      : "";
    list.innerHTML = `<div class="col-span-full"><h4 class="text-sm font-extrabold text-slate-800">${heading}</h4><p class="mt-1 text-xs text-slate-500">${roleDescription(role)}</p></div>${portalModules}${adminPages}${payrollActions}`;
    list.querySelectorAll("[data-role-permission-key]").forEach(input => {
      input.addEventListener("change", () => setStatus("Unsaved changes"));
    });
    list.querySelectorAll("[data-payroll-action-key]").forEach(input => {
      input.addEventListener("change", () => setStatus("Unsaved changes"));
    });
    setStatus("Changes apply the next time a user signs in.");
  }

  async function loadAdminPanel(client, user) {
    const list = document.getElementById("role-permission-list");
    if (!list) return;
    adminClient = client || null;
    adminUser = user || null;
    if (String(user?.type || "").toUpperCase() !== "ADMIN") {
      setStatus("Administrator access is required.", true);
      return;
    }
    list.innerHTML = '<p class="text-sm text-slate-500">Loading role permissions…</p>';
    try {
      if (!adminClient) throw new Error("The portal data connection is unavailable.");
      const { data, error } = await adminClient.from(TABLE).select("role,module_key,enabled");
      if (error) throw error;
      const { data: payrollRows, error: payrollError } = await adminClient.from("payroll_role_action_permissions").select("role,action_key,enabled");
      adminPayrollSchemaReady = !payrollError;
      if (payrollError && !/42P01|PGRST205|schema cache/i.test(`${payrollError.code || ""} ${payrollError.message || ""}`)) throw payrollError;
      adminPermissions = {};
      adminPayrollActions = {};
      for (const role of Object.keys(MODULES)) adminPermissions[role] = cloneDefaults(role);
      for (const role of SCHOOL_STAFF_ROLE_KEYS) adminPayrollActions[role] = Object.fromEntries(PAYROLL_ACTIONS.map(([key]) => [key, false]));
      for (const row of Array.isArray(data) ? data : []) {
        if (adminPermissions[row.role] && Object.prototype.hasOwnProperty.call(adminPermissions[row.role], row.module_key)) {
          adminPermissions[row.role][row.module_key] = row.enabled === true;
        }
      }
      for (const row of Array.isArray(payrollRows) ? payrollRows : []) {
        if (adminPayrollActions[row.role] && Object.prototype.hasOwnProperty.call(adminPayrollActions[row.role], row.action_key)) {
          adminPayrollActions[row.role][row.action_key] = row.enabled === true;
        }
      }
      renderRolePermissions();
      if (!adminPayrollSchemaReady) setStatus("Payroll permissions appear after the payroll database migration is applied.");
    } catch (error) {
      list.innerHTML = '<p class="text-sm text-rose-600">Could not load saved permissions. Please retry.</p>';
      setStatus(String(error?.message || error), true);
    }
  }

  async function saveSelectedRole() {
    if (String(adminUser?.type || "").toUpperCase() !== "ADMIN" || !adminClient) {
      setStatus("Administrator access is required.", true);
      return;
    }
    const rows = selectedRoleRows();
    const payrollRows = selectedPayrollActionRows();
    if (!rows.some(row => row.enabled)) {
      setStatus("Keep at least one module enabled for this role.", true);
      return;
    }
    const button = document.getElementById("role-permission-save");
    if (button) button.disabled = true;
    setStatus("Saving…");
    try {
      const { error } = await adminClient.from(TABLE).upsert(rows, { onConflict: "role,module_key" });
      if (error) throw error;
      if (payrollRows.length && adminPayrollSchemaReady) {
        const { error: payrollError } = await adminClient.from("payroll_role_action_permissions").upsert(payrollRows, { onConflict: "role,action_key" });
        if (payrollError) throw payrollError;
      }
      adminPermissions[selectedAdminRole] = Object.fromEntries(rows.map(row => [row.module_key, row.enabled]));
      if (payrollRows.length) adminPayrollActions[selectedAdminRole] = Object.fromEntries(payrollRows.map(row => [row.action_key, row.enabled]));
      if (activeRole === selectedAdminRole) {
        activePermissions = { ...cloneDefaults(activeRole), ...adminPermissions[selectedAdminRole] };
        activeReady = true;
        eventPermissionsChanged();
      }
      setStatus(`${ROLE_LABELS[selectedAdminRole]} permissions saved.`);
    } catch (error) {
      setStatus(`Save failed: ${error?.message || error}`, true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function restoreSelectedRoleDefaults() {
    if (!Object.prototype.hasOwnProperty.call(DEFAULTS, selectedAdminRole)) return;
    adminPermissions[selectedAdminRole] = cloneDefaults(selectedAdminRole);
    if (adminPayrollActions[selectedAdminRole]) adminPayrollActions[selectedAdminRole] = Object.fromEntries(PAYROLL_ACTIONS.map(([key]) => [key, false]));
    renderRolePermissions();
    setStatus("Defaults restored in this form. Save to apply them.");
  }

  document.addEventListener("change", event => {
    if (event.target?.id === "role-permission-role") renderRolePermissions();
  });

  window.AshianaRolePermissions = {
    loadForUser,
    canOpen,
    isSchoolStaffRole,
    getRoleLabel: role => ROLE_LABELS[String(role || "").toUpperCase()] || String(role || ""),
    canOpenAdminPage,
    hasAnyAdminPage,
    getAdminPageGroups: () => ADMIN_PAGE_GROUPS,
    isReady,
    loadAdminPanel,
    saveSelectedRole,
    restoreSelectedRoleDefaults
  };
})();
