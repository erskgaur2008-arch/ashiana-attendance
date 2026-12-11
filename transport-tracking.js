(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const authUser = () => typeof currentAuthUser === "undefined" ? null : currentAuthUser;
  const isDriverApp = () => String(document.documentElement?.dataset?.ashianaNativeRole || "").toLowerCase() === "driver";
  const isTransportAdmin = () => ["ADMIN", "TRANSPORT_MANAGER"].includes(String(authUser()?.type || "").toUpperCase());
  const isAdministrator = () => String(authUser()?.type || "").toUpperCase() === "ADMIN";
  const client = () => window.__ashianaMainSupabaseClient || window.supabaseClient || window.supabase;
  let adminData = { vehicles: [], routes: [], drivers: [], students: [], student_assignments: [], active_trips: [], transport_managers: [] };
  let adminTimer = null;
  let adminLoading = false;
  let adminLiveLoading = false;
  let studentSearchTimer = null;
  let studentSearchRequest = 0;
  let familyTimer = null;
  let familyLoading = false;
  let driverUserId = "";
  let driverContext = null;
  let driverWatcherId = null;
  let lastDriverLocationSentAt = 0;
  let lastDriverLocationAttemptAt = 0;
  let driverLocationHandlerBound = false;
  let routePlaybackState = { trips: [], byTrip: new Map(), points: [], map: null, layers: [], marker: null, timer: null, index: 0, speed: 1, playing: false, leafletPromise: null };

  async function invoke(action, extra = {}) {
    const supabase = client();
    if (!supabase?.functions?.invoke) throw new Error("The school service is not available in this session.");
    const body = { action, ...extra };
    if (authUser()?.type === "DRIVER" || action === "driver-session" || action === "driver-logout" || action === "driver-trip-history") {
      try { body.driver_session_token = String(localStorage.getItem("aps_transport_driver_session_token_v1") || sessionStorage.getItem("aps_transport_driver_session_token_v1") || ""); } catch (_) {}
    }
    if (authUser()?.type === "TRANSPORT_MANAGER" || action === "transport-manager-session" || action === "transport-manager-logout") {
      try { body.transport_manager_session_token = String(localStorage.getItem("aps_transport_manager_session_token_v1") || sessionStorage.getItem("aps_transport_manager_session_token_v1") || ""); } catch (_) {}
    }
    const { data, error } = await supabase.functions.invoke("transport-tracking", { body });
    if (error || !data?.success) {
      let message = data?.error || error?.message || "Transport request failed.";
      try {
        if (error?.context) {
          const payload = await error.context.clone().json();
          message = payload?.error || payload?.message || message;
        }
      } catch (_) {}
      if (authUser()?.type === "TRANSPORT_MANAGER" && message.includes("TRANSPORT_MANAGER_SESSION_EXPIRED")) {
        setTimeout(() => window.handleLogout?.("Your transport session expired. Please sign in again."), 0);
      }
      throw new Error(message);
    }
    return data;
  }

  function status(message, isError = false) {
    const el = $("transport-admin-status");
    if (!el) return;
    el.textContent = message;
    el.className = "text-xs " + (isError ? "text-rose-700" : "text-slate-600");
  }

  function activeRecords(rows) { return (rows || []).filter((row) => row.active !== false); }
  function byId(rows, id) { return (rows || []).find((row) => String(row.id) === String(id)); }
  function idOption(id, label) { return '<option value="' + esc(id) + '">' + esc(label) + "</option>"; }
  function selectOptions(el, rows, labelFn, placeholder) {
    if (!el) return;
    const prior = el.value;
    el.innerHTML = '<option value="">' + esc(placeholder) + "</option>" + (rows || []).map((row) => idOption(row.id, labelFn(row))).join("");
    if ((rows || []).some((row) => String(row.id) === prior)) el.value = prior;
  }
  function timeLabel(value) { return value ? esc(String(value).slice(0, 5)) : "—"; }
  function formatWhen(value) {
    if (!value) return "No GPS update yet";
    const date = new Date(value);
    if (!Number.isFinite(date.getTime())) return "No GPS update yet";
    return date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  }
  function isFresh(value) {
    const date = Date.parse(String(value || ""));
    return Number.isFinite(date) && Date.now() - date <= 90000;
  }
  function mapUrl(location) {
    if (!location || !Number.isFinite(Number(location.latitude)) || !Number.isFinite(Number(location.longitude))) return "";
    return "https://maps.google.com/maps?q=" + encodeURIComponent(Number(location.latitude) + "," + Number(location.longitude)) + "&z=15&output=embed";
  }
  function pointUrl(latitude, longitude) {
    const lat = Number(latitude), lon = Number(longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) return "";
    return "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(lat + "," + lon);
  }
  function studentStopPointHtml(label, address, latitude, longitude) {
    const textAddress = String(address || "").trim();
    const coordinateUrl = pointUrl(latitude, longitude);
    const url = coordinateUrl || (textAddress ? "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(textAddress) : "");
    const coords = coordinateUrl ? Number(latitude).toFixed(5) + ", " + Number(longitude).toFixed(5) : "";
    const value = textAddress || coords || "Address not set";
    return '<span class="block text-[9px] text-slate-600">' + esc(label) + ': ' + esc(value) + (url ? ' · <a class="font-bold text-emerald-800 underline" target="_blank" rel="noopener" href="' + esc(url) + '">Map</a>' : "") + '</span>';
  }

  window.setTransportAdminTab = function (tab) {
    document.querySelectorAll("[data-transport-panel]").forEach((panel) => panel.classList.toggle("hidden", panel.dataset.transportPanel !== tab));
    document.querySelectorAll("[data-transport-tab]").forEach((button) => {
      const active = button.dataset.transportTab === tab;
      button.className = "transport-admin-tab rounded-xl px-2 py-2.5 text-[10px] font-extrabold " + (active ? "bg-emerald-800 text-white" : "bg-slate-100 text-slate-600");
      button.setAttribute("aria-current", active ? "page" : "false");
    });
  };

  window.openTransportAdmin = async function () {
    const delegatedAdminAccess = ["STAFF", "TEACHER"].includes(currentAuthUser?.type) && window.AshianaRolePermissions?.canOpenAdminPage?.("transport") === true;
    if (!isTransportAdmin() && !delegatedAdminAccess) return window.showToast?.("Transport access is required.", "error");
    const modal = $("transport-admin-modal");
    if (!modal) return;
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    ensureRoutePlaybackUi();
    if ((isAdministrator() || delegatedAdminAccess) && !window.showAdminUtilityPage?.("transport", modal)) return;
    const roleLabel = modal.querySelector("header p");
    if (roleLabel) roleLabel.textContent = isAdministrator() ? "Administrator" : delegatedAdminAccess ? "Authorized staff access" : "Transport Manager";
    const accountManagement = $("transport-manager-account-management");
    if (accountManagement) accountManagement.classList.toggle("hidden", !isAdministrator());
    window.setTransportAdminTab("overview");
    await window.loadTransportAdmin();
    if (adminTimer) clearInterval(adminTimer);
    adminTimer = setInterval(() => window.refreshTransportLive(), 15000);
  };

  window.openTransportRoutePlayback = async function () {
    await window.openTransportAdmin();
    const modal = $("transport-admin-modal");
    if (!modal || modal.classList.contains("hidden")) return;
    window.setTransportAdminTab("playback");
    loadRoutePlayback();
  };

  window.closeTransportAdmin = function () {
    const modal = $("transport-admin-modal");
    if (modal) { modal.classList.add("hidden"); modal.classList.remove("flex"); }
    window.hideAdminUtilityPage?.("transport", modal);
    if (adminTimer) clearInterval(adminTimer);
    adminTimer = null;
    stopRoutePlayback();
    if (studentSearchTimer) clearTimeout(studentSearchTimer);
    studentSearchTimer = null;
    studentSearchRequest++;
  };

  window.loadTransportAdmin = async function () {
    if (!isTransportAdmin() || adminLoading) return;
    adminLoading = true;
    status("Loading transport records…");
    try {
      adminData = await invoke("admin-overview");
      adminData.transport_managers = [];
      let managerAccountSetupPending = false;
      if (isAdministrator()) {
        try {
          const managerAccounts = await invoke("transport-manager-list");
          adminData.transport_managers = managerAccounts.managers || [];
        } catch (_) {
          // Keep the existing transport screens usable while this local feature's
          // database migration and Edge Function are awaiting application.
          managerAccountSetupPending = true;
        }
      }
      adminData.vehicles ||= [];
      adminData.routes ||= [];
      adminData.drivers ||= [];
      adminData.students = [];
      adminData.student_assignments ||= [];
      adminData.active_trips ||= [];
      renderAdminTransport();
      if (isAdministrator()) renderTransportManagers(managerAccountSetupPending);
      status("Transport records loaded · refreshed " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch (error) {
      status("Transport backend is not ready: " + (error?.message || "service unavailable"), true);
      const trips = $("transport-active-trips");
      if (trips) trips.innerHTML = '<p class="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">The local screens are ready. The transport migration and Edge Function must be applied to a development Supabase project before records can load.</p>';
    } finally {
      adminLoading = false;
    }
  };

  window.refreshTransportLive = async function () {
    const modal = $("transport-admin-modal");
    if (!isTransportAdmin() || adminLiveLoading || !modal || modal.classList.contains("hidden")) return;
    adminLiveLoading = true;
    try {
      const result = await invoke("admin-live");
      const locationsByTrip = new Map((result.locations || []).map((location) => [String(location.trip_id), location]));
      adminData.active_trips = (result.active_trips || []).map((trip) => {
        const driver = byId(adminData.drivers, trip.driver_id);
        const vehicle = byId(adminData.vehicles, trip.vehicle_id);
        const route = byId(adminData.routes, trip.route_id);
        return {
          ...trip,
          driver: driver ? { name: driver.driver_name, driver_code: driver.driver_code } : null,
          vehicle: vehicle || null,
          route: route || null,
          location: locationsByTrip.get(String(trip.id)) || null,
        };
      });
      renderAdminLiveTrips();
      status("Transport records loaded · live refreshed " + new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }));
    } catch (error) {
      status("Live transport status could not refresh: " + (error?.message || "service unavailable"), true);
    } finally {
      adminLiveLoading = false;
    }
  };

  function renderAdminTransport() {
    ensureRoutePlaybackUi();
    const activeVehicles = activeRecords(adminData.vehicles);
    const activeDrivers = activeRecords(adminData.drivers);
    const activeRoutes = activeRecords(adminData.routes);
    const activeStudents = activeRecords(adminData.student_assignments);
    const stats = [["transport-stat-vehicles", activeVehicles.length], ["transport-stat-drivers", activeDrivers.length], ["transport-stat-students", activeStudents.length]];
    stats.forEach(([id, value]) => { if ($(id)) $(id).textContent = String(value); });
    if ($("transport-active-trip-count")) $("transport-active-trip-count").textContent = adminData.active_trips.length + " active";

    const routeLabel = (row) => row.route?.route_name || row.route_name || "Route";
    const vehicleLabel = (row) => row.vehicle?.registration_number || row.registration_number || "Vehicle";
    const driverLabel = (row) => (row.driver_name || "Driver") + " · " + (row.driver_code || "No ID");
    selectOptions($("transport-assignment-driver"), activeDrivers, driverLabel, "Select driver");
    selectOptions($("transport-assignment-vehicle"), activeVehicles, vehicleLabel, "Select vehicle");
    selectOptions($("transport-assignment-route"), activeRoutes, routeLabel, "Select route");
    selectOptions($("transport-stop-route"), activeRoutes, routeLabel, "Create a route first");
    selectOptions($("transport-student-route"), activeRoutes, routeLabel, "Select route");
    refreshTransportStudentStops();
    filterTransportStudents();

    const vehicleList = $("transport-vehicle-list");
    if (vehicleList) vehicleList.innerHTML = adminData.vehicles.length ? adminData.vehicles.map((vehicle) => {
      const assigned = adminData.drivers.some((driver) => driver.active !== false && driver.assignment?.active !== false && String(driver.assignment?.vehicle_id) === String(vehicle.id));
      return '<article class="flex items-center justify-between gap-3 rounded-xl border p-3 ' + (vehicle.active ? "bg-white" : "bg-slate-50 opacity-70") + '"><div class="min-w-0"><b class="block truncate text-xs text-slate-900">' + esc(vehicle.registration_number) + '</b><span class="text-[10px] text-slate-500">' + esc(vehicle.vehicle_type) + " · " + esc(vehicle.capacity) + ' seats · ' + (vehicle.active ? "Active" : "Inactive") + (assigned ? " · assigned" : "") + '</span></div><div class="flex shrink-0 gap-1"><button type="button" onclick="editTransportVehicle(\'' + esc(vehicle.id) + '\')" class="rounded-lg border px-2 py-1.5 text-[9px] font-bold">Edit</button>' + (vehicle.active ? '<button type="button" onclick="toggleTransportVehicle(\'' + esc(vehicle.id) + '\',false)" class="rounded-lg bg-slate-100 px-2 py-1.5 text-[9px] font-bold text-slate-700">Disable</button>' : '<button type="button" onclick="toggleTransportVehicle(\'' + esc(vehicle.id) + '\',true)" class="rounded-lg bg-emerald-50 px-2 py-1.5 text-[9px] font-bold text-emerald-800">Enable</button>') + '</div></article>';
    }).join("") : '<p class="text-xs text-slate-500">No vehicles added yet.</p>';

    const driverList = $("transport-driver-list");
    if (driverList) driverList.innerHTML = adminData.drivers.length ? adminData.drivers.map((driver) => {
      const assignment = driver.assignment;
      const accountState = !driver.active ? "Disabled" : driver.has_pin ? "PIN set" : "Set driver PIN to allow login";
      const assignmentLabel = assignment?.active ? esc(vehicleLabel({ vehicle: byId(adminData.vehicles, assignment.vehicle_id) })) + " · " + esc(routeLabel({ route: byId(adminData.routes, assignment.route_id) })) : "Waiting for vehicle and route assignment";
      return '<article class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ' + (driver.active ? "bg-white" : "bg-slate-50 opacity-70") + '"><div class="min-w-0 flex-1"><b class="block truncate text-xs text-slate-900">' + esc(driver.driver_name || "Driver") + ' · ' + esc(driver.driver_code || "") + '</b><span class="text-[10px] text-slate-500">' + esc(driver.phone || "No phone") + ' · ' + accountState + '</span><span class="block text-[10px] text-slate-500">' + assignmentLabel + '</span></div><div class="flex shrink-0 flex-wrap gap-1"><button type="button" onclick="editTransportDriver(\'' + esc(driver.id) + '\')" class="rounded-lg border px-2 py-1.5 text-[9px] font-bold">Edit / PIN</button>' + (driver.active ? '<button type="button" onclick="editTransportDriverAssignment(\'' + esc(driver.id) + '\')" class="rounded-lg border px-2 py-1.5 text-[9px] font-bold">Assign</button>' + (assignment?.active ? '<button type="button" onclick="unassignTransportDriver(\'' + esc(driver.id) + '\')" class="rounded-lg bg-amber-50 px-2 py-1.5 text-[9px] font-bold text-amber-800">Unassign</button>' : '') + '<button type="button" onclick="setTransportDriverStatus(\'' + esc(driver.id) + '\',false)" class="rounded-lg bg-slate-100 px-2 py-1.5 text-[9px] font-bold text-slate-700">Disable</button>' : '<button type="button" onclick="setTransportDriverStatus(\'' + esc(driver.id) + '\',true)" class="rounded-lg bg-emerald-50 px-2 py-1.5 text-[9px] font-bold text-emerald-800">Enable</button>') + '</div></article>';
    }).join("") : '<p class="text-xs text-slate-500">No transport drivers are enabled.</p>';

    const routeList = $("transport-route-list");
    if (routeList) routeList.innerHTML = adminData.routes.length ? adminData.routes.map((route) => {
      const stops = route.stops || [];
      return '<article class="rounded-2xl border bg-white p-4 shadow-sm"><div class="flex flex-wrap items-center justify-between gap-2"><div><h3 class="font-extrabold text-slate-900">' + esc(route.route_name) + '</h3><p class="mt-1 text-[10px] text-slate-500">' + esc(route.notes || "No notes") + ' · ' + (route.active ? "Active" : "Inactive") + '</p></div><div class="flex gap-1"><button type="button" onclick="editTransportRoute(\'' + esc(route.id) + '\')" class="rounded-lg border px-2 py-1.5 text-[9px] font-bold">Edit</button>' + (route.active ? '<button type="button" onclick="toggleTransportRoute(\'' + esc(route.id) + '\',false)" class="rounded-lg bg-slate-100 px-2 py-1.5 text-[9px] font-bold">Disable</button>' : '<button type="button" onclick="toggleTransportRoute(\'' + esc(route.id) + '\',true)" class="rounded-lg bg-emerald-50 px-2 py-1.5 text-[9px] font-bold text-emerald-800">Enable</button>') + '</div></div><ol class="mt-3 grid gap-2 sm:grid-cols-2">' + (stops.length ? stops.map((stop) => '<li class="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 p-2.5 ' + (stop.active ? "" : "opacity-60") + '"><span class="min-w-0"><b class="mr-1 text-[9px] text-emerald-800">' + esc(stop.stop_order) + '.</b><span class="text-[10px] font-bold text-slate-800">' + esc(stop.stop_name) + '</span><span class="block pl-4 text-[9px] text-slate-500">Pickup ' + timeLabel(stop.pickup_time) + ' · Drop ' + timeLabel(stop.drop_time) + (stop.active ? "" : " · Inactive") + '</span></span><span class="flex shrink-0 gap-1"><button type="button" onclick="editTransportStop(\'' + esc(stop.id) + '\')" class="rounded-lg border bg-white px-2 py-1 text-[9px] font-bold">Edit</button>' + (stop.active ? '<button type="button" onclick="toggleTransportStop(\'' + esc(stop.id) + '\',false)" class="rounded-lg bg-white px-2 py-1 text-[9px] font-bold">Disable</button>' : '<button type="button" onclick="toggleTransportStop(\'' + esc(stop.id) + '\',true)" class="rounded-lg bg-white px-2 py-1 text-[9px] font-bold">Enable</button>') + '</span></li>').join("") : '<li class="text-[10px] text-slate-500">No stops added yet.</li>') + '</ol></article>';
    }).join("") : '<p class="rounded-xl border bg-white p-4 text-xs text-slate-500">No routes created yet.</p>';

    const assignments = $("transport-student-assignment-list");

    if (assignments) assignments.innerHTML = adminData.student_assignments.length ? adminData.student_assignments.map((row) => '<article class="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-white p-3"><div><b class="text-xs text-slate-900">' + esc(row.student?.student_name || "Unknown student") + '</b><span class="ml-2 text-[10px] text-slate-500">' + esc(row.student?.enroll_no || "") + ' · Class ' + esc(row.student?.class_name || "—") + ' ' + esc(row.student?.section || "") + '</span><span class="block mt-1 text-[10px] text-emerald-800">' + esc(row.route?.route_name || "Route") + ' · ' + esc(row.stop?.stop_name || "Stop") + ' · Pickup ' + timeLabel(row.stop?.pickup_time) + ' · Drop ' + timeLabel(row.stop?.drop_time) + '</span><div class="mt-1 grid gap-x-4 sm:grid-cols-2">' + studentStopPointHtml("Pickup address", row.pickup_address, row.pickup_latitude, row.pickup_longitude) + studentStopPointHtml("Drop address", row.drop_address, row.drop_latitude, row.drop_longitude) + '</div></div><button type="button" onclick="unassignTransportStudent(\'' + esc(row.student_id) + '\')" class="rounded-lg bg-rose-50 px-3 py-2 text-[9px] font-extrabold text-rose-800">Remove</button></article>').join("") : '<p class="rounded-xl border bg-white p-4 text-xs text-slate-500">No students are assigned to transport yet.</p>';


    renderAdminLiveTrips();
  }

  function renderTransportManagers(setupPending = false) {
    const list = $("transport-manager-account-list");
    if (!list) return;
    const setupNote = $("transport-manager-account-setup-note");
    setupNote?.classList.toggle("hidden", !setupPending);
    const managers = adminData.transport_managers || [];
    if (setupPending) {
      list.innerHTML = '<p class="text-xs text-slate-500">Account controls become available after the transport manager database migration and Edge Function are applied.</p>';
      return;
    }
    list.innerHTML = managers.length ? managers.map((manager) => {
      const statusText = manager.active ? (manager.has_pin ? "Active · PIN set" : "Active · PIN required") : "Disabled";
      return '<article class="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ' + (manager.active ? "bg-white" : "bg-slate-50 opacity-70") + '"><div class="min-w-0"><b class="block truncate text-xs text-slate-900">' + esc(manager.manager_name) + ' · ' + esc(manager.manager_code) + '</b><span class="text-[10px] text-slate-500">' + esc(statusText) + '</span></div><div class="flex shrink-0 gap-1"><button type="button" onclick="editTransportManager(\'' + esc(manager.id) + '\')" class="rounded-lg border px-2 py-1.5 text-[9px] font-bold">Edit / PIN</button>' + (manager.active ? '<button type="button" onclick="setTransportManagerStatus(\'' + esc(manager.id) + '\',false)" class="rounded-lg bg-slate-100 px-2 py-1.5 text-[9px] font-bold text-slate-700">Disable</button>' : '<button type="button" onclick="setTransportManagerStatus(\'' + esc(manager.id) + '\',true)" class="rounded-lg bg-teal-50 px-2 py-1.5 text-[9px] font-bold text-teal-800">Enable</button>') + '</div></article>';
    }).join("") : '<p class="text-xs text-slate-500">No transport-only accounts have been created.</p>';
  }

  function renderAdminLiveTrips() {
    if ($("transport-active-trip-count")) $("transport-active-trip-count").textContent = adminData.active_trips.length + " active";
    const activeTrips = $("transport-active-trips");
    if (activeTrips) activeTrips.innerHTML = adminData.active_trips.length ? adminData.active_trips.map((trip) => {
      const location = trip.location;
      const fresh = isFresh(location?.captured_at);
      const src = mapUrl(location);
      return '<article class="overflow-hidden rounded-2xl border border-emerald-100 bg-white"><div class="flex items-start justify-between gap-3 p-3"><div class="min-w-0"><h4 class="truncate text-xs font-extrabold text-slate-900">' + esc(trip.route?.route_name || "Route") + ' · ' + (trip.direction === "PICKUP" ? "Pickup" : "Drop") + '</h4><p class="mt-1 truncate text-[10px] text-slate-500">' + esc(trip.vehicle?.registration_number || "Vehicle") + ' · ' + esc(trip.driver?.name || "Driver") + '</p></div><span class="rounded-full px-2 py-1 text-[9px] font-extrabold ' + (fresh ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800") + '">' + (fresh ? "LIVE" : "STALE") + '</span></div>' + (src ? '<iframe title="Vehicle location" src="' + esc(src) + '" class="h-44 w-full border-t bg-slate-100" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>' : '<div class="flex h-32 items-center justify-center border-t bg-slate-50 text-xs text-slate-500">Waiting for the first GPS fix</div>') + '<p class="px-3 py-2 text-[9px] text-slate-500">Last location: ' + esc(formatWhen(location?.captured_at)) + '</p></article>';
    }).join("") : '<p class="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500">No drivers have started a trip.</p>';
  }

  window.resetTransportManagerForm = function () {
    if ($("transport-manager-id")) $("transport-manager-id").value = "";
    if ($("transport-manager-name")) $("transport-manager-name").value = "";
    if ($("transport-manager-pin")) { $("transport-manager-pin").value = ""; $("transport-manager-pin").required = true; $("transport-manager-pin").placeholder = "Required for new account"; }
    $("transport-manager-name")?.focus();
  };
  window.editTransportManager = function (id) {
    const manager = (adminData.transport_managers || []).find((row) => String(row.id) === String(id));
    if (!manager) return;
    $("transport-manager-id").value = manager.id;
    $("transport-manager-name").value = manager.manager_name || "";
    $("transport-manager-pin").value = "";
    $("transport-manager-pin").required = false;
    $("transport-manager-pin").placeholder = "Leave blank to keep current PIN";
    $("transport-manager-name")?.focus();
  };
  window.saveTransportManager = async function (event) {
    event.preventDefault();
    const id = $("transport-manager-id")?.value || "";
    const pin = $("transport-manager-pin")?.value || "";
    if ((!id || pin) && !/^\d{6}$/.test(pin)) return window.showToast?.("Enter a 6-digit transport manager PIN.", "error");
    try {
      const saved = await invoke("transport-manager-save", { id: id || undefined, manager_name: $("transport-manager-name")?.value, pin });
      window.resetTransportManagerForm();
      await window.loadTransportAdmin();
      window.showToast?.("Transport-only account saved · ID " + (saved.manager_code || ""), "success");
    } catch (error) { window.showToast?.("Transport-only account could not be saved: " + (error?.message || error), "error"); }
  };
  window.setTransportManagerStatus = async function (id, active) {
    const manager = (adminData.transport_managers || []).find((row) => String(row.id) === String(id));
    if (!manager) return;
    if (!active && !confirm("Disable this transport-only account and end its active sessions?")) return;
    try {
      await invoke("transport-manager-status", { id, active });
      await window.loadTransportAdmin();
      window.showToast?.(active ? "Transport-only account enabled." : "Transport-only account disabled.", "success");
    } catch (error) { window.showToast?.(error?.message || "Transport-only account status could not be changed.", "error"); }
  };

  window.__ashianaRevokeTransportManagerSession = async function () {
    try { await invoke("transport-manager-logout"); } catch (_) {}
  };

  window.saveTransportVehicle = async function (event) {
    event.preventDefault();
    const id = $("transport-vehicle-id")?.value || "";
    try {
      await invoke("vehicle-save", { id: id || undefined, registration_number: $("transport-vehicle-registration")?.value, vehicle_type: $("transport-vehicle-type")?.value, capacity: Number($("transport-vehicle-capacity")?.value || 0) });
      window.resetTransportVehicleForm(); await window.loadTransportAdmin(); window.showToast?.("Vehicle saved.", "success");
    } catch (error) { window.showToast?.("Vehicle could not be saved: " + (error?.message || error), "error"); }
  };
  window.resetTransportVehicleForm = function () { if ($("transport-vehicle-id")) $("transport-vehicle-id").value = ""; if ($("transport-vehicle-registration")) $("transport-vehicle-registration").value = ""; if ($("transport-vehicle-type")) $("transport-vehicle-type").value = "School Bus"; if ($("transport-vehicle-capacity")) $("transport-vehicle-capacity").value = "0"; };
  window.editTransportVehicle = function (id) { const row = byId(adminData.vehicles, id); if (!row) return; $("transport-vehicle-id").value = row.id; $("transport-vehicle-registration").value = row.registration_number || ""; $("transport-vehicle-type").value = row.vehicle_type || "School Bus"; $("transport-vehicle-capacity").value = row.capacity || 0; window.setTransportAdminTab("fleet"); $("transport-vehicle-registration")?.focus(); };
  window.toggleTransportVehicle = async function (id, active) { const row = byId(adminData.vehicles, id); if (!row) return; try { await invoke("vehicle-save", { id, registration_number: row.registration_number, vehicle_type: row.vehicle_type, capacity: row.capacity, active }); await window.loadTransportAdmin(); } catch (error) { window.showToast?.(error?.message || "Vehicle status could not be changed.", "error"); } };

  window.saveTransportRoute = async function (event) {
    event.preventDefault();
    const id = $("transport-route-id")?.value || "";
    try {
      await invoke("route-save", { id: id || undefined, route_name: $("transport-route-name")?.value, notes: $("transport-route-notes")?.value });
      window.resetTransportRouteForm(); await window.loadTransportAdmin(); window.showToast?.("Route saved.", "success");
    } catch (error) { window.showToast?.("Route could not be saved: " + (error?.message || error), "error"); }
  };
  window.resetTransportRouteForm = function () { if ($("transport-route-id")) $("transport-route-id").value = ""; if ($("transport-route-name")) $("transport-route-name").value = ""; if ($("transport-route-notes")) $("transport-route-notes").value = ""; };
  window.editTransportRoute = function (id) { const row = byId(adminData.routes, id); if (!row) return; $("transport-route-id").value = row.id; $("transport-route-name").value = row.route_name || ""; $("transport-route-notes").value = row.notes || ""; window.setTransportAdminTab("routes"); $("transport-route-name")?.focus(); };
  window.toggleTransportRoute = async function (id, active) { const row = byId(adminData.routes, id); if (!row) return; try { await invoke("route-save", { id, route_name: row.route_name, notes: row.notes || "", active }); await window.loadTransportAdmin(); } catch (error) { window.showToast?.(error?.message || "Route status could not be changed.", "error"); } };

  window.saveTransportStop = async function (event) {
    event.preventDefault();
    const id = $("transport-stop-id")?.value || "";
    try {
      await invoke("stop-save", { id: id || undefined, route_id: $("transport-stop-route")?.value, stop_name: $("transport-stop-name")?.value, stop_order: Number($("transport-stop-order")?.value), pickup_time: $("transport-stop-pickup")?.value, drop_time: $("transport-stop-drop")?.value });
      window.resetTransportStopForm(); await window.loadTransportAdmin(); window.showToast?.("Route stop saved.", "success");
    } catch (error) { window.showToast?.("Route stop could not be saved: " + (error?.message || error), "error"); }
  };
  window.resetTransportStopForm = function () { if ($("transport-stop-id")) $("transport-stop-id").value = ""; if ($("transport-stop-name")) $("transport-stop-name").value = ""; if ($("transport-stop-order")) $("transport-stop-order").value = ""; if ($("transport-stop-pickup")) $("transport-stop-pickup").value = ""; if ($("transport-stop-drop")) $("transport-stop-drop").value = ""; };
  window.editTransportStop = function (id) { const stop = adminData.routes.flatMap((route) => route.stops || []).find((row) => String(row.id) === String(id)); if (!stop) return; $("transport-stop-id").value = stop.id; $("transport-stop-route").value = stop.route_id; $("transport-stop-name").value = stop.stop_name || ""; $("transport-stop-order").value = stop.stop_order || 1; $("transport-stop-pickup").value = String(stop.pickup_time || "").slice(0, 5); $("transport-stop-drop").value = String(stop.drop_time || "").slice(0, 5); window.setTransportAdminTab("routes"); $("transport-stop-name")?.focus(); };
  window.toggleTransportStop = async function (id, active) { const stop = adminData.routes.flatMap((route) => route.stops || []).find((row) => String(row.id) === String(id)); if (!stop) return; try { await invoke("stop-save", { id, route_id: stop.route_id, stop_name: stop.stop_name, stop_order: stop.stop_order, pickup_time: String(stop.pickup_time).slice(0, 5), drop_time: String(stop.drop_time).slice(0, 5), active }); await window.loadTransportAdmin(); } catch (error) { window.showToast?.(error?.message || "Stop status could not be changed.", "error"); } };

  window.openTransportDriverCreate = function (event) {
    event?.preventDefault?.();
    event?.stopPropagation?.();
    window.resetTransportDriverForm();
    const modal = $("transport-driver-modal");
    if (!modal) {
      window.showToast?.("Driver form is unavailable. Please refresh Transport Tracking.", "error");
      return;
    }
    // Keep this dialog outside the transport admin overlay and any transformed/scrolling
    // ancestors. Android browsers can otherwise paint it behind the parent screen.
    if (modal.parentElement !== document.body) document.body.appendChild(modal);
    modal.hidden = false;
    modal.classList.remove("hidden");
    modal.classList.add("flex");
    modal.setAttribute("aria-hidden", "false");
    modal.style.cssText += ";position:fixed!important;inset:0!important;display:flex!important;align-items:center!important;justify-content:center!important;z-index:2147483647!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;";
    document.body.style.setProperty("overflow", "hidden");
  };
  window.closeTransportDriverForm = function () {
    const modal = $("transport-driver-modal");
    if (modal) {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
      modal.hidden = true;
      modal.setAttribute("aria-hidden", "true");
      modal.removeAttribute("style");
    }
    document.body.style.removeProperty("overflow");
  };
  window.resetTransportDriverForm = function () {
    ["transport-driver-id", "transport-driver-code", "transport-driver-name", "transport-driver-phone", "transport-driver-pin"].forEach((id) => { if ($(id)) $(id).value = ""; });
    if ($("transport-driver-modal-title")) $("transport-driver-modal-title").textContent = "Create driver account";
    if ($("transport-driver-code")) $("transport-driver-code").placeholder = "Auto-generate (DRV-00001)";
    if ($("transport-driver-pin")) $("transport-driver-pin").required = true;
  };
  window.editTransportDriver = function (id) {
    const driver = byId(adminData.drivers, id); if (!driver) return;
    $("transport-driver-id").value = driver.id;
    $("transport-driver-code").value = driver.driver_code || "";
    $("transport-driver-name").value = driver.driver_name || "";
    $("transport-driver-phone").value = driver.phone || "";
    $("transport-driver-pin").value = "";
    $("transport-driver-pin").required = false;
    if ($("transport-driver-modal-title")) $("transport-driver-modal-title").textContent = "Edit driver · " + (driver.driver_code || "Driver");
    const modal = $("transport-driver-modal");
    if (modal) {
      if (modal.parentElement !== document.body) document.body.appendChild(modal);
      modal.hidden = false;
      modal.classList.remove("hidden");
      modal.classList.add("flex");
      modal.setAttribute("aria-hidden", "false");
      modal.style.cssText += ";position:fixed!important;inset:0!important;display:flex!important;align-items:center!important;justify-content:center!important;z-index:2147483647!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;";
      document.body.style.setProperty("overflow", "hidden");
    }
  };
  window.saveTransportDriver = async function (event) {
    event.preventDefault();
    const id = $("transport-driver-id")?.value || "";
    const pin = $("transport-driver-pin")?.value || "";
    if ((!id || pin) && !/^\d{4}$/.test(pin)) return window.showToast?.("Enter a 4-digit driver PIN.", "error");
    try {
      const saved = await invoke("driver-save", { id: id || undefined, driver_code: $("transport-driver-code")?.value, driver_name: $("transport-driver-name")?.value, phone: $("transport-driver-phone")?.value, pin });
      window.closeTransportDriverForm(); await window.loadTransportAdmin();
      window.showToast?.("Driver account saved · ID " + (saved.driver_code || ""), "success");
    } catch (error) { window.showToast?.("Driver account could not be saved: " + (error?.message || error), "error"); }
  };
  window.assignTransportDriver = async function (event) {
    event.preventDefault();
    try {
      await invoke("driver-assign", { driver_id: $("transport-assignment-driver")?.value, vehicle_id: $("transport-assignment-vehicle")?.value, route_id: $("transport-assignment-route")?.value });
      await window.loadTransportAdmin(); window.showToast?.("Driver, vehicle and route assignment saved.", "success");
    } catch (error) { window.showToast?.("Driver assignment could not be saved: " + (error?.message || error), "error"); }
  };
  window.unassignTransportDriver = async function (driverId) {
    if (!confirm("Remove this driver's vehicle and route assignment? The driver login will remain enabled.")) return;
    try { await invoke("driver-assign", { driver_id: driverId, active: false }); await window.loadTransportAdmin(); window.showToast?.("Driver assignment removed.", "success"); }
    catch (error) { window.showToast?.(error?.message || "Driver assignment could not be removed.", "error"); }
  };
  window.editTransportDriverAssignment = function (driverId) {
    const driver = adminData.drivers.find((row) => String(row.id) === String(driverId));
    if (!driver) return;
    window.setTransportAdminTab("fleet");
    $("transport-assignment-driver").value = driver.id;
    if (driver.assignment) { $("transport-assignment-vehicle").value = driver.assignment.vehicle_id; $("transport-assignment-route").value = driver.assignment.route_id; }
    $("transport-assignment-driver")?.focus();
  };
  window.setTransportDriverStatus = async function (driverId, active) {
    const driver = byId(adminData.drivers, driverId); if (!driver) return;
    if (!active && !confirm("Disable this driver login? This revokes its sessions and removes the route assignment.")) return;
    try { await invoke("driver-status", { driver_id: driverId, active }); await window.loadTransportAdmin(); window.showToast?.(active ? "Driver login enabled." : "Driver login disabled.", "success"); }
    catch (error) { window.showToast?.(error?.message || "Driver status could not be changed.", "error"); }
  };

  window.refreshTransportStudentStops = function () {
    const routeId = $("transport-student-route")?.value;
    const route = byId(activeRecords(adminData.routes), routeId);
    const stops = route?.stops?.filter((stop) => stop.active !== false) || [];
    selectOptions($("transport-student-stop"), stops, (stop) => stop.stop_order + ". " + stop.stop_name + " · pickup " + String(stop.pickup_time || "").slice(0, 5) + " · drop " + String(stop.drop_time || "").slice(0, 5), "Select stop");
  };
  window.filterTransportStudents = function () {
    if (studentSearchTimer) clearTimeout(studentSearchTimer);
    const requestId = ++studentSearchRequest;
    const query = String($("transport-student-search")?.value || "").trim();
    const select = $("transport-student-select");
    if (query.length < 2) {
      adminData.students = [];
      selectOptions(select, [], () => "", query ? "Type at least 2 characters" : "Search for a student");
      return;
    }
    selectOptions(select, [], () => "", "Searching students…");
    studentSearchTimer = setTimeout(async () => {
      try {
        const result = await invoke("student-search", { query });
        if (requestId !== studentSearchRequest) return;
        adminData.students = result.students || [];
        selectOptions(select, adminData.students, (student) => student.student_name + " · " + student.enroll_no + " · " + student.class_name + " " + (student.section || ""), adminData.students.length ? "Select student" : "No matching active student");
      } catch (error) {
        if (requestId !== studentSearchRequest) return;
        adminData.students = [];
        selectOptions(select, [], () => "", "Student search failed");
        window.showToast?.(error?.message || "Student search failed.", "error");
      }
    }, 300);
  };
  window.assignTransportStudent = async function (event) {
    event.preventDefault();

    const value = (id) => $(id)?.value?.trim() || "";
    const pickupLatitude = value("transport-student-pickup-lat"), dropLatitude = value("transport-student-drop-lat");
    const pickupLongitude = value("transport-student-pickup-lng"), dropLongitude = value("transport-student-drop-lng");
    const pickupAddress = value("transport-student-pickup-address"), dropAddress = value("transport-student-drop-address");
    try {
      const result = await invoke("student-assign", {
        student_id: value("transport-student-select"), route_id: value("transport-student-route"), stop_id: value("transport-student-stop"),
        pickup_address: pickupAddress, pickup_latitude: pickupLatitude, pickup_longitude: pickupLongitude,
        drop_address: dropAddress, drop_latitude: dropLatitude, drop_longitude: dropLongitude,
      });
      await window.loadTransportAdmin();
      ["pickup-address", "pickup-lat", "pickup-lng", "drop-address", "drop-lat", "drop-lng"].forEach((suffix) => { const field = $("transport-student-" + suffix); if (field) field.value = ""; });
      ["pickup", "drop"].forEach((which) => { const label = $("transport-student-" + which + "-point-status"); if (label) label.textContent = "No " + which + " point captured"; });
      const needsLookup = (pickupLatitude && !pickupAddress && !result.pickup_address_resolved) || (dropLatitude && !dropAddress && !result.drop_address_resolved);
      const message = needsLookup ? (result.address_lookup_enabled ? "Assignment saved. GPS is stored; an address could not be resolved or saved for one or more points." : "Assignment saved. GPS is stored; set GEOAPIFY_API_KEY for automatic addresses or enter them manually.") : "Student transport assignment saved.";
      window.showToast?.(message, needsLookup ? "error" : "success");
    } catch (error) { window.showToast?.("Student assignment could not be saved: " + (error?.message || error), "error"); }

  };
  window.captureTransportStudentStopPoint = function (which) {
    if (which !== "pickup" && which !== "drop") return;
    const statusEl = $("transport-student-" + which + "-point-status");
    if (!navigator.geolocation) { if (statusEl) statusEl.textContent = "Location is not available in this browser"; return; }
    if (statusEl) statusEl.textContent = "Waiting for location permission…";
    navigator.geolocation.getCurrentPosition((position) => {
      const latitude = Number(position.coords.latitude), longitude = Number(position.coords.longitude);
      $("transport-student-" + which + "-lat").value = String(latitude);
      $("transport-student-" + which + "-lng").value = String(longitude);
      if (statusEl) statusEl.textContent = "GPS captured · " + latitude.toFixed(5) + ", " + longitude.toFixed(5) + " · address resolves on save";
    }, (error) => {
      const message = error?.code === 1 ? "Location permission was denied" : error?.code === 3 ? "Location request timed out; try again" : "Could not read current location";
      if (statusEl) statusEl.textContent = message;
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  };
  window.unassignTransportStudent = async function (studentId) {
    if (!confirm("Remove this student's route and stop assignment?")) return;
    try { await invoke("student-unassign", { student_id: studentId }); await window.loadTransportAdmin(); window.showToast?.("Student transport assignment removed.", "success"); }
    catch (error) { window.showToast?.(error?.message || "Student assignment could not be removed.", "error"); }
  };

  async function studentToken() {
    let token = "";
    try { token = String(await window.AshianaNative?.getStudentSessionToken?.() || sessionStorage.getItem("aps_student_session_token_v1") || localStorage.getItem("aps_student_session_token_v1") || ""); } catch (_) {}
    return /^[a-f0-9]{64}$/i.test(token) ? token : "";
  }

  async function renderFamilyTransport({ quiet = false } = {}) {
    const host = $("student-dashboard-panel-body");
    if (!host || familyLoading) return;
    familyLoading = true;
    if (!quiet) host.innerHTML = '<div class="rounded-2xl border bg-white p-4 text-sm text-slate-600">Loading assigned transport…</div>';
    try {
      const token = await studentToken();
      if (!token) throw new Error("Your family session has expired. Please sign in again.");
      const data = await invoke("family-status", { student_session_token: token });
      if (!data.assigned) {
        host.innerHTML = '<section class="rounded-2xl border border-cyan-100 bg-white p-5"><div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-cyan-50 text-cyan-800"><i data-lucide="bus-front" class="h-6 w-6"></i></div><h3 class="mt-3 text-base font-extrabold text-slate-900">No transport route assigned</h3><p class="mt-1 text-xs leading-relaxed text-slate-600">There is no active vehicle or stop linked to this student yet. Please contact the school office.</p></section>';
        if (window.lucide) window.lucide.createIcons();
        return;
      }
      const trip = data.active_trip;
      const loc = data.location;
      const fresh = Boolean(loc?.live && isFresh(loc.captured_at));
      const direction = trip?.direction === "PICKUP" ? "Pickup" : trip?.direction === "DROP" ? "Drop" : "No active trip";
      const scheduledTime = trip?.direction === "DROP" ? data.stop.drop_time : data.stop.pickup_time;
      const targetPoint = trip?.direction === "DROP" ? data.drop : data.pickup;
      const targetAddress = targetPoint?.address || "";
      const etaText = data.eta?.seconds != null ? (data.eta.seconds < 60 ? "Less than 1 min" : Math.round(data.eta.seconds / 60) + " min") : "";
      const actualPickup = data.student_event?.actual_pickup_at;
      const actualDrop = data.student_event?.actual_drop_at;
      const pickupCoordinates = data.pickup?.latitude != null && data.pickup?.longitude != null ? Number(data.pickup.latitude).toFixed(5) + ", " + Number(data.pickup.longitude).toFixed(5) : "";
      const dropCoordinates = data.drop?.latitude != null && data.drop?.longitude != null ? Number(data.drop.latitude).toFixed(5) + ", " + Number(data.drop.longitude).toFixed(5) : "";
      const map = mapUrl(loc);
      const stopRows = (data.stops || []).map((stop) => '<li class="flex items-center justify-between gap-2 rounded-xl border p-2.5 ' + (String(stop.id) === String(data.stop.id) ? "border-cyan-200 bg-cyan-50" : "border-slate-100 bg-white") + '"><span class="min-w-0"><b class="text-[10px] text-slate-800">' + esc(stop.stop_order) + '. ' + esc(stop.stop_name) + '</b>' + (String(stop.id) === String(data.stop.id) ? '<span class="ml-1 rounded-full bg-cyan-100 px-1.5 py-0.5 text-[8px] font-bold text-cyan-900">YOUR STOP</span>' : "") + '</span><span class="shrink-0 text-right text-[9px] text-slate-500">Pickup ' + timeLabel(stop.pickup_time) + '<br>Drop ' + timeLabel(stop.drop_time) + '</span></li>').join("");

      host.innerHTML = '<section class="overflow-hidden rounded-2xl border border-cyan-100 bg-white shadow-sm"><div class="bg-gradient-to-r from-emerald-950 to-emerald-700 p-4 text-white"><div class="flex items-start justify-between gap-2"><div><p class="text-[9px] font-bold uppercase tracking-[.15em] text-emerald-200">Student transport</p><h3 class="mt-1 text-lg font-extrabold">' + esc(data.route?.route_name || "Assigned route") + '</h3><p class="mt-1 text-[11px] text-emerald-100">' + esc(data.vehicle?.registration_number || "Vehicle pending") + (data.vehicle?.vehicle_type ? " · " + esc(data.vehicle.vehicle_type) : "") + '</p></div><span class="rounded-full px-2.5 py-1 text-[9px] font-extrabold ' + (fresh ? "bg-emerald-300/20 text-emerald-100" : trip ? "bg-amber-300/20 text-amber-100" : "bg-white/15 text-white") + '">' + (fresh ? "LIVE" : trip ? "WAITING FOR GPS" : "SCHEDULED") + '</span></div></div><div class="space-y-3 p-4"><div class="grid grid-cols-2 gap-2"><div class="rounded-xl bg-slate-50 p-3"><span class="text-[9px] font-bold uppercase tracking-wide text-slate-500">Your stop</span><b class="mt-1 block text-xs text-slate-900">' + esc(data.stop?.stop_name || "—") + '</b></div><div class="rounded-xl bg-slate-50 p-3"><span class="text-[9px] font-bold uppercase tracking-wide text-slate-500">' + esc(direction) + ' time</span><b class="mt-1 block text-xs text-slate-900">' + timeLabel(scheduledTime) + '</b></div></div><div class="col-span-2 grid gap-2 sm:grid-cols-2"><div class="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3"><span class="text-[9px] font-bold uppercase tracking-wide text-emerald-900">Pickup address</span><b class="mt-1 block text-xs text-slate-900">' + esc((data.pickup?.address || pickupCoordinates) || "Address not added by school") + '</b>' + ((data.pickup?.address || pickupCoordinates) ? '<a class="mt-1 inline-block text-[10px] font-bold text-emerald-800 underline" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((data.pickup?.address || pickupCoordinates)) + '">Open in Maps</a>' : '') + (actualPickup ? '<span class="mt-1 block text-[10px] font-bold text-emerald-900">Picked up: ' + esc(formatWhen(actualPickup)) + '</span>' : '') + '</div><div class="rounded-xl border border-sky-100 bg-sky-50/50 p-3"><span class="text-[9px] font-bold uppercase tracking-wide text-sky-900">Drop address</span><b class="mt-1 block text-xs text-slate-900">' + esc((data.drop?.address || dropCoordinates) || "Address not added by school") + '</b>' + ((data.drop?.address || dropCoordinates) ? '<a class="mt-1 inline-block text-[10px] font-bold text-sky-800 underline" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent((data.drop?.address || dropCoordinates)) + '">Open in Maps</a>' : '') + (actualDrop ? '<span class="mt-1 block text-[10px] font-bold text-sky-900">Dropped: ' + esc(formatWhen(actualDrop)) + '</span>' : '') + '</div></div></div>' + (trip && fresh ? '<div class="rounded-xl border border-emerald-200 bg-emerald-50 p-3"><span class="text-[9px] font-bold uppercase tracking-wide text-emerald-800">Estimated arrival at your ' + (trip.direction === "DROP" ? "drop" : "pickup") + ' point</span><b class="mt-1 block text-2xl font-extrabold text-emerald-900">' + (etaText || "Calculating route…") + '</b><span class="text-[10px] text-emerald-800">' + (data.eta?.distance_m != null ? (data.eta.distance_m / 1000).toFixed(1) + " km by road" : "Road ETA will appear when route coordinates are available") + '</span></div>' : '') + '<div class="rounded-xl border p-3"><div class="flex items-center justify-between gap-2"><b class="text-xs text-slate-900">' + esc(direction) + ' trip</b><span class="text-[9px] text-slate-500">' + (trip ? "Started " + esc(formatWhen(trip.started_at)) : "The driver has not started a trip") + '</span></div><p class="mt-1 text-[10px] text-slate-600">' + (data.driver?.photo_url ? '<img src="' + esc(data.driver.photo_url) + '" alt="Driver" class="mr-2 inline-block h-10 w-10 rounded-full object-cover align-middle" loading="lazy">' : '<span class="mr-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-emerald-100 align-middle"><i data-lucide="user-round" class="h-5 w-5"></i></span>') + (data.driver_name ? "Driver: " + esc(data.driver_name) + " · " : "") + (loc ? "Location updated " + esc(formatWhen(loc.captured_at)) + (fresh ? "" : " · may be outdated") : "Live location appears when the driver starts the trip and GPS is available.") + '</p></div>' + (map ? '<iframe title="Assigned school transport location" src="' + esc(map) + '" class="h-64 w-full rounded-xl border bg-slate-100" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe>' : '<div class="flex h-48 items-center justify-center rounded-xl border border-dashed bg-slate-50 px-4 text-center text-xs text-slate-500">The map will show the vehicle after the driver starts a trip and the first GPS fix arrives.</div>') + '<div><h4 class="mb-2 text-[10px] font-extrabold uppercase tracking-wide text-slate-600">Route stops</h4><ol class="space-y-1.5">' + (stopRows || '<li class="text-xs text-slate-500">No active route stops.</li>') + '</ol></div></div></section>';

      if (window.lucide) window.lucide.createIcons();
    } catch (error) {
      host.innerHTML = '<div class="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">' + esc(error?.message || "Transport status could not be loaded.") + '</div>';
    } finally { familyLoading = false; }
  }

  async function openStudentTransport() {
    const panel = $("student-dashboard-panel");
    const host = $("student-dashboard-panel-body");
    if (!panel || !host) return;
    if ($("student-dashboard-panel-title")) $("student-dashboard-panel-title").textContent = "Transport Tracking";
    panel.classList.remove("hidden");
    document.body.classList.add("overflow-hidden");
    if ($("student-dashboard-panel-loading")) $("student-dashboard-panel-loading").classList.add("hidden");
    await renderFamilyTransport();
    if (familyTimer) clearInterval(familyTimer);
    familyTimer = setInterval(() => renderFamilyTransport({ quiet: true }), 15000);
  }

  if (typeof window.studentDashboardSection === "function") {
    const baseStudentDashboardSection = window.studentDashboardSection;
    window.studentDashboardSection = function (type, ...args) {
      if (type === "transport") return openStudentTransport();
      return baseStudentDashboardSection.call(this, type, ...args);
    };
  }
  if (typeof window.closeStudentDashboardSection === "function") {
    const baseCloseStudentDashboardSection = window.closeStudentDashboardSection;
    window.closeStudentDashboardSection = function (...args) {
      if (familyTimer) clearInterval(familyTimer);
      familyTimer = null;
      return baseCloseStudentDashboardSection.apply(this, args);
    };
  }

  let pendingDriverProfilePhoto = null;
  let pendingDriverProfilePreview = "";
  window.openAshianaDriverProfile = function () {
    let modal = $("ashiana-driver-profile-modal");
    if (!modal) return window.showToast?.("Profile editor is unavailable. Please refresh the app.", "error");
    const driver = driverContext?.driver || authUser()?.driverRecord || {};
    $("ashiana-driver-profile-name").value = driver.name || driver.driver_name || "";
    $("ashiana-driver-profile-phone").value = driver.phone || "";
    $("ashiana-driver-profile-status").textContent = "";
    $("ashiana-driver-profile-preview").innerHTML = driver.photo_url ? '<img src="' + esc(driver.photo_url) + '" class="h-full w-full rounded-full object-cover" alt="Driver profile">' : '<i data-lucide="user-round" class="h-10 w-10"></i>';
    pendingDriverProfilePhoto = null;
    $("ashiana-driver-profile-file").value = "";
    modal.classList.remove("hidden"); modal.classList.add("flex");
    if (window.lucide) window.lucide.createIcons();
  };
  window.closeAshianaDriverProfile = function () { const modal = $("ashiana-driver-profile-modal"); if (modal) { modal.classList.add("hidden"); modal.classList.remove("flex"); } pendingDriverProfilePhoto = null; if (pendingDriverProfilePreview) URL.revokeObjectURL(pendingDriverProfilePreview); pendingDriverProfilePreview = ""; };
  document.addEventListener("change", function (event) {
    if (event.target?.id !== "ashiana-driver-profile-file") return;
    const file = event.target.files?.[0]; if (!file) return;
    if (!["image/jpeg","image/png","image/webp"].includes(file.type) || file.size > 5 * 1024 * 1024) { event.target.value = ""; $("ashiana-driver-profile-status").textContent = "Choose JPG, PNG or WEBP up to 5 MB."; return; }
    pendingDriverProfilePhoto = file;
    if (pendingDriverProfilePreview) URL.revokeObjectURL(pendingDriverProfilePreview);
    pendingDriverProfilePreview = URL.createObjectURL(file);
    $("ashiana-driver-profile-preview").innerHTML = '<img src="' + pendingDriverProfilePreview + '" class="h-full w-full rounded-full object-cover" alt="Selected photo">';
    $("ashiana-driver-profile-status").textContent = "Photo selected. Save to upload it.";
  });
  document.addEventListener("submit", async function (event) {
    if (event.target?.id !== "ashiana-driver-profile-form") return;
    event.preventDefault();
    const button = $("ashiana-driver-profile-save"), status = $("ashiana-driver-profile-status");
    button.disabled = true; status.textContent = "Saving profile…";
    try {
      let photoPath = driverContext?.driver?.photo_path || "";
      if (pendingDriverProfilePhoto) {
        const file = pendingDriverProfilePhoto;
        const upload = await invoke("driver-profile-upload-url", { content_type: file.type, size: file.size });
        const { error } = await client().storage.from("driver-photos").uploadToSignedUrl(upload.path, upload.token, file, { contentType: file.type });
        if (error) throw error; photoPath = upload.path;
      }
      await invoke("driver-profile-save", { driver_name: $("ashiana-driver-profile-name").value, phone: $("ashiana-driver-profile-phone").value, photo_path: photoPath });
      renderDriverContext(await invoke("driver-context"));
      window.closeAshianaDriverProfile(); window.showToast?.("Driver profile updated.", "success");
    } catch (error) { status.textContent = "Could not save: " + (error?.message || error); }
    finally { button.disabled = false; }
  });
  function setDriverMessage(message, error = false) {
    const el = $("staff-transport-message");
    if (el) { el.textContent = message; el.className = "mt-3 rounded-xl bg-white/80 p-3 text-[10px] leading-relaxed " + (error ? "text-rose-700" : "text-slate-600"); }
  }
  function renderDriverContext(data) {
    if (authUser()?.type !== "DRIVER") {
      document.documentElement.removeAttribute("data-ashiana-driver-session");
      const inactiveCard = $("staff-transport-card");
      if (inactiveCard) inactiveCard.classList.add("hidden");
      return;
    }
    driverContext = data;
    const card = $("staff-transport-card");
    if (!card) return;
    card.classList.remove("hidden");
    document.documentElement.setAttribute("data-ashiana-native-role", "driver");
    document.documentElement.setAttribute("data-ashiana-driver-session", "active");
    if ($("staff-drawer-title")) $("staff-drawer-title").textContent = "Driver Menu";
    if ($("staff-drawer-role")) $("staff-drawer-role").textContent = data.driver?.name || "Transport Driver";
    if ($("staff-transport-route")) $("staff-transport-route").textContent = data.assignment?.route?.route_name || "Waiting for route assignment";
    if ($("staff-transport-vehicle")) $("staff-transport-vehicle").textContent = data.assignment?.vehicle?.registration_number || "Not assigned";
    const trip = data.active_trip;
    const active = Boolean(trip);
    if ($("staff-transport-status")) {
      $("staff-transport-status").innerHTML = '<i data-lucide="circle"></i> ' + (active ? "Trip Active" : data.assignment ? "On Duty" : "Not Assigned");
      $("staff-transport-status").className = "driver-route-status-pill";
    }
    if ($("staff-transport-start-actions")) $("staff-transport-start-actions").classList.toggle("hidden", active || !data.assignment);
    if ($("staff-transport-end-trip")) $("staff-transport-end-trip").classList.toggle("hidden", !active);
    if ($("staff-transport-location-status")) $("staff-transport-location-status").textContent = active ? "Sharing for this trip" : "Only during active trips";
    const profileButton = $("staff-transport-profile-button");
    if (profileButton) profileButton.classList.remove("hidden");
    const profileAvatar = $("staff-transport-profile-avatar");
    if (profileAvatar) profileAvatar.innerHTML = data.driver?.photo_url
      ? '<img src="' + esc(data.driver.photo_url) + '" alt="Driver profile" class="h-full w-full rounded-full object-cover">'
      : '<i data-lucide="user-round" class="h-6 w-6"></i>';

    // Driver header mirrors the Teacher dashboard: menu on the left, live profile photo on the right.
    if (authUser()?.type === "DRIVER") {
      const driverName = data.driver?.name || data.driver?.driver_name || "Transport Driver";
      const headerName = $("staff-header-display-name");
      if (headerName) {
        headerName.textContent = driverName;
        headerName.title = driverName;
      }
      if ($("staff-header-subtitle")) $("staff-header-subtitle").textContent = "Driver Dashboard";
      const headerAvatar = $("staff-avatar-circle");
      if (headerAvatar) {
        headerAvatar.className = "relative w-12 h-12 rounded-full bg-white/15 border-2 border-white/70 flex items-center justify-center font-bold text-sm text-white shadow-md overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-emerald-300";
        headerAvatar.innerHTML = data.driver?.photo_url
          ? '<img src="' + esc(data.driver.photo_url) + '" alt="Driver profile photo" class="h-full w-full rounded-full object-cover">'
          : '<i data-lucide="user-round" class="w-6 h-6"></i>';
        headerAvatar.onclick = window.openAshianaDriverProfile;
        headerAvatar.title = "Edit Driver Profile";
        headerAvatar.setAttribute("aria-label", "Edit Driver Profile");
      }
      if ($("staff-drawer-title")) $("staff-drawer-title").textContent = "Driver Menu";
      if ($("staff-drawer-role")) $("staff-drawer-role").textContent = driverName;
    }

    if (!data.assignment) setDriverMessage("Your driver login is enabled. An administrator must assign a vehicle and route before you can start a trip.");
    else if (active) setDriverMessage((trip.direction === "PICKUP" ? "Pickup" : "Drop") + " trip started at " + formatWhen(trip.started_at) + ". Keep the app installed and allow the ongoing location notification until the trip ends.");
    else setDriverMessage("Start the trip before moving the vehicle. Families assigned to this route can then view the latest location.");

    const stops = $("staff-transport-stops");
    if (stops) stops.innerHTML = data.stops?.length ? '<p class="mb-1 text-[9px] font-extrabold uppercase tracking-wide text-slate-500">Assigned route stops</p><ol class="grid gap-1.5 sm:grid-cols-2">' + data.stops.map((stop) => '<li class="rounded-xl border border-white bg-white/80 p-2"><b class="text-[10px] text-slate-800">' + esc(stop.stop_order) + ". " + esc(stop.stop_name) + '</b><span class="block text-[9px] text-slate-500">Pickup ' + timeLabel(stop.pickup_time) + ' · Drop ' + timeLabel(stop.drop_time) + '</span></li>').join("") + '</ol>' : "";

    const studentHost = $("staff-transport-students");
    if (studentHost) {
      const students = data.students || [];
      const count = $("driver-student-count");
      if (count) count.textContent = String(students.length);
      studentHost.innerHTML = data.assignment ? (students.length ? students.map((student) => {
        const boarding = student.boarding;
        const boarded = Boolean(boarding?.boarded_at);
        const deboarded = Boolean(boarding?.deboarded_at);
        const progress = deboarded ? "DE-BOARDED" : boarded ? "ON BOARD" : "NOT BOARDED";
        const progressClass = deboarded ? "text-slate-500" : boarded ? "text-emerald-700" : "text-amber-700";
        const action = !active
          ? '<small class="block mt-1 text-slate-500">Start trip first</small>'
          : deboarded ? ""
          : boarded
            ? '<button type="button" data-driver-student-id="' + esc(student.id) + '" onclick="setAshianaTransportStudentBoarding(&quot;' + esc(student.id) + '&quot;,&quot;deboard&quot;)" class="bg-rose-700">De-board</button>'
            : '<button type="button" data-driver-student-id="' + esc(student.id) + '" onclick="setAshianaTransportStudentBoarding(&quot;' + esc(student.id) + '&quot;,&quot;board&quot;)" class="bg-emerald-700">Mark boarded</button>';
        const photo = student.photo_url
          ? '<img src="' + esc(student.photo_url) + '" alt="' + esc(student.student_name || "Student") + '" loading="lazy" onerror="this.remove()">'
          : '<span class="flex h-full w-full items-center justify-center text-2xl font-black text-emerald-700">' + esc(String(student.student_name || "S").trim().charAt(0).toUpperCase()) + '</span>';
        const classLabel = [student.class_name, student.section].filter(Boolean).join("-");
        return '<article class="driver-student-card"><div class="driver-student-photo">' + photo + '</div><strong>' + esc(student.student_name || "Student") + '</strong><small>' + esc(classLabel || student.enroll_no || "") + '</small><div class="driver-student-progress ' + progressClass + '">' + progress + '</div><div class="w-full text-left">' + studentStopPointHtml("Pickup", student.pickup_address, student.pickup_latitude, student.pickup_longitude) + studentStopPointHtml("Drop", student.drop_address, student.drop_latitude, student.drop_longitude) + '</div>' + action + '</article>';
      }).join("") + '<p class="col-span-full text-[8px] text-slate-400">Automatic address lookup: <a class="underline" href="https://www.geoapify.com/" target="_blank" rel="noopener">Powered by Geoapify</a> · <a class="underline" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap contributors</a></p>' : '<div class="col-span-3 rounded-2xl border border-dashed border-emerald-200 bg-white/80 p-5 text-center text-sm text-slate-500">No students are currently assigned to this route.</div>') : '<div class="col-span-3 rounded-2xl border border-dashed border-amber-200 bg-white p-5 text-center text-sm text-slate-500">Your route assignment is pending. Assigned students will appear here.</div>';
    }
    if (window.lucide) window.lucide.createIcons();

  }

  function driverHistoryDate(value) {
    if (!value) return "—";
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
  }
  function driverHistoryDuration(start, end) {
    const a = Date.parse(String(start || ""));
    const b = Date.parse(String(end || ""));
    if (!Number.isFinite(a)) return "—";
    const minutes = Math.max(0, Math.round(((Number.isFinite(b) ? b : Date.now()) - a) / 60000));
    return minutes >= 60 ? Math.floor(minutes / 60) + "h " + (minutes % 60) + "m" : minutes + " min";
  }
  function ensureDriverHistoryModal() {
    let modal = $("ashiana-driver-trip-history-modal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "ashiana-driver-trip-history-modal";
    modal.className = "driver-history-overlay";
    modal.innerHTML = '<section class="driver-history-sheet" role="dialog" aria-modal="true" aria-labelledby="driver-history-title"><header class="driver-history-header"><div><span>ASHIANA ATTENDANCE</span><h2 id="driver-history-title">Trip History</h2><p>Your recent pickup and drop trips</p></div><button type="button" class="driver-history-close" aria-label="Close trip history">×</button></header><div class="driver-history-toolbar"><span id="driver-history-count">Recent trips</span><button type="button" id="driver-history-refresh"><i data-lucide="refresh-cw"></i> Refresh</button></div><div id="driver-history-list" class="driver-history-list" aria-live="polite"><div class="driver-history-loading">Loading trip history…</div></div></section>';
    document.body.appendChild(modal);
    modal.addEventListener("click", (event) => { if (event.target === modal || event.target.closest(".driver-history-close")) modal.remove(); });
    modal.querySelector("#driver-history-refresh")?.addEventListener("click", loadDriverTripHistory);
    return modal;
  }
  async function loadDriverTripHistory() {
    const modal = ensureDriverHistoryModal();
    const list = modal.querySelector("#driver-history-list");
    const count = modal.querySelector("#driver-history-count");
    const refresh = modal.querySelector("#driver-history-refresh");
    if (list) list.innerHTML = '<div class="driver-history-loading"><span class="driver-history-spinner"></span>Loading your trips…</div>';
    if (refresh) refresh.disabled = true;
    try {
      const result = await invoke("driver-trip-history");
      const trips = Array.isArray(result.trips) ? result.trips : [];
      if (count) count.textContent = trips.length + (trips.length === 1 ? " trip" : " trips") + " · latest 50";
      if (!list) return;
      list.innerHTML = trips.length ? trips.map((trip) => {
        const pickup = String(trip.direction || "").toUpperCase() === "PICKUP";
        const completed = String(trip.status || "").toUpperCase() === "COMPLETED";
        const title = pickup ? "Pickup Trip" : "Drop Trip";
        const state = completed ? "Completed" : String(trip.status || "Active").toLowerCase() === "active" ? "Active" : String(trip.status || "Recorded");
        return '<article class="driver-history-item"><div class="driver-history-item-top"><span class="driver-history-direction"><i data-lucide="' + (pickup ? "sunrise" : "sunset") + '"></i>' + title + '</span><span class="driver-history-state ' + (completed ? "is-complete" : "is-active") + '">' + esc(state) + '</span></div><strong>' + esc(trip.route_name || "Route") + '</strong><div class="driver-history-meta"><span><i data-lucide="calendar"></i>' + esc(driverHistoryDate(trip.started_at || trip.service_date)) + '</span><span><i data-lucide="clock"></i>' + esc(driverHistoryDuration(trip.started_at, trip.ended_at)) + '</span></div><div class="driver-history-footer"><span>Vehicle: ' + esc(trip.vehicle_number || "—") + '</span><span>' + (trip.ended_at ? "Ended " + esc(driverHistoryDate(trip.ended_at)) : "In progress") + '</span></div></article>';
      }).join("") : '<div class="driver-history-empty"><i data-lucide="route"></i><strong>No trip history yet</strong><span>Your completed pickup and drop trips will appear here after you end a trip.</span></div>';
      if (window.lucide) window.lucide.createIcons({ root: modal });
    } catch (error) {
      if (count) count.textContent = "Could not load trips";
      if (list) list.innerHTML = '<div class="driver-history-empty is-error"><i data-lucide="alert-circle"></i><strong>Trip history unavailable</strong><span>' + esc(error?.message || "Please check your connection and try again.") + '</span><button type="button" id="driver-history-retry">Try again</button></div>';
      modal.querySelector("#driver-history-retry")?.addEventListener("click", loadDriverTripHistory);
      if (window.lucide) window.lucide.createIcons({ root: modal });
    } finally {
      if (refresh) refresh.disabled = false;
    }
  }
  window.openAshianaDriverTripHistory = function () {
    ensureDriverHistoryModal();
    loadDriverTripHistory();
  };

  window.setAshianaTransportStudentBoarding = async function (studentId, action) {
    const trip = driverContext?.active_trip;
    const student = (driverContext?.students || []).find((row) => String(row.id) === String(studentId));
    if (!trip?.id || !student || !["board", "deboard"].includes(action)) return;
    const host = $("staff-transport-students");
    const buttons = host ? [...host.querySelectorAll("button[data-driver-student-id]")].filter((button) => button.dataset.driverStudentId === String(studentId)) : [];
    buttons.forEach((button) => { button.disabled = true; button.classList.add("opacity-60", "pointer-events-none"); });
    try {
      const result = await invoke(action === "board" ? "student-board" : "student-deboard", { trip_id: trip.id, student_id: studentId });
      student.boarding = result.boarding || student.boarding;
      renderDriverContext(driverContext);
      window.showToast?.(action === "board" ? "Student marked on board." : "Student marked de-boarded.", "success");
    } catch (error) {
      buttons.forEach((button) => { button.disabled = false; button.classList.remove("opacity-60", "pointer-events-none"); });
      window.showToast?.(error?.message || "Student boarding status could not be saved.", "error");
    }
  };

  async function pushDriverLocation(location) {
    const trip = driverContext?.active_trip;
    if (!trip?.id || !location) return;
    const now = Date.now();
    if (now - lastDriverLocationAttemptAt < 10000) return;
    lastDriverLocationAttemptAt = now;
    try {
      await invoke("trip-location", {
        trip_id: trip.id,
        latitude: Number(location.latitude ?? location.coords?.latitude),
        longitude: Number(location.longitude ?? location.coords?.longitude),
        accuracy_m: Number(location.accuracy ?? location.coords?.accuracy),
        speed_kmh: (() => { const raw = location.speed ?? location.coords?.speed; const v = raw == null ? NaN : Number(raw); return Number.isFinite(v) && v >= 0 ? v * 3.6 : null; })(),
        heading_deg: (() => { const raw = location.heading ?? location.coords?.heading; const v = raw == null ? NaN : Number(raw); return Number.isFinite(v) && v >= 0 && v < 360 ? v : null; })(),
        captured_at: new Date(Number(location.time || location.timestamp || now)).toISOString(),
      });
      lastDriverLocationSentAt = now;
      const statusEl = $("staff-transport-location-status");
      if (statusEl) statusEl.textContent = "Location sent · " + formatWhen(new Date().toISOString());
    } catch (error) {
      setDriverMessage("Trip is active, but the latest GPS point could not be sent. Check mobile data and location permission. " + (error?.message || ""), true);
      if ($("staff-transport-location-status")) $("staff-transport-location-status").textContent = "Retrying location";
    }
  }

  async function startDriverLocationWatcher() {
    if (!driverLocationHandlerBound) {
      window.addEventListener("ashiana:transport-location", (event) => pushDriverLocation(event.detail));
      window.addEventListener("ashiana:transport-location-error", (event) => setDriverMessage(event.detail?.message || "Location update unavailable.", true));
      driverLocationHandlerBound = true;
    }
    if (window.AshianaNative?.isAndroid?.()) {
      await window.AshianaNative.startTransportLocationTracking();
      driverWatcherId = "native";
      if ($("staff-transport-location-status")) $("staff-transport-location-status").textContent = "Android background tracking active";
      return;
    }
    if (!navigator.geolocation) throw new Error("This browser does not provide GPS location.");
    if (driverWatcherId && driverWatcherId !== "native") navigator.geolocation.clearWatch(Number(driverWatcherId));
    driverWatcherId = navigator.geolocation.watchPosition((position) => pushDriverLocation(position), () => setDriverMessage("Location update unavailable. Keep this browser open and check GPS permission.", true), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    if ($("staff-transport-location-status")) $("staff-transport-location-status").textContent = "Browser tracking · keep this screen open";
  }

  async function stopDriverLocationWatcher() {
    if (driverWatcherId === "native") {
      try { await window.AshianaNative?.stopTransportLocationTracking?.(); } catch (error) { console.warn("Transport location tracker stop failed:", error?.message || error); }
    } else if (driverWatcherId && navigator.geolocation) navigator.geolocation.clearWatch(Number(driverWatcherId));
    driverWatcherId = null;
  }

  async function preflightDriverLocation() {
    if (window.AshianaNative?.isAndroid?.()) {
      await window.AshianaNative.prepareTransportLocationTracking?.();
      return await window.AshianaNative.getCurrentPosition();
    }
    if (!navigator.geolocation) throw new Error("Location services are not available in this browser.");
    return await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }));
  }

  window.startAshianaTransportTrip = async function (direction) {
    if (authUser()?.type !== "DRIVER" || !driverContext?.assignment || driverContext.active_trip) return;
    const button = $("staff-transport-start-actions");
    if (button) button.classList.add("opacity-60", "pointer-events-none");
    try {
      const initialLocation = await preflightDriverLocation();
      const started = await invoke("trip-start", { direction });
      driverContext.active_trip = started.trip;
      renderDriverContext(driverContext);
      try {
        await pushDriverLocation(initialLocation);
        await startDriverLocationWatcher();
        setDriverMessage("Trip started. Your live location is shared with families assigned to this route until you end the trip.");
      } catch (locationError) {
        await invoke("trip-end", { trip_id: started.trip.id });
        await stopDriverLocationWatcher();
        driverContext.active_trip = null;
        renderDriverContext(driverContext);
        throw locationError;
      }
    } catch (error) {
      setDriverMessage(error?.message || "The trip could not be started.", true);
      window.showToast?.("Trip could not be started: " + (error?.message || error), "error");
    } finally { if (button) button.classList.remove("opacity-60", "pointer-events-none"); }
  };

  window.endAshianaTransportTrip = async function () {
    const trip = driverContext?.active_trip;
    if (!trip?.id) return;
    if (!confirm("End this trip and stop sharing the vehicle location?")) return;
    try {
      await invoke("trip-end", { trip_id: trip.id });
      await stopDriverLocationWatcher();
      driverContext.active_trip = null;
      driverContext.location = null;
      renderDriverContext(driverContext);
      setDriverMessage("Trip ended. Location sharing has stopped.");
      window.showToast?.("Trip ended and location sharing stopped.", "success");
    } catch (error) { window.showToast?.("Trip could not be ended: " + (error?.message || error), "error"); }
  };

  window.initTransportDriverPortal = async function () {
    const user = authUser();
    if (user?.type !== "DRIVER") {
      const driverApp = isDriverApp() || document.documentElement?.getAttribute("data-ashiana-transport-app") === "true";
      window.resetTransportDriverPortal();
      if (driverApp && user && typeof window.handleLogout === "function") await window.handleLogout("The Driver app requires a transport-driver login.");
      return;
    }
    const driverId = String(user.driverRecord?.id || "");
    if (!driverId) {
      window.resetTransportDriverPortal();
      return;
    }
    document.documentElement.setAttribute("data-ashiana-native-role", "driver");
    document.documentElement.setAttribute("data-ashiana-driver-session", "active");
    if (driverUserId === driverId) return;
    driverUserId = driverId;
    const card = $("staff-transport-card");
    if (card && isDriverApp()) {
      card.classList.remove("hidden");
      if ($("staff-drawer-title")) $("staff-drawer-title").textContent = "Driver Menu";
      if ($("staff-drawer-role")) $("staff-drawer-role").textContent = "Transport Driver";
      if ($("staff-header-display-name")) $("staff-header-display-name").textContent = user.driverRecord?.driver_name || user.driverRecord?.name || "Driver";
      if ($("staff-transport-route")) $("staff-transport-route").textContent = "Checking driver access…";
      setDriverMessage("Checking your driver account and route assignment.");
    } else if (card) card.classList.add("hidden");
    try {
      const data = await invoke("driver-context");
      if (String(authUser()?.driverRecord?.id || "") !== driverId) return;
      renderDriverContext(data);
      if (data.active_trip) {
        try {
          const initialLocation = await preflightDriverLocation();
          await pushDriverLocation(initialLocation);
          await startDriverLocationWatcher();
        } catch (error) { setDriverMessage("An active trip was restored, but location tracking needs attention: " + (error?.message || error), true); }
      }
    } catch (error) {
      if (String(error?.message || "").includes("DRIVER_SESSION_EXPIRED")) {
        if (String(authUser()?.driverRecord?.id || "") === driverId && typeof window.handleLogout === "function") {
          await window.handleLogout("Your driver session expired. Sign in again with your Driver ID and PIN.");
        }
        return;
      }
      if (isDriverApp() && String(authUser()?.driverRecord?.id || "") === driverId) {
        if ($("staff-transport-route")) $("staff-transport-route").textContent = "Driver service unavailable";
        setDriverMessage("Could not verify driver access. Check the network and try signing in again.", true);
        return;
      }
      console.info("Transport driver panel is not available:", error?.message || error);
    }
  };
  window.resetTransportDriverPortal = function () {
    driverUserId = "";
    driverContext = null;
    const root = document.documentElement;
    root.removeAttribute("data-ashiana-driver-session");
    // Only clear the runtime route marker. Keep role markers baked into the
    // Staff, Admin, Student, or Driver APK so their login restrictions persist.
    if (root.dataset.ashianaRuntimeDriverRole === "true") {
      root.removeAttribute("data-ashiana-native-role");
      delete root.dataset.ashianaRuntimeDriverRole;
    }
    const card = $("staff-transport-card"); if (card) card.classList.add("hidden");
  };

  window.__ashianaRevokeTransportDriverSession = async function () {
    try { await invoke("driver-logout"); } catch (error) { console.warn("Driver session revoke failed:", error?.message || error); }
    try { localStorage.removeItem("aps_transport_driver_session_token_v1"); } catch (_) {}
    try { sessionStorage.removeItem("aps_transport_driver_session_token_v1"); } catch (_) {}
  };

  // A driver should finish an active trip before signing out, otherwise family
  // tracking would silently stop while the route still appears active.
  if (typeof window.handleLogout === "function") {
    const baseLogout = window.handleLogout;
    window.handleLogout = function (...args) {
      if (driverContext?.active_trip) {
        window.showToast?.("End your active transport trip before signing out so families are not shown an active bus without updates.", "error");
        return;
      }
      return baseLogout.apply(this, args);
    };
  }

  document.addEventListener("DOMContentLoaded", () => {
    if (authUser()?.type === "DRIVER") window.initTransportDriverPortal();
  }, { once: true });
  function indiaDateString(date=new Date()){return new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(date);}
  function ensureRoutePlaybackUi(){
    const modal=$("transport-admin-modal"),nav=modal?.querySelector("nav[aria-label='Transport management sections']"),host=modal?.querySelector(".min-h-0.flex-1.overflow-y-auto");
    if(!nav||!host)return;
    if(!nav.querySelector('[data-transport-tab="playback"]')){
      nav.classList.remove("grid-cols-4");nav.classList.add("grid-cols-5");
      const b=document.createElement("button");b.type="button";b.dataset.transportTab="playback";b.className="transport-admin-tab rounded-xl bg-slate-100 px-2 py-2.5 text-[10px] font-extrabold text-slate-600";b.textContent="Route Playback";
      b.addEventListener("click",()=>{window.setTransportAdminTab("playback");loadRoutePlayback();});nav.appendChild(b);
    }
    if(!$("transport-panel-playback")){
      const p=document.createElement("section");p.id="transport-panel-playback";p.dataset.transportPanel="playback";p.className="hidden space-y-3";
      p.innerHTML=`
      <div class="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm"><div class="flex flex-wrap items-center justify-between gap-2"><div><h3 class="font-extrabold text-slate-900">7-day GPS route history</h3><p class="mt-1 text-[10px] text-slate-500">Replay recorded driver GPS breadcrumbs with original timestamps.</p></div><span class="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-800">Last 7 days</span></div>
      <div class="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><label class="text-[10px] font-bold text-slate-600">Trip date<input id="transport-history-date" type="date" class="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs"></label><label class="text-[10px] font-bold text-slate-600">Vehicle<select id="transport-history-vehicle" class="mt-1 w-full rounded-xl border border-slate-300 p-2.5 text-xs"><option value="">All vehicles</option></select></label><button id="transport-history-search" type="button" class="self-end rounded-xl bg-emerald-800 px-4 py-2.5 text-xs font-extrabold text-white">Find trips</button></div><p id="transport-history-status" class="mt-2 text-[10px] text-slate-500" role="status">Choose a date to view recorded trips.</p></div>
      <div id="transport-history-trip-list" class="grid gap-2 md:grid-cols-2"></div>
      <section id="transport-history-player" class="hidden space-y-3 rounded-2xl border border-emerald-100 bg-white p-3 shadow-sm"><div class="flex flex-wrap items-start justify-between gap-2"><div><h3 id="transport-history-trip-title" class="font-extrabold text-slate-900">Route playback</h3><p id="transport-history-trip-meta" class="mt-1 text-[10px] text-slate-500"></p></div><span id="transport-history-trip-distance" class="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-slate-700"></span></div>
      <div id="transport-history-map" class="h-[330px] w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 sm:h-[430px]"></div>
      <div class="grid grid-cols-3 gap-2"><div class="rounded-xl bg-slate-50 p-2"><span class="block text-[9px] text-slate-500">Start</span><b id="transport-history-start" class="text-[10px]">—</b></div><div class="rounded-xl bg-slate-50 p-2"><span class="block text-[9px] text-slate-500">End</span><b id="transport-history-end" class="text-[10px]">—</b></div><div class="rounded-xl bg-slate-50 p-2"><span class="block text-[9px] text-slate-500">GPS points</span><b id="transport-history-points" class="text-[10px]">0</b></div></div>
      <div class="flex flex-wrap items-center gap-2"><button id="transport-play-toggle" type="button" class="rounded-lg bg-emerald-800 px-4 py-2 text-xs font-bold text-white">Play</button><button id="transport-play-stop" type="button" class="rounded-lg border px-3 py-2 text-xs font-bold">Restart</button><label class="ml-auto flex items-center gap-2 text-[10px] font-bold">Speed<select id="transport-play-speed" class="rounded-lg border bg-white px-2 py-2 text-xs"><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option></select></label></div>
      <input id="transport-play-timeline" type="range" min="0" max="0" value="0" step="1" class="w-full accent-emerald-700"><div class="flex justify-between text-[10px] text-slate-500"><span id="transport-play-current-time">—</span><span id="transport-play-total-time">—</span></div><p class="text-[9px] text-slate-500">Only recorded GPS points are shown. Gaps indicate missing GPS data; no locations are estimated.</p></section>`;
      host.appendChild(p);$("transport-history-date").value=indiaDateString();$("transport-history-date").min=indiaDateString(new Date(Date.now()-6*86400000));$("transport-history-date").max=indiaDateString();
      $("transport-history-search").addEventListener("click",loadRoutePlayback);$("transport-play-toggle").addEventListener("click",toggleRoutePlayback);$("transport-play-stop").addEventListener("click",resetRoutePlayback);
      $("transport-play-speed").addEventListener("change",e=>{routePlaybackState.speed=Number(e.target.value)||1;if(routePlaybackState.playing)startRoutePlaybackTimer();});
      $("transport-play-timeline").addEventListener("input",e=>setRoutePlaybackIndex(Number(e.target.value)));
    }
    const v=$("transport-history-vehicle"),selected=v.value;v.innerHTML='<option value="">All vehicles</option>'+(adminData.vehicles||[]).map(x=>'<option value="'+esc(x.id)+'">'+esc(x.registration_number)+(x.active?"":" · Inactive")+'</option>').join("");if([...v.options].some(o=>o.value===selected))v.value=selected;
  }
  async function loadRoutePlayback(){
    if(!isTransportAdmin()){
      const statusEl=$("transport-history-status");
      if(statusEl)statusEl.textContent="Transport Manager or Administrator access is required to view route history.";
      return;
    }
    const date=$("transport-history-date")?.value||indiaDateString(),vehicle=$("transport-history-vehicle")?.value||"",statusEl=$("transport-history-status"),list=$("transport-history-trip-list"),button=$("transport-history-search");
    stopRoutePlayback();$("transport-history-player")?.classList.add("hidden");
    if(date<indiaDateString(new Date(Date.now()-6*86400000))||date>indiaDateString()){statusEl.textContent="Select a date within the last seven days.";return;}
    button.disabled=true;statusEl.textContent="Loading GPS history…";list.innerHTML="";
    try{
      const r=await invoke("admin-route-history",{service_date:date,vehicle_id:vehicle||undefined});routePlaybackState.trips=r.trips||[];routePlaybackState.byTrip=new Map();
      (r.points||[]).forEach(p=>{const k=String(p.trip_id);if(!routePlaybackState.byTrip.has(k))routePlaybackState.byTrip.set(k,[]);routePlaybackState.byTrip.get(k).push(p);});
      if(!routePlaybackState.trips.length){statusEl.textContent="No trips found for this date and vehicle.";list.innerHTML='<p class="rounded-xl border border-dashed bg-white p-5 text-center text-xs text-slate-500">No recorded trips found.</p>';return;}
      statusEl.textContent=routePlaybackState.trips.length+" trip(s) · "+(r.points||[]).length+" recorded GPS point(s).";
      list.innerHTML=routePlaybackState.trips.map(t=>{const n=(routePlaybackState.byTrip.get(String(t.id))||[]).length;return '<article class="flex flex-col justify-between gap-3 rounded-xl border bg-white p-3 sm:flex-row sm:items-center"><div class="min-w-0"><b class="block text-xs text-slate-900">'+esc(t.route_name)+' · '+(t.direction==="PICKUP"?"Pickup":"Drop")+'</b><span class="mt-1 block text-[10px] text-slate-500">'+esc(t.vehicle_number)+' · '+esc(t.driver?.driver_name||"Driver")+'</span><span class="mt-1 block text-[10px] text-slate-500">'+esc(driverHistoryDate(t.started_at))+' · '+esc(t.status)+' · '+n+' GPS points</span></div>'+(n?'<button type="button" data-route-play-trip="'+esc(t.id)+'" class="shrink-0 rounded-lg bg-emerald-800 px-3 py-2 text-[10px] font-extrabold text-white">Replay route</button>':'<span class="rounded-lg bg-amber-50 px-3 py-2 text-[10px] font-bold text-amber-800">No GPS history</span>')+'</article>';}).join("");
      list.querySelectorAll("[data-route-play-trip]").forEach(b=>b.addEventListener("click",()=>selectRoutePlaybackTrip(b.dataset.routePlayTrip)));
    }catch(e){statusEl.textContent="GPS history could not be loaded: "+(e?.message||"Service unavailable.");list.innerHTML='<p class="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-800">Unable to load route history. Verify Transport Manager access and the transport service.</p>';}
    finally{button.disabled=false;}
  }
  function ensureLeaflet(){
    if(window.L)return Promise.resolve(window.L);if(routePlaybackState.leafletPromise)return routePlaybackState.leafletPromise;
    routePlaybackState.leafletPromise=new Promise((resolve,reject)=>{
      if(!document.querySelector("link[data-ashiana-leaflet]")){const l=document.createElement("link");l.rel="stylesheet";l.href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";l.dataset.ashianaLeaflet="1";document.head.appendChild(l);}
      const s=document.createElement("script");s.src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";s.async=true;s.onload=()=>window.L?resolve(window.L):reject(new Error("Map library did not initialize."));s.onerror=()=>reject(new Error("Map library could not load. Check internet connection."));document.head.appendChild(s);
    }).catch(e=>{routePlaybackState.leafletPromise=null;throw e;});return routePlaybackState.leafletPromise;
  }
  function routeDistanceKm(points){let d=0;for(let i=1;i<points.length;i++){const a=points[i-1],b=points[i],r=Math.PI/180,dl=(b.latitude-a.latitude)*r,dn=(b.longitude-a.longitude)*r,x=a.latitude*r,y=b.latitude*r,h=Math.sin(dl/2)**2+Math.cos(x)*Math.cos(y)*Math.sin(dn/2)**2;d+=6371*2*Math.atan2(Math.sqrt(h),Math.sqrt(1-h));}return d;}
  async function selectRoutePlaybackTrip(id){
    stopRoutePlayback();const t=routePlaybackState.trips.find(x=>String(x.id)===String(id)),points=routePlaybackState.byTrip.get(String(id))||[];if(!t||!points.length)return;
    routePlaybackState.points=points;routePlaybackState.index=0;$("transport-history-player").classList.remove("hidden");
    $("transport-history-trip-title").textContent=(t.route_name||"Route")+" · "+(t.direction==="PICKUP"?"Pickup":"Drop");
    $("transport-history-trip-meta").textContent=(t.vehicle_number||"Vehicle")+" · "+(t.driver?.driver_name||"Driver")+" · "+driverHistoryDate(t.started_at);
    $("transport-history-trip-distance").textContent=routeDistanceKm(points).toFixed(2)+" km estimated";
    $("transport-history-start").textContent=driverHistoryDate(points[0].captured_at);$("transport-history-end").textContent=driverHistoryDate(points[points.length-1].captured_at);$("transport-history-points").textContent=String(points.length);
    $("transport-play-timeline").max=String(points.length-1);$("transport-play-timeline").value="0";$("transport-play-speed").value=String(routePlaybackState.speed);setRoutePlaybackIndex(0);
    try{
      const L=await ensureLeaflet(),coords=points.map(p=>[Number(p.latitude),Number(p.longitude)]);
      if(!routePlaybackState.map){routePlaybackState.map=L.map("transport-history-map",{scrollWheelZoom:true}).setView(coords[0],14);L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'}).addTo(routePlaybackState.map);}
      routePlaybackState.layers.forEach(x=>routePlaybackState.map.removeLayer(x));routePlaybackState.layers=[];
      if(routePlaybackState.marker){routePlaybackState.map.removeLayer(routePlaybackState.marker);routePlaybackState.marker=null;}
      const line=L.polyline(coords,{color:"#059669",weight:5,opacity:.85}).addTo(routePlaybackState.map);routePlaybackState.layers.push(line);
      routePlaybackState.layers.push(L.circleMarker(coords[0],{radius:8,color:"#fff",weight:2,fillColor:"#16a34a",fillOpacity:1}).bindTooltip("Start · "+driverHistoryDate(points[0].captured_at)).addTo(routePlaybackState.map));
      routePlaybackState.layers.push(L.circleMarker(coords.at(-1),{radius:8,color:"#fff",weight:2,fillColor:"#dc2626",fillOpacity:1}).bindTooltip("End · "+driverHistoryDate(points.at(-1).captured_at)).addTo(routePlaybackState.map));
      const icon=L.divIcon({className:"ashiana-playback-bus",html:'<span style="font-size:25px;line-height:28px">🚌</span>',iconSize:[30,30],iconAnchor:[15,15]});
      routePlaybackState.marker=L.marker(coords[0],{icon,title:"Playback vehicle"}).addTo(routePlaybackState.map);routePlaybackState.map.fitBounds(line.getBounds(),{padding:[24,24]});setTimeout(()=>routePlaybackState.map?.invalidateSize(),120);
    }catch(e){$("transport-history-map").innerHTML='<div class="flex h-full items-center justify-center p-5 text-center text-xs text-rose-700">'+esc(e?.message||"Map unavailable.")+'</div>';}
    setRoutePlaybackIndex(0);
  }
  function setRoutePlaybackIndex(i){const p=routePlaybackState.points;if(!p.length)return;routePlaybackState.index=Math.max(0,Math.min(p.length-1,Math.round(i)));const x=p[routePlaybackState.index];$("transport-play-timeline").value=String(routePlaybackState.index);$("transport-play-current-time").textContent=driverHistoryDate(x.captured_at);$("transport-play-total-time").textContent=driverHistoryDate(p[p.length-1].captured_at);if(routePlaybackState.marker)routePlaybackState.marker.setLatLng([Number(x.latitude),Number(x.longitude)]);if(routePlaybackState.map)routePlaybackState.map.panTo([Number(x.latitude),Number(x.longitude)],{animate:true,duration:.2});if(routePlaybackState.index>=p.length-1&&routePlaybackState.playing)stopRoutePlayback();}
  function startRoutePlaybackTimer(){if(routePlaybackState.timer)clearInterval(routePlaybackState.timer);routePlaybackState.timer=setInterval(()=>{if(routePlaybackState.index>=routePlaybackState.points.length-1)return stopRoutePlayback();setRoutePlaybackIndex(routePlaybackState.index+1);},Math.max(40,300/routePlaybackState.speed));}
  function toggleRoutePlayback(){if(!routePlaybackState.points.length)return;if(routePlaybackState.playing)return stopRoutePlayback();if(routePlaybackState.index>=routePlaybackState.points.length-1)setRoutePlaybackIndex(0);routePlaybackState.playing=true;$("transport-play-toggle").textContent="Pause";startRoutePlaybackTimer();}
  function stopRoutePlayback(){if(routePlaybackState.timer)clearInterval(routePlaybackState.timer);routePlaybackState.timer=null;routePlaybackState.playing=false;if($("transport-play-toggle"))$("transport-play-toggle").textContent="Play";}
  function resetRoutePlayback(){stopRoutePlayback();setRoutePlaybackIndex(0);}
})();
