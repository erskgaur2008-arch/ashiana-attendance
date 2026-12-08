import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value: unknown, max = 160) => String(value ?? "").trim().slice(0, max);
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const escapeLike = (value: string) => value.replace(/[\\%_]/g, (c) => "\\" + c);

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

function fail(status: number, message: string): never { throw new HttpError(status, message); }
function requiredId(value: unknown, label: string) {
  const id = clean(value, 80);
  if (!uuidPattern.test(id)) fail(400, `INVALID_${label.toUpperCase().replace(/\s+/g, "_")}`);
  return id;
}
function validTime(value: unknown) {
  const time = clean(value, 8);
  return /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time) ? time : "";
}
async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function newDriverSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
function newTransportManagerSessionToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "METHOD_NOT_ALLOWED" }, 405);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "SERVER_CONFIGURATION_ERROR" }, 500);

  const db = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  try {
    const body = await req.json().catch(() => ({}));
    const action = clean(body?.action, 50);

    // Student family sessions are opaque custom tokens. Validate them with the
    // existing server-only RPC; never trust a student ID supplied by the client.
    if (action === "family-status") {
      const token = clean(body?.student_session_token, 256);
      if (!/^[a-f0-9]{64}$/i.test(token)) fail(401, "STUDENT_SESSION_REQUIRED");
      const { data: studentId, error: sessionError } = await db.rpc("student_session_student_id", { p_token: token });
      if (sessionError) {
        console.error("transport family session validation failed:", sessionError.message);
        fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
      }
      if (!studentId) fail(401, "STUDENT_SESSION_EXPIRED");
      return json({ success: true, ...(await familyStatus(db, String(studentId))) });
    }

    if (action === "transport-manager-login") {
      const managerCode = String(body?.manager_code ?? "").trim().toUpperCase();
      const pin = String(body?.pin ?? "").trim();
      if (managerCode.length > 30 || !/^TMA-[0-9]{5,}$/.test(managerCode) || !/^\d{6}$/.test(pin)) fail(401, "INVALID_TRANSPORT_MANAGER_CREDENTIALS");

      const forwardedIp = clean(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0], 80);
      if (forwardedIp) {
        const { data: ipLimit, error: ipLimitError } = await db.rpc("consume_student_login_attempt", {
          p_login_key: "ip:" + forwardedIp,
          p_max_attempts: 40,
          p_window_seconds: 600,
        });
        if (ipLimitError) {
          console.error("transport manager IP rate-limit check failed:", ipLimitError.message);
          fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
        }
        if (!ipLimit?.allowed) fail(429, "RATE_LIMIT");
      }

      const { data: limit, error: limitError } = await db.rpc("consume_student_login_attempt", {
        p_login_key: "transport-manager:" + managerCode,
        p_max_attempts: 5,
        p_window_seconds: 1800,
      });
      if (limitError) {
        console.error("transport manager login rate-limit check failed:", limitError.message);
        fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
      }
      if (!limit?.allowed) fail(429, "RATE_LIMIT");

      const { data: matches, error: verifyError } = await db.rpc("verify_transport_manager_login", {
        p_manager_code: managerCode,
        p_pin: pin,
      });
      if (verifyError) {
        console.error("transport manager credential check failed:", verifyError.message);
        fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
      }
      const matched = Array.isArray(matches) ? matches[0] : matches;
      if (!matched?.manager_id) fail(401, "INVALID_TRANSPORT_MANAGER_CREDENTIALS");
      await db.rpc("clear_student_login_attempt", { p_login_key: "transport-manager:" + managerCode });

      const token = newTransportManagerSessionToken();
      const tokenHash = await sha256Hex(token);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error: sessionError } = await db.from("transport_manager_sessions").insert({
        token_hash: tokenHash,
        manager_id: matched.manager_id,
        expires_at: expiresAt,
      });
      if (sessionError) {
        console.error("transport manager session creation failed:", sessionError.message);
        fail(500, "TRANSPORT_MANAGER_SESSION_CREATE_FAILED");
      }
      return json({
        success: true,
        transport_manager_session_token: token,
        expires_at: expiresAt,
        manager: { id: matched.manager_id, manager_code: matched.manager_code, manager_name: matched.manager_name },
      });
    }

    if (action === "transport-manager-session") {
      const manager = await findTransportManagerBySessionToken(db, body?.transport_manager_session_token);
      if (!manager) fail(401, "TRANSPORT_MANAGER_SESSION_EXPIRED");
      return json({ success: true, manager: { id: manager.id, manager_code: manager.manager_code, manager_name: manager.manager_name } });
    }

    if (action === "transport-manager-logout") {
      const token = clean(body?.transport_manager_session_token, 256);
      if (!/^[a-f0-9]{64}$/i.test(token)) return json({ success: true });
      const tokenHash = await sha256Hex(token);
      const { error } = await db.from("transport_manager_sessions").update({ revoked_at: new Date().toISOString() })
        .eq("token_hash", tokenHash).is("revoked_at", null);
      if (error) throw error;
      return json({ success: true });
    }

    if (action === "driver-login") {
      const driverCode = clean(body?.driver_code, 30).toUpperCase();
      const pin = clean(body?.pin, 4);
      if (!/^[A-Z0-9_-]{2,30}$/.test(driverCode) || !/^\d{4}$/.test(pin)) fail(401, "INVALID_DRIVER_CREDENTIALS");

      const forwardedIp = clean(req.headers.get("cf-connecting-ip") || req.headers.get("x-forwarded-for")?.split(",")[0], 80);
      if (forwardedIp) {
        const { data: ipLimit, error: ipLimitError } = await db.rpc("consume_student_login_attempt", {
          p_login_key: "ip:" + forwardedIp,
          p_max_attempts: 40,
          p_window_seconds: 600,
        });
        if (ipLimitError) {
          console.error("transport driver IP rate-limit check failed:", ipLimitError.message);
          fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
        }
        if (!ipLimit?.allowed) fail(429, "RATE_LIMIT");
      }

      const { data: limit, error: limitError } = await db.rpc("consume_student_login_attempt", {
        p_login_key: "driver:" + driverCode,
        p_max_attempts: 5,
        p_window_seconds: 1800,
      });
      if (limitError) {
        console.error("transport driver login rate-limit check failed:", limitError.message);
        fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
      }
      if (!limit?.allowed) fail(429, "RATE_LIMIT");

      const { data: matches, error: verifyError } = await db.rpc("verify_transport_driver_login", {
        p_driver_code: driverCode,
        p_pin: pin,
      });
      if (verifyError) {
        console.error("transport driver credential check failed:", verifyError.message);
        fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
      }
      const matched = Array.isArray(matches) ? matches[0] : matches;
      if (!matched?.driver_id) fail(401, "INVALID_DRIVER_CREDENTIALS");
      await db.rpc("clear_student_login_attempt", { p_login_key: "driver:" + driverCode });

      const token = newDriverSessionToken();
      const tokenHash = await sha256Hex(token);
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      const { error: sessionError } = await db.from("transport_driver_sessions").insert({
        token_hash: tokenHash,
        driver_id: matched.driver_id,
        expires_at: expiresAt,
      });
      if (sessionError) {
        console.error("transport driver session creation failed:", sessionError.message);
        fail(500, "DRIVER_SESSION_CREATE_FAILED");
      }
      return json({
        success: true,
        driver_session_token: token,
        expires_at: expiresAt,
        driver: { id: matched.driver_id, driver_code: matched.driver_code, driver_name: matched.driver_name, phone: matched.phone || "" },
      });
    }

    if (action === "driver-session") {
      const driver = await findDriverBySessionToken(db, body?.driver_session_token);
      if (!driver) fail(401, "DRIVER_SESSION_EXPIRED");
      return json({ success: true, driver: { id: driver.id, driver_code: driver.driver_code, driver_name: driver.driver_name, phone: driver.phone || "" } });
    }

    if (action === "driver-profile-upload-url") {
      const authenticatedDriver = await findDriverBySessionToken(db, body?.driver_session_token);
      if (!authenticatedDriver) fail(401, "DRIVER_SESSION_EXPIRED");
      const mime = clean(body?.content_type, 80).toLowerCase();
      const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as Record<string, string>)[mime];
      const size = Number(body?.size || 0);
      if (!extension || !Number.isFinite(size) || size < 1 || size > 5 * 1024 * 1024) fail(400, "INVALID_PROFILE_PHOTO");
      const path = authenticatedDriver.id + "/" + crypto.randomUUID() + "." + extension;
      const { data, error } = await db.storage.from("driver-photos").createSignedUploadUrl(path);
      if (error || !data?.token) {
        console.error("driver profile upload URL failed:", error?.message || "missing token");
        fail(500, "PROFILE_PHOTO_UPLOAD_URL_FAILED");
      }
      return json({ success: true, path, token: data.token });
    }

    if (action === "driver-profile-save") {
      const authenticatedDriver = await findDriverBySessionToken(db, body?.driver_session_token);
      if (!authenticatedDriver) fail(401, "DRIVER_SESSION_EXPIRED");
      const driverName = clean(body?.driver_name, 120);
      const phone = clean(body?.phone, 20).replace(/[^0-9+() -]/g, "");
      const photoPath = clean(body?.photo_path, 220);
      if (driverName.length < 2) fail(400, "DRIVER_NAME_REQUIRED");
      if (photoPath && !photoPath.startsWith(authenticatedDriver.id + "/")) fail(403, "INVALID_PROFILE_PHOTO_PATH");
      if (photoPath) {
        const { data: objects, error: objectError } = await db.storage.from("driver-photos").list(authenticatedDriver.id, { search: photoPath.split("/").pop(), limit: 10 });
        if (objectError || !(objects || []).some((item: any) => item.name === photoPath.split("/").pop())) fail(400, "PROFILE_PHOTO_NOT_FOUND");
      }
      const values: Record<string, unknown> = { driver_name: driverName, phone: phone || null, updated_at: new Date().toISOString() };
      if (photoPath) values.photo_path = photoPath;
      const { data, error } = await db.from("transport_drivers").update(values).eq("id", authenticatedDriver.id).eq("active", true)
        .select("id,driver_code,driver_name,phone,photo_path").maybeSingle();
      if (error) throw error;
      if (!data) fail(404, "TRANSPORT_DRIVER_NOT_FOUND");
      return json({ success: true, driver: data });
    }

    if (action === "driver-logout") {
      const token = clean(body?.driver_session_token, 256);
      if (!/^[a-f0-9]{64}$/i.test(token)) return json({ success: true });
      const tokenHash = await sha256Hex(token);
      const { error } = await db.from("transport_driver_sessions").update({ revoked_at: new Date().toISOString() }).eq("token_hash", tokenHash).is("revoked_at", null);
      if (error) throw error;
      return json({ success: true });
    }

    const bearer = req.headers.get("Authorization") || "";
    const accessToken = bearer.startsWith("Bearer ") ? bearer.slice(7).trim() : "";
    const driverActions = new Set(["driver-context", "driver-profile-upload-url", "driver-profile-save", "driver-trip-history", "trip-start", "trip-location", "trip-end", "student-board", "student-deboard"]);
    const driver = driverActions.has(action) ? await findDriverBySessionToken(db, body?.driver_session_token) : null;
    const transportManagerActions = new Set(["admin-overview", "admin-live", "admin-route-history", "vehicle-save", "route-save", "stop-save", "driver-save", "driver-assign", "driver-status", "student-search", "student-assign", "student-unassign"]);
    const transportManager = transportManagerActions.has(action)
      ? await findTransportManagerBySessionToken(db, body?.transport_manager_session_token)
      : null;
    if (transportManagerActions.has(action) && !transportManager && !accessToken) fail(401, "TRANSPORT_MANAGER_SESSION_EXPIRED");
    if (!accessToken && !driverActions.has(action) && !transportManager) fail(401, "AUTHENTICATION_REQUIRED");
    if (driverActions.has(action) && !driver) fail(401, "DRIVER_SESSION_EXPIRED");
    const { data: authData, error: authError } = !driverActions.has(action) && !transportManager && accessToken
      ? await db.auth.getUser(accessToken)
      : { data: null, error: null };
    const user = authData?.user;
    const email = clean(user?.email, 200).toLowerCase();
    if (!driverActions.has(action) && !transportManager && accessToken && (authError || !user?.id || !email)) {
      if (transportManagerActions.has(action)) fail(401, "TRANSPORT_MANAGER_SESSION_EXPIRED");
      fail(401, "AUTHENTICATION_REQUIRED");
    }

    const adminLookup = email
      ? await db.from("admin_users").select("email").ilike("email", escapeLike(email)).eq("active", true).maybeSingle()
      : { data: null, error: null };
    const adminRow = adminLookup.data;
    const adminLookupError = adminLookup.error;
    if (adminLookupError) {
      console.error("transport admin authorization lookup failed:", adminLookupError.message);
      fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
    }
    const isAdmin = Boolean(adminRow);

    const needAdmin = () => { if (!isAdmin) fail(403, "ADMINISTRATOR_ACCESS_REQUIRED"); };
    const needTransportAdmin = () => { if (!isAdmin && !transportManager) fail(403, "TRANSPORT_MANAGER_ACCESS_REQUIRED"); };
    const needDriver = () => { if (!driver) fail(403, "ACTIVE_TRANSPORT_DRIVER_REQUIRED"); return driver; };

    if (action === "transport-manager-list") {
      needAdmin();
      const { data, error } = await db.from("transport_manager_accounts")
        .select("id,manager_code,manager_name,active,created_at,pin_hash").order("created_at", { ascending: false });
      if (error) throw error;
      return json({ success: true, managers: (data || []).map(({ pin_hash, ...manager }: any) => ({ ...manager, has_pin: Boolean(pin_hash) })) });
    }

    if (action === "transport-manager-save") {
      needAdmin();
      const id = body?.id ? requiredId(body.id, "transport manager id") : null;
      const managerName = clean(body?.manager_name, 120);
      const pin = String(body?.pin ?? "").trim();
      if (managerName.length < 2) fail(400, "TRANSPORT_MANAGER_NAME_REQUIRED");
      if (pin && !/^\d{6}$/.test(pin)) fail(400, "TRANSPORT_MANAGER_PIN_MUST_BE_6_DIGITS");
      if (!id && !/^\d{6}$/.test(pin)) fail(400, "TRANSPORT_MANAGER_PIN_REQUIRED");

      const result = id
        ? await db.from("transport_manager_accounts").update({ manager_name: managerName, updated_at: new Date().toISOString() })
          .eq("id", id).select("id,manager_code,manager_name,active").maybeSingle()
        : await db.from("transport_manager_accounts").insert({ manager_name: managerName, active: true })
          .select("id,manager_code,manager_name,active").single();
      if (result.error) throw result.error;
      if (!result.data?.id) fail(404, "TRANSPORT_MANAGER_NOT_FOUND");

      if (pin) {
        const { data: pinSaved, error: pinError } = await db.rpc("set_transport_manager_pin", { p_manager_id: result.data.id, p_pin: pin });
        if (pinError) {
          console.error("transport manager PIN update failed:", pinError.message);
          fail(500, "TRANSPORT_MANAGER_PIN_SAVE_FAILED");
        }
        if (!pinSaved) fail(400, "TRANSPORT_MANAGER_PIN_SAVE_FAILED");
        const { error: sessionError } = await db.from("transport_manager_sessions").update({ revoked_at: new Date().toISOString() })
          .eq("manager_id", result.data.id).is("revoked_at", null);
        if (sessionError) throw sessionError;
      }
      return json({ success: true, id: result.data.id, manager_code: result.data.manager_code, manager_name: result.data.manager_name });
    }

    if (action === "transport-manager-status") {
      needAdmin();
      const id = requiredId(body?.id, "transport manager id");
      const active = body?.active === true;
      const { data, error } = await db.from("transport_manager_accounts").update({ active, updated_at: new Date().toISOString() })
        .eq("id", id).select("id").maybeSingle();
      if (error) throw error;
      if (!data) fail(404, "TRANSPORT_MANAGER_NOT_FOUND");
      if (!active) {
        const { error: sessionError } = await db.from("transport_manager_sessions").update({ revoked_at: new Date().toISOString() })
          .eq("manager_id", id).is("revoked_at", null);
        if (sessionError) throw sessionError;
      }
      return json({ success: true });
    }

    if (action === "admin-overview") {
      needTransportAdmin();
      return json({ success: true, ...(await adminOverview(db)) });
    }

    if (action === "admin-live") {
      needTransportAdmin();
      return json({ success: true, ...(await adminLive(db)) });
    }
    if (action === "admin-route-history") {
      needTransportAdmin();
      const serviceDate = clean(body?.service_date, 10);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) || !Number.isFinite(Date.parse(serviceDate + "T00:00:00Z"))) fail(400, "INVALID_HISTORY_DATE");
      const vehicleId = body?.vehicle_id ? requiredId(body.vehicle_id, "vehicle id") : "";
      const todayIndia = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      const todayStart = Date.parse(todayIndia + "T00:00:00+05:30");
      const requestedStart = Date.parse(serviceDate + "T00:00:00+05:30");
      if (requestedStart < todayStart - 6 * 86400000 || requestedStart > todayStart) fail(400, "HISTORY_DATE_OUT_OF_RANGE");
      let tripsQuery = db.from("transport_trips").select("id,driver_id,vehicle_id,route_id,direction,status,service_date,started_at,ended_at")
        .eq("service_date", serviceDate).order("started_at", { ascending: false }).limit(100);
      if (vehicleId) tripsQuery = tripsQuery.eq("vehicle_id", vehicleId);
      const { data: trips, error: tripsError } = await tripsQuery;
      if (tripsError) throw tripsError;
      const rows = trips || [];
      if (!rows.length) return json({ success: true, trips: [], points: [] });
      const tripIds = rows.map((row: any) => row.id);
      const [routesResult, vehiclesResult, driversResult] = await Promise.all([
        db.from("transport_routes").select("id,route_name").in("id", [...new Set(rows.map((row: any) => row.route_id))]),
        db.from("transport_vehicles").select("id,registration_number").in("id", [...new Set(rows.map((row: any) => row.vehicle_id))]),
        db.from("transport_drivers").select("id,driver_name,driver_code").in("id", [...new Set(rows.map((row: any) => row.driver_id))]),
      ]);
      const metadataFailure = [routesResult, vehiclesResult, driversResult].find((result: any) => result.error);
      if (metadataFailure?.error) throw metadataFailure.error;
      const pointRows: any[] = [];
      for (let offset = 0; offset < 12000; offset += 1000) {
        const page = await db.from("transport_route_history")
          .select("id,trip_id,latitude,longitude,accuracy_m,speed_kmh,heading_deg,captured_at")
          .in("trip_id", tripIds).order("captured_at", { ascending: true }).order("id", { ascending: true }).range(offset, offset + 999);
        if (page.error) throw page.error;
        pointRows.push(...(page.data || []));
        if (!page.data || page.data.length < 1000) break;
      }
      const routes = new Map((routesResult.data || []).map((row: any) => [row.id, row.route_name]));
      const vehicles = new Map((vehiclesResult.data || []).map((row: any) => [row.id, row.registration_number]));
      const drivers = new Map((driversResult.data || []).map((row: any) => [row.id, row]));
      return json({ success: true, trips: rows.map((row: any) => ({
        ...row, route_name: routes.get(row.route_id) || "Route",
        vehicle_number: vehicles.get(row.vehicle_id) || "Vehicle", driver: drivers.get(row.driver_id) || null,
      })), points: pointRows });
    }

    if (action === "student-search") {
      needTransportAdmin();
      const query = clean(body?.query, 80).replace(/[^\p{L}\p{N}\s.'-]/gu, " ").replace(/\s+/g, " ").trim();
      if (query.length < 2) return json({ success: true, students: [] });
      const pattern = `%${escapeLike(query)}%`;
      const filters = ["student_name", "enroll_no", "class_name", "section"].map((column) => `${column}.ilike.${pattern}`).join(",");
      const { data, error } = await db.from("student_roster")
        .select("id,enroll_no,student_name,class_name,section")
        .eq("school_code", "ashiana").eq("status", "ACTIVE")
        .or(filters).order("student_name").limit(50);
      if (error) {
        console.error("transport student search failed:", error.message);
        fail(503, "STUDENT_SEARCH_UNAVAILABLE");
      }
      return json({ success: true, students: data || [] });
    }

    if (action === "vehicle-save") {
      needTransportAdmin();
      const id = body?.id ? requiredId(body.id, "vehicle id") : null;
      const registration = clean(body?.registration_number, 24).toUpperCase();
      const vehicleType = clean(body?.vehicle_type || "School Bus", 60);
      const capacity = Number(body?.capacity ?? 0);
      if (registration.length < 2 || !Number.isInteger(capacity) || capacity < 0 || capacity > 300) {
        fail(400, "INVALID_VEHICLE_DETAILS");
      }
      const values = { registration_number: registration, vehicle_type: vehicleType || "School Bus", capacity, active: body?.active !== false, updated_at: new Date().toISOString() };
      if (values.active === false && id) {
        const [busyTrip, assignedDriver] = await Promise.all([
          db.from("transport_trips").select("id").eq("vehicle_id", id).eq("status", "ACTIVE").maybeSingle(),
          db.from("transport_driver_assignments").select("driver_id").eq("vehicle_id", id).eq("active", true).limit(1),
        ]);
        if (busyTrip.error) throw busyTrip.error;
        if (assignedDriver.error) throw assignedDriver.error;
        if (busyTrip.data || assignedDriver.data?.length) fail(409, "UNASSIGN_VEHICLE_BEFORE_DEACTIVATING");
      }
      const query = id
        ? await db.from("transport_vehicles").update(values).eq("id", id).select("id").maybeSingle()
        : await db.from("transport_vehicles").insert(values).select("id").single();
      if (query.error) {
        if (query.error.code === "23505") fail(409, "VEHICLE_REGISTRATION_ALREADY_EXISTS");
        console.error("transport vehicle save failed:", query.error.message);
        fail(500, "VEHICLE_SAVE_FAILED");
      }
      if (!query.data?.id) fail(404, "VEHICLE_NOT_FOUND");
      return json({ success: true, id: query.data.id });
    }

    if (action === "route-save") {
      needTransportAdmin();
      const id = body?.id ? requiredId(body.id, "route id") : null;
      const routeName = clean(body?.route_name, 120);
      const notes = clean(body?.notes, 500) || null;
      if (routeName.length < 2) fail(400, "ROUTE_NAME_REQUIRED");
      const values = { route_name: routeName, notes, active: body?.active !== false, updated_at: new Date().toISOString() };
      if (values.active === false && id) {
        const [busyTrip, assignedDriver, assignedStudent] = await Promise.all([
          db.from("transport_trips").select("id").eq("route_id", id).eq("status", "ACTIVE").maybeSingle(),
          db.from("transport_driver_assignments").select("driver_id").eq("route_id", id).eq("active", true).limit(1),
          db.from("student_transport_assignments").select("student_id").eq("route_id", id).eq("active", true).limit(1),
        ]);
        if (busyTrip.error) throw busyTrip.error;
        if (assignedDriver.error) throw assignedDriver.error;
        if (assignedStudent.error) throw assignedStudent.error;
        if (busyTrip.data || assignedDriver.data?.length || assignedStudent.data?.length) fail(409, "UNASSIGN_ROUTE_BEFORE_DEACTIVATING");
      }
      const query = id
        ? await db.from("transport_routes").update(values).eq("id", id).select("id").maybeSingle()
        : await db.from("transport_routes").insert(values).select("id").single();
      if (query.error) {
        if (query.error.code === "23505") fail(409, "ROUTE_NAME_ALREADY_EXISTS");
        console.error("transport route save failed:", query.error.message);
        fail(500, "ROUTE_SAVE_FAILED");
      }
      if (!query.data?.id) fail(404, "ROUTE_NOT_FOUND");
      return json({ success: true, id: query.data.id });
    }

    if (action === "stop-save") {
      needTransportAdmin();
      const id = body?.id ? requiredId(body.id, "stop id") : null;
      const routeId = requiredId(body?.route_id, "route id");
      const stopName = clean(body?.stop_name, 160);
      const stopOrder = Number(body?.stop_order);
      const pickupTime = validTime(body?.pickup_time);
      const dropTime = validTime(body?.drop_time);
      if (stopName.length < 2 || !Number.isInteger(stopOrder) || stopOrder < 1 || stopOrder > 500 || !pickupTime || !dropTime) {
        fail(400, "INVALID_STOP_DETAILS");
      }
      const route = await db.from("transport_routes").select("id,active").eq("id", routeId).maybeSingle();
      if (route.error) throw route.error;
      if (!route.data?.active) fail(404, "ACTIVE_ROUTE_NOT_FOUND");
      const values = { route_id: routeId, stop_name: stopName, stop_order: stopOrder, pickup_time: pickupTime, drop_time: dropTime, active: body?.active !== false };
      if (values.active === false && id) {
        const assigned = await db.from("student_transport_assignments").select("student_id").eq("stop_id", id).eq("active", true).limit(1);
        if (assigned.error) throw assigned.error;
        if (assigned.data?.length) fail(409, "REASSIGN_STUDENTS_BEFORE_DEACTIVATING_STOP");
      }
      const query = id
        ? await db.from("transport_route_stops").update(values).eq("id", id).eq("route_id", routeId).select("id").maybeSingle()
        : await db.from("transport_route_stops").insert(values).select("id").single();
      if (query.error) {
        if (query.error.code === "23505") fail(409, "STOP_ORDER_ALREADY_EXISTS");
        console.error("transport stop save failed:", query.error.message);
        fail(500, "STOP_SAVE_FAILED");
      }
      if (!query.data?.id) fail(404, "STOP_NOT_FOUND");
      return json({ success: true, id: query.data.id });
    }

    if (action === "driver-save") {
      needTransportAdmin();
      const id = body?.id ? requiredId(body.id, "driver id") : null;
      const driverName = clean(body?.driver_name, 120);
      const driverCode = clean(body?.driver_code, 30).toUpperCase();
      const phone = clean(body?.phone, 20).replace(/[^0-9+() -]/g, "");
      const pin = clean(body?.pin, 4);
      if (driverName.length < 2) fail(400, "DRIVER_NAME_REQUIRED");
      if (driverCode && !/^[A-Z0-9_-]{2,30}$/.test(driverCode)) fail(400, "INVALID_DRIVER_ID");
      if (pin && !/^\d{4}$/.test(pin)) fail(400, "DRIVER_PIN_MUST_BE_4_DIGITS");
      if (!id && !/^\d{4}$/.test(pin)) fail(400, "DRIVER_PIN_REQUIRED");

      const values: Record<string, unknown> = {
        driver_name: driverName,
        phone: phone || null,
        updated_at: new Date().toISOString(),
      };
      if (driverCode) values.driver_code = driverCode;
      const result = id
        ? await db.from("transport_drivers").update(values).eq("id", id).select("id,driver_code").maybeSingle()
        : await db.from("transport_drivers").insert({ ...values, active: true }).select("id,driver_code").single();
      if (result.error) {
        if (result.error.code === "23505") fail(409, "DRIVER_ID_ALREADY_EXISTS");
        console.error("transport driver save failed:", result.error.message);
        fail(500, "DRIVER_SAVE_FAILED");
      }
      if (!result.data?.id) fail(404, "TRANSPORT_DRIVER_NOT_FOUND");

      if (pin) {
        const { data: pinSaved, error: pinError } = await db.rpc("set_transport_driver_pin", { p_driver_id: result.data.id, p_pin: pin });
        if (pinError) {
          console.error("transport driver PIN update failed:", pinError.message);
          fail(500, "DRIVER_PIN_SAVE_FAILED");
        }
        if (!pinSaved) fail(400, "DRIVER_PIN_SAVE_FAILED");
        const { error: sessionError } = await db.from("transport_driver_sessions")
          .update({ revoked_at: new Date().toISOString() }).eq("driver_id", result.data.id).is("revoked_at", null);
        if (sessionError) throw sessionError;
      }
      return json({ success: true, id: result.data.id, driver_code: result.data.driver_code });
    }

    if (action === "driver-assign") {
      needTransportAdmin();
      const driverId = requiredId(body?.driver_id, "driver id");
      const active = body?.active !== false;
      const { data: driverRow, error: driverError } = await db.from("transport_drivers")
        .select("id,active").eq("id", driverId).maybeSingle();
      if (driverError) throw driverError;
      if (!driverRow?.active) fail(404, "TRANSPORT_DRIVER_NOT_FOUND");
      if (!active) {
        const busy = await db.from("transport_trips").select("id").eq("driver_id", driverRow.id).eq("status", "ACTIVE").maybeSingle();
        if (busy.error) throw busy.error;
        if (busy.data) fail(409, "END_ACTIVE_TRIP_BEFORE_UNASSIGNING_DRIVER");
        const { error } = await db.from("transport_driver_assignments").update({ active: false, updated_at: new Date().toISOString() }).eq("driver_id", driverRow.id);
        if (error) throw error;
        return json({ success: true });
      }
      const activeTrip = await db.from("transport_trips").select("id")
        .eq("driver_id", driverRow.id).eq("status", "ACTIVE").maybeSingle();
      if (activeTrip.error) throw activeTrip.error;
      if (activeTrip.data) fail(409, "END_ACTIVE_TRIP_BEFORE_REASSIGNING_DRIVER");
      const vehicleId = requiredId(body?.vehicle_id, "vehicle id");
      const routeId = requiredId(body?.route_id, "route id");
      const [vehicle, route, stops] = await Promise.all([
        db.from("transport_vehicles").select("id,active").eq("id", vehicleId).maybeSingle(),
        db.from("transport_routes").select("id,active").eq("id", routeId).maybeSingle(),
        db.from("transport_route_stops").select("id").eq("route_id", routeId).eq("active", true).limit(1),
      ]);
      if (vehicle.error) throw vehicle.error;
      if (route.error) throw route.error;
      if (stops.error) throw stops.error;
      if (!vehicle.data?.active) fail(404, "ACTIVE_VEHICLE_NOT_FOUND");
      if (!route.data?.active || !stops.data?.length) fail(409, "ROUTE_NEEDS_AN_ACTIVE_STOP");
      const { error } = await db.from("transport_driver_assignments").upsert({ driver_id: driverRow.id, vehicle_id: vehicleId, route_id: routeId, active: true, updated_at: new Date().toISOString() }, { onConflict: "driver_id" });
      if (error) {
        if (error.code === "23505") fail(409, "VEHICLE_OR_ROUTE_ALREADY_ASSIGNED");
        console.error("transport driver assignment failed:", error.message);
        fail(500, "DRIVER_ASSIGNMENT_FAILED");
      }
      return json({ success: true });
    }

    if (action === "driver-status") {
      needTransportAdmin();
      const driverId = requiredId(body?.driver_id, "driver id");
      const active = body?.active === true;
      const { data: driverRow, error: driverError } = await db.from("transport_drivers")
        .select("id").eq("id", driverId).maybeSingle();
      if (driverError) throw driverError;
      if (!driverRow) fail(404, "TRANSPORT_DRIVER_NOT_FOUND");
      if (!active) {
        const busy = await db.from("transport_trips").select("id").eq("driver_id", driverRow.id).eq("status", "ACTIVE").maybeSingle();
        if (busy.error) throw busy.error;
        if (busy.data) fail(409, "END_ACTIVE_TRIP_BEFORE_DISABLING_DRIVER");
      }
      const { error: driverUpdateError } = await db.from("transport_drivers")
        .update({ active, updated_at: new Date().toISOString() }).eq("id", driverRow.id);
      if (driverUpdateError) throw driverUpdateError;
      if (!active) {
        const [{ error: assignmentUpdateError }, { error: sessionError }] = await Promise.all([
          db.from("transport_driver_assignments").update({ active: false, updated_at: new Date().toISOString() }).eq("driver_id", driverRow.id),
          db.from("transport_driver_sessions").update({ revoked_at: new Date().toISOString() }).eq("driver_id", driverRow.id).is("revoked_at", null),
        ]);
        if (assignmentUpdateError) throw assignmentUpdateError;
        if (sessionError) throw sessionError;
      }
      return json({ success: true });
    }

    if (action === "student-assign") {
      needTransportAdmin();
      const studentId = requiredId(body?.student_id, "student id");
      const routeId = requiredId(body?.route_id, "route id");
      const stopId = requiredId(body?.stop_id, "stop id");
      const [student, route, stop] = await Promise.all([
        db.from("student_roster").select("id,status").eq("id", studentId).eq("school_code", "ashiana").maybeSingle(),
        db.from("transport_routes").select("id,active").eq("id", routeId).maybeSingle(),
        db.from("transport_route_stops").select("id,route_id,active").eq("id", stopId).eq("route_id", routeId).maybeSingle(),
      ]);
      if (student.error) throw student.error;
      if (route.error) throw route.error;
      if (stop.error) throw stop.error;
      if (!student.data || student.data.status !== "ACTIVE") fail(404, "ACTIVE_STUDENT_NOT_FOUND");
      if (!route.data?.active || !stop.data?.active) fail(404, "ACTIVE_ROUTE_STOP_NOT_FOUND");

      const pickupPoint = optionalStopCoordinates(body?.pickup_latitude, body?.pickup_longitude, "PICKUP");
      const dropPoint = optionalStopCoordinates(body?.drop_latitude, body?.drop_longitude, "DROP");
      const pickupManual = clean(body?.pickup_address, 500).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      const dropManual = clean(body?.drop_address, 500).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
      const { data: previous, error: previousError } = await db.from("student_transport_assignments")
        .select("route_id,stop_id,pickup_address,pickup_latitude,pickup_longitude,drop_address,drop_latitude,drop_longitude")
        .eq("student_id", studentId).maybeSingle();
      if (previousError) throw previousError;
      const sameStop = previous?.route_id === routeId && previous?.stop_id === stopId;
      const assignment: Record<string, unknown> = {
        student_id: studentId, route_id: routeId, stop_id: stopId, active: true, updated_at: new Date().toISOString(),
        pickup_address: pickupManual || (pickupPoint ? null : sameStop ? previous?.pickup_address || null : null),
        pickup_latitude: pickupPoint?.latitude ?? (sameStop && !pickupManual ? previous?.pickup_latitude ?? null : null),
        pickup_longitude: pickupPoint?.longitude ?? (sameStop && !pickupManual ? previous?.pickup_longitude ?? null : null),
        drop_address: dropManual || (dropPoint ? null : sameStop ? previous?.drop_address || null : null),
        drop_latitude: dropPoint?.latitude ?? (sameStop && !dropManual ? previous?.drop_latitude ?? null : null),
        drop_longitude: dropPoint?.longitude ?? (sameStop && !dropManual ? previous?.drop_longitude ?? null : null),
      };
      const { error } = await db.from("student_transport_assignments").upsert(assignment, { onConflict: "student_id" });
      if (error) { console.error("transport student assignment failed:", error.message); fail(500, "STUDENT_ASSIGNMENT_FAILED"); }

      // Reverse geocode only coordinates explicitly submitted with an active student assignment.
      const apiKey = clean(Deno.env.get("GEOAPIFY_API_KEY"), 256);
      const [pickupResolvedAddress, dropResolvedAddress] = await Promise.all([
        pickupPoint && !pickupManual && apiKey ? reverseGeocodeAssignedStudentStop(pickupPoint.latitude, pickupPoint.longitude, apiKey) : Promise.resolve(""),
        dropPoint && !dropManual && apiKey ? reverseGeocodeAssignedStudentStop(dropPoint.latitude, dropPoint.longitude, apiKey) : Promise.resolve(""),
      ]);
      const addressUpdates: Record<string, string> = {};
      if (pickupResolvedAddress) addressUpdates.pickup_address = pickupResolvedAddress;
      if (dropResolvedAddress) addressUpdates.drop_address = dropResolvedAddress;
      let pickupAddressResolved = Boolean(pickupManual), dropAddressResolved = Boolean(dropManual);
      if (Object.keys(addressUpdates).length) {
        const { error: addressError } = await db.from("student_transport_assignments").update(addressUpdates).eq("student_id", studentId);
        if (addressError) console.warn("student stop address save failed:", addressError.message);
        else {
          pickupAddressResolved = pickupAddressResolved || Boolean(pickupResolvedAddress);
          dropAddressResolved = dropAddressResolved || Boolean(dropResolvedAddress);
        }
      }
      return json({ success: true, address_lookup_enabled: Boolean(apiKey), pickup_address_resolved: pickupAddressResolved, drop_address_resolved: dropAddressResolved });
    }

    if (action === "student-unassign") {
      needTransportAdmin();
      const studentId = requiredId(body?.student_id, "student id");
      const { error } = await db.from("student_transport_assignments").update({ active: false, updated_at: new Date().toISOString() }).eq("student_id", studentId);
      if (error) { console.error("transport student unassign failed:", error.message); fail(500, "STUDENT_UNASSIGN_FAILED"); }
      return json({ success: true });
    }

    if (action === "driver-trip-history") {
      const authenticatedDriver = needDriver();
      const { data: trips, error } = await db.from("transport_trips")
        .select("id,direction,status,service_date,started_at,ended_at,route_id,vehicle_id")
        .eq("driver_id", authenticatedDriver.id)
        .order("started_at", { ascending: false })
        .limit(50);
      if (error) throw error;
      const rows = trips || [];
      const routeIds = [...new Set(rows.map((row: any) => row.route_id).filter(Boolean))];
      const vehicleIds = [...new Set(rows.map((row: any) => row.vehicle_id).filter(Boolean))];
      let routeNames = new Map<string, string>();
      let vehicleNumbers = new Map<string, string>();
      if (routeIds.length) {
        const { data, error: routeError } = await db.from("transport_routes").select("id,route_name").in("id", routeIds);
        if (routeError) throw routeError;
        routeNames = new Map((data || []).map((row: any) => [row.id, row.route_name]));
      }
      if (vehicleIds.length) {
        const { data, error: vehicleError } = await db.from("transport_vehicles").select("id,registration_number").in("id", vehicleIds);
        if (vehicleError) throw vehicleError;
        vehicleNumbers = new Map((data || []).map((row: any) => [row.id, row.registration_number]));
      }
      return json({ success: true, trips: rows.map((row: any) => ({
        ...row,
        route_name: routeNames.get(row.route_id) || "Route",
        vehicle_number: vehicleNumbers.get(row.vehicle_id) || "Vehicle",
      })) });
    }
    if (action === "driver-context") {
      const authenticatedDriver = needDriver();
      return json({ success: true, ...(await driverContext(db, authenticatedDriver)) });
    }

    if (action === "student-board" || action === "student-deboard") {
      const authenticatedDriver = needDriver();
      const tripId = requiredId(body?.trip_id, "trip id");
      const studentId = requiredId(body?.student_id, "student id");
      const boarding = await updateTripStudentBoarding(db, authenticatedDriver, tripId, studentId, action === "student-board" ? "board" : "deboard");
      return json({ success: true, boarding });
    }

    if (action === "trip-start") {
      const authenticatedDriver = needDriver();
      const direction = clean(body?.direction, 12).toUpperCase();
      if (direction !== "PICKUP" && direction !== "DROP") fail(400, "INVALID_TRIP_DIRECTION");
      const { data: assignment, error: assignmentError } = await db.from("transport_driver_assignments")
        .select("vehicle_id,route_id,active").eq("driver_id", authenticatedDriver.id).eq("active", true).maybeSingle();
      if (assignmentError) throw assignmentError;
      if (!assignment) fail(409, "DRIVER_HAS_NO_ACTIVE_ROUTE_ASSIGNMENT");
      const existing = await db.from("transport_trips").select("id").eq("driver_id", authenticatedDriver.id).eq("status", "ACTIVE").maybeSingle();
      if (existing.error) throw existing.error;
      if (existing.data) fail(409, "DRIVER_ALREADY_HAS_ACTIVE_TRIP");
      const { data: trip, error } = await db.from("transport_trips").insert({
        driver_id: authenticatedDriver.id,
        vehicle_id: assignment.vehicle_id,
        route_id: assignment.route_id,
        direction,
        status: "ACTIVE",
      }).select("id,direction,started_at,service_date").single();
      if (error) {
        if (error.code === "23505") fail(409, "VEHICLE_OR_DRIVER_ALREADY_HAS_ACTIVE_TRIP");
        console.error("transport trip start failed:", error.message);
        fail(500, "TRIP_START_FAILED");
      }
      return json({ success: true, trip });
    }

    if (action === "trip-location") {
      const authenticatedDriver = needDriver();
      const tripId = requiredId(body?.trip_id, "trip id");
      const latitude = Number(body?.latitude);
      const longitude = Number(body?.longitude);
      const accuracy = Number(body?.accuracy_m);
      const speed = body?.speed_kmh == null ? null : Number(body.speed_kmh);
      const heading = body?.heading_deg == null ? null : Number(body.heading_deg);
      const capturedMs = Date.parse(String(body?.captured_at || ""));
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
          !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 5000 ||
          (speed !== null && (!Number.isFinite(speed) || speed < 0 || speed > 250)) ||
          (heading !== null && (!Number.isFinite(heading) || heading < 0 || heading >= 360)) ||
          !Number.isFinite(capturedMs) || Math.abs(Date.now() - capturedMs) > 120000) {
        fail(400, "INVALID_LOCATION");
      }
      const trip = await db.from("transport_trips").select("id,driver_id,vehicle_id,route_id")
        .eq("id", tripId).eq("driver_id", authenticatedDriver.id).eq("status", "ACTIVE").maybeSingle();
      if (trip.error) throw trip.error;
      if (!trip.data) fail(403, "ACTIVE_DRIVER_TRIP_REQUIRED");
      const capturedAt = new Date(capturedMs).toISOString();
      const { error: historyError } = await db.from("transport_route_history").upsert({
        trip_id: tripId, driver_id: trip.data.driver_id, vehicle_id: trip.data.vehicle_id, route_id: trip.data.route_id,
        latitude, longitude, accuracy_m: accuracy, speed_kmh: speed, heading_deg: heading, captured_at: capturedAt,
      }, { onConflict: "trip_id,captured_at", ignoreDuplicates: true });
      if (historyError) { console.error("transport route history insert failed:", historyError.message); fail(500, "ROUTE_HISTORY_SAVE_FAILED"); }
      const { error } = await db.from("transport_live_locations").upsert({
        trip_id: tripId, latitude, longitude, accuracy_m: accuracy, captured_at: capturedAt, updated_at: new Date().toISOString(),
      }, { onConflict: "trip_id" });
      if (error) { console.error("transport location update failed:", error.message); fail(500, "LOCATION_UPDATE_FAILED"); }
      return json({ success: true, captured_at: new Date(capturedMs).toISOString() });
    }

    if (action === "trip-end") {
      const authenticatedDriver = needDriver();
      const tripId = requiredId(body?.trip_id, "trip id");
      const { data: trip, error } = await db.from("transport_trips").update({ status: "COMPLETED", ended_at: new Date().toISOString() })
        .eq("id", tripId).eq("driver_id", authenticatedDriver.id).eq("status", "ACTIVE").select("id").maybeSingle();
      if (error) throw error;
      if (!trip) fail(404, "ACTIVE_TRIP_NOT_FOUND");
      const { error: locationError } = await db.from("transport_live_locations").delete().eq("trip_id", tripId);
      if (locationError) console.error("transport location cleanup failed:", locationError.message);
      return json({ success: true });
    }

    fail(400, "UNKNOWN_ACTION");
  } catch (error) {
    if (error instanceof HttpError) return json({ success: false, error: error.message }, error.status);
    console.error("transport-tracking error:", error instanceof Error ? error.message : String(error));
    return json({ success: false, error: "TRANSPORT_SERVICE_UNAVAILABLE" }, 500);
  }
});

function optionalStopCoordinates(latitudeValue: unknown, longitudeValue: unknown, label: "PICKUP" | "DROP") {
  const latitudeText = String(latitudeValue ?? "").trim();
  const longitudeText = String(longitudeValue ?? "").trim();
  if (!latitudeText && !longitudeText) return null;
  const latitude = Number(latitudeText), longitude = Number(longitudeText);
  if (!latitudeText || !longitudeText || !Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    fail(400, `INVALID_${label}_COORDINATES`);
  }
  return { latitude, longitude };
}

async function reverseGeocodeAssignedStudentStop(latitude: number, longitude: number, apiKey: string) {
  try {
    const params = new URLSearchParams({ lat: String(latitude), lon: String(longitude), format: "json", lang: "en", limit: "1", apiKey });
    const response = await fetch("https://api.geoapify.com/v1/geocode/reverse?" + params.toString(), {
      headers: { Accept: "application/json" }, signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) { console.warn("student stop address lookup returned HTTP", response.status); return ""; }
    const payload = await response.json();
    const properties = payload?.features?.[0]?.properties;
    return clean(properties?.formatted || [properties?.address_line1, properties?.address_line2].filter(Boolean).join(", "), 500)
      .replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  } catch (error) {
    console.warn("student stop address lookup unavailable:", error instanceof Error ? error.name : "unknown error");
    return "";
  }
}

async function findDriverBySessionToken(db: any, value: unknown) {
  const token = clean(value, 256);
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const { data: session, error: sessionError } = await db.from("transport_driver_sessions")
    .select("driver_id,expires_at,revoked_at").eq("token_hash", tokenHash).maybeSingle();
  if (sessionError) {
    console.error("transport driver session lookup failed:", sessionError.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  if (!session || session.revoked_at || Date.parse(session.expires_at) <= Date.now()) return null;
  const { data: driver, error } = await db.from("transport_drivers")
    .select("id,driver_code,driver_name,phone,photo_path,active").eq("id", session.driver_id).eq("active", true).maybeSingle();
  if (error) {
    console.error("transport driver lookup failed:", error.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  return driver || null;
}

async function findTransportManagerBySessionToken(db: any, value: unknown) {
  const token = clean(value, 256);
  if (!/^[a-f0-9]{64}$/i.test(token)) return null;
  const tokenHash = await sha256Hex(token);
  const { data: session, error: sessionError } = await db.from("transport_manager_sessions")
    .select("manager_id,expires_at,revoked_at").eq("token_hash", tokenHash).maybeSingle();
  if (sessionError) {
    console.error("transport manager session lookup failed:", sessionError.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  if (!session || session.revoked_at || Date.parse(session.expires_at) <= Date.now()) return null;
  const { data: manager, error } = await db.from("transport_manager_accounts")
    .select("id,manager_code,manager_name,active").eq("id", session.manager_id).eq("active", true).maybeSingle();
  if (error) {
    console.error("transport manager lookup failed:", error.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  return manager || null;
}

async function driverContext(db: any, driver: any) {
  const [assignmentResult, tripResult] = await Promise.all([
    db.from("transport_driver_assignments").select("driver_id,vehicle_id,route_id,active")
      .eq("driver_id", driver.id).eq("active", true).maybeSingle(),
    db.from("transport_trips").select("id,direction,status,started_at,service_date,vehicle_id,route_id")
      .eq("driver_id", driver.id).eq("status", "ACTIVE").maybeSingle(),
  ]);
  if (assignmentResult.error) throw assignmentResult.error;
  if (tripResult.error) throw tripResult.error;
  const assignment = assignmentResult.data;
  const trip = tripResult.data;
  let vehicle = null, route = null, stops: any[] = [], students: any[] = [], location = null;
  if (assignment) {
    const [vehicleResult, routeResult, stopsResult, studentAssignmentsResult] = await Promise.all([
      db.from("transport_vehicles").select("id,registration_number,vehicle_type,capacity,active").eq("id", assignment.vehicle_id).maybeSingle(),
      db.from("transport_routes").select("id,route_name,notes,active").eq("id", assignment.route_id).maybeSingle(),
      db.from("transport_route_stops").select("id,route_id,stop_order,stop_name,pickup_time,drop_time,active")
        .eq("route_id", assignment.route_id).eq("active", true).order("stop_order"),
      db.from("student_transport_assignments").select("student_id,stop_id,pickup_address,pickup_latitude,pickup_longitude,drop_address,drop_latitude,drop_longitude")
        .eq("route_id", assignment.route_id).eq("active", true),
    ]);
    if (vehicleResult.error) throw vehicleResult.error;
    if (routeResult.error) throw routeResult.error;
    if (stopsResult.error) throw stopsResult.error;
    if (studentAssignmentsResult.error) throw studentAssignmentsResult.error;
    vehicle = vehicleResult.data;
    route = routeResult.data;
    stops = stopsResult.data || [];
    const studentAssignments = studentAssignmentsResult.data || [];
    const studentIds = [...new Set(studentAssignments.map((row: any) => row.student_id).filter(Boolean))];
    if (studentIds.length) {
      const queries = [db.from("student_roster").select("id,enroll_no,student_name,class_name,section,photo_path")
        .in("id", studentIds).eq("school_code", "ashiana").eq("status", "ACTIVE")];
      if (trip) queries.push(db.from("transport_trip_student_boarding")
        .select("student_id,boarded_at,deboarded_at").eq("trip_id", trip.id).in("student_id", studentIds));
      const [studentsResult, boardingResult] = await Promise.all(queries);
      if (studentsResult.error) throw studentsResult.error;
      if (boardingResult?.error) throw boardingResult.error;
      const stopById = new Map(stops.map((stop: any) => [stop.id, stop]));
      const assignmentByStudent = new Map(studentAssignments.map((row: any) => [row.student_id, row]));
      const boardingByStudent = new Map((boardingResult?.data || []).map((row: any) => [row.student_id, row]));
      students = await Promise.all((studentsResult.data || []).map(async (student: any) => {
        const studentAssignment = assignmentByStudent.get(student.id);
        let photoUrl = "";
        if (student.photo_path) {
          const { data: photoData, error: photoError } = await db.storage.from("student-photos").createSignedUrl(student.photo_path, 3600);
          if (photoError) console.warn("Driver student photo URL unavailable:", photoError.message);
          else photoUrl = photoData?.signedUrl || "";
        }
        return { id: student.id, enroll_no: student.enroll_no, student_name: student.student_name, class_name: student.class_name, section: student.section, photo_url: photoUrl, stop: stopById.get(studentAssignment?.stop_id) || null, pickup_address: studentAssignment?.pickup_address || "", pickup_latitude: studentAssignment?.pickup_latitude ?? null, pickup_longitude: studentAssignment?.pickup_longitude ?? null, drop_address: studentAssignment?.drop_address || "", drop_latitude: studentAssignment?.drop_latitude ?? null, drop_longitude: studentAssignment?.drop_longitude ?? null, boarding: boardingByStudent.get(student.id) || null };
      }));
      students.sort((a: any, b: any) => String(a.stop?.stop_order || 9999).localeCompare(String(b.stop?.stop_order || 9999), undefined, { numeric: true }) || String(a.student_name).localeCompare(String(b.student_name)));
    }
  }
  if (trip) {
    const { data, error } = await db.from("transport_live_locations").select("latitude,longitude,accuracy_m,captured_at,updated_at")
      .eq("trip_id", trip.id).maybeSingle();
    if (error) throw error;
    location = data || null;
  }
  return { driver: { id: driver.id, driver_code: driver.driver_code, name: driver.driver_name || "Driver", phone: driver.phone || "", photo_path: driver.photo_path || "", photo_url: await signedDriverPhotoUrl(db, driver.photo_path) }, assignment: assignment ? { ...assignment, vehicle, route } : null, stops, students, active_trip: trip || null, location };
}

async function updateTripStudentBoarding(db: any, driver: any, tripId: string, studentId: string, action: "board" | "deboard") {
  const tripResult = await db.from("transport_trips").select("id,route_id")
    .eq("id", tripId).eq("driver_id", driver.id).eq("status", "ACTIVE").maybeSingle();
  if (tripResult.error) throw tripResult.error;
  const trip = tripResult.data;
  if (!trip) fail(403, "ACTIVE_DRIVER_TRIP_REQUIRED");

  const [assignmentResult, studentResult] = await Promise.all([
    db.from("student_transport_assignments").select("student_id")
      .eq("student_id", studentId).eq("route_id", trip.route_id).eq("active", true).maybeSingle(),
    db.from("student_roster").select("id")
      .eq("id", studentId).eq("school_code", "ashiana").eq("status", "ACTIVE").maybeSingle(),
  ]);
  if (assignmentResult.error) throw assignmentResult.error;
  if (studentResult.error) throw studentResult.error;
  if (!assignmentResult.data || !studentResult.data) fail(404, "ACTIVE_ROUTE_STUDENT_NOT_FOUND");

  const currentResult = await db.from("transport_trip_student_boarding")
    .select("trip_id,student_id,driver_id,boarded_at,deboarded_at,updated_at")
    .eq("trip_id", tripId).eq("student_id", studentId).maybeSingle();
  if (currentResult.error) throw currentResult.error;
  const current = currentResult.data;
  if (action === "board") {
    if (current?.boarded_at) return current;
    const now = new Date().toISOString();
    const { data, error } = await db.from("transport_trip_student_boarding").insert({
      trip_id: tripId, student_id: studentId, driver_id: driver.id, boarded_at: now, updated_at: now,
    }).select("trip_id,student_id,driver_id,boarded_at,deboarded_at,updated_at").maybeSingle();
    if (!error) return data;
    if (error.code === "23505") {
      const duplicate = await db.from("transport_trip_student_boarding")
        .select("trip_id,student_id,driver_id,boarded_at,deboarded_at,updated_at")
        .eq("trip_id", tripId).eq("student_id", studentId).maybeSingle();
      if (duplicate.error) throw duplicate.error;
      if (duplicate.data?.boarded_at) return duplicate.data;
    }
    console.error("transport student board failed:", error.message);
    fail(500, "STUDENT_BOARD_FAILED");
  }

  if (!current?.boarded_at) fail(409, "STUDENT_NOT_BOARDED_YET");
  if (current.deboarded_at) return current;
  const now = new Date().toISOString();
  const { data, error } = await db.from("transport_trip_student_boarding")
    .update({ deboarded_at: now, updated_at: now })
    .eq("trip_id", tripId).eq("student_id", studentId).eq("driver_id", driver.id)
    .is("deboarded_at", null)
    .select("trip_id,student_id,driver_id,boarded_at,deboarded_at,updated_at").maybeSingle();
  if (error) {
    console.error("transport student de-board failed:", error.message);
    fail(500, "STUDENT_DEBOARD_FAILED");
  }
  if (data) return data;
  const duplicate = await db.from("transport_trip_student_boarding")
    .select("trip_id,student_id,driver_id,boarded_at,deboarded_at,updated_at")
    .eq("trip_id", tripId).eq("student_id", studentId).maybeSingle();
  if (duplicate.error) throw duplicate.error;
  if (duplicate.data?.deboarded_at) return duplicate.data;
  fail(409, "STUDENT_DEBOARD_FAILED");
}

async function signedDriverPhotoUrl(db: any, path: unknown) {
  const safePath = clean(path, 220);
  if (!safePath) return "";
  const { data, error } = await db.storage.from("driver-photos").createSignedUrl(safePath, 3600);
  if (error) { console.warn("Driver profile photo URL unavailable:", error.message); return ""; }
  return data?.signedUrl || "";
}

async function familyStatus(db: any, studentId: string) {
  const { data: assignment, error: assignmentError } = await db.from("student_transport_assignments")
    .select("student_id,route_id,stop_id,active,pickup_address,pickup_latitude,pickup_longitude,drop_address,drop_latitude,drop_longitude")
    .eq("student_id", studentId).eq("active", true).maybeSingle();
  if (assignmentError) throw assignmentError;
  if (!assignment) return { assigned: false, active_trip: null, location: null };

  const [routeResult, stopResult, stopsResult, vehicleAssignments] = await Promise.all([
    db.from("transport_routes").select("id,route_name,active").eq("id", assignment.route_id).eq("active", true).maybeSingle(),
    db.from("transport_route_stops").select("id,stop_name,stop_order,pickup_time,drop_time,active")
      .eq("id", assignment.stop_id).eq("route_id", assignment.route_id).eq("active", true).maybeSingle(),
    db.from("transport_route_stops").select("id,stop_name,stop_order,pickup_time,drop_time")
      .eq("route_id", assignment.route_id).eq("active", true).order("stop_order"),
    db.from("transport_driver_assignments").select("driver_id,vehicle_id,route_id")
      .eq("route_id", assignment.route_id).eq("active", true).limit(1).maybeSingle(),
  ]);
  if (routeResult.error) throw routeResult.error;
  if (stopResult.error) throw stopResult.error;
  if (stopsResult.error) throw stopsResult.error;
  if (vehicleAssignments.error) throw vehicleAssignments.error;
  if (!routeResult.data || !stopResult.data) return { assigned: false, active_trip: null, location: null };

  const driverAssignment = vehicleAssignments.data;
  let vehicle = null, trip = null, location = null, driverName = "", driverProfile: any = null;
  if (driverAssignment) {
    const [vehicleResult, tripResult, driverResult] = await Promise.all([
      db.from("transport_vehicles").select("id,registration_number,vehicle_type,active").eq("id", driverAssignment.vehicle_id).eq("active", true).maybeSingle(),
      db.from("transport_trips").select("id,direction,status,started_at,service_date,vehicle_id")
        .eq("route_id", assignment.route_id).eq("driver_id", driverAssignment.driver_id).eq("status", "ACTIVE").maybeSingle(),
      db.from("transport_drivers").select("id,driver_name,phone,photo_path").eq("id", driverAssignment.driver_id).eq("active", true).maybeSingle(),
    ]);
    if (vehicleResult.error) throw vehicleResult.error;
    if (tripResult.error) throw tripResult.error;
    if (driverResult.error) throw driverResult.error;
    vehicle = vehicleResult.data;
    trip = tripResult.data;
    driverName = driverResult.data?.driver_name || "";
    driverProfile = driverResult.data || null;
    if (trip) {
      const { data, error } = await db.from("transport_live_locations")
        .select("latitude,longitude,accuracy_m,captured_at,updated_at").eq("trip_id", trip.id).maybeSingle();
      if (error) throw error;
      location = data || null;
    }
  }
  const staleAfterMs = 90_000;
  const live = Boolean(location?.captured_at && Date.now() - Date.parse(location.captured_at) <= staleAfterMs);
  const target = trip?.direction === "DROP"
    ? { address: assignment.drop_address, latitude: assignment.drop_latitude, longitude: assignment.drop_longitude }
    : { address: assignment.pickup_address, latitude: assignment.pickup_latitude, longitude: assignment.pickup_longitude };
  let eta: any = null;
  if (trip && live && Number.isFinite(Number(target.latitude)) && Number.isFinite(Number(target.longitude))) {
    try {
      const routeUrl = "https://router.project-osrm.org/route/v1/driving/" +
        Number(location.longitude) + "," + Number(location.latitude) + ";" +
        Number(target.longitude) + "," + Number(target.latitude) + "?overview=false&steps=false";
      const response = await fetch(routeUrl, { signal: AbortSignal.timeout(4500) });
      if (response.ok) {
        const routeData = await response.json();
        const best = routeData?.routes?.[0];
        if (best && Number.isFinite(best.duration) && Number.isFinite(best.distance)) {
          eta = { seconds: Math.max(0, Math.round(best.duration)), distance_m: Math.max(0, Math.round(best.distance)), calculated_at: new Date().toISOString(), source: "road_route" };
        }
      }
    } catch (error) {
      console.warn("student transport road ETA unavailable:", error instanceof Error ? error.message : "routing unavailable");
    }
  }
  const indiaDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const { data: todayTrips, error: todayTripsError } = await db.from("transport_trips")
    .select("id,direction,status,started_at,ended_at,service_date")
    .eq("route_id", assignment.route_id).eq("service_date", indiaDate)
    .in("direction", ["PICKUP", "DROP"]).order("started_at", { ascending: false }).limit(12);
  if (todayTripsError) throw todayTripsError;
  const todayTripRows = todayTrips || [];
  const { data: eventRows, error: eventRowsError } = todayTripRows.length
    ? await db.from("transport_trip_student_boarding").select("trip_id,boarded_at,deboarded_at")
        .eq("student_id", studentId).in("trip_id", todayTripRows.map((row: any) => row.id))
    : { data: [], error: null };
  if (eventRowsError) throw eventRowsError;
  const eventByTrip = new Map((eventRows || []).map((row: any) => [row.trip_id, row]));
  const pickupTrip = todayTripRows.find((row: any) => row.direction === "PICKUP" && eventByTrip.has(row.id));
  const dropTrip = todayTripRows.find((row: any) => row.direction === "DROP" && eventByTrip.has(row.id));
  const pickupEvent = pickupTrip ? eventByTrip.get(pickupTrip.id) : null;
  const dropEvent = dropTrip ? eventByTrip.get(dropTrip.id) : null;
  const studentEvent = {
    actual_pickup_at: pickupEvent?.boarded_at || null,
    actual_drop_at: dropEvent?.deboarded_at || null,
    pickup_trip_status: pickupTrip?.status || null,
    drop_trip_status: dropTrip?.status || null,
  };
  return {
    assigned: true,
    assignment,
    route: routeResult.data,
    stop: stopResult.data,
    stops: stopsResult.data || [],
    pickup: { address: assignment.pickup_address || "", latitude: assignment.pickup_latitude, longitude: assignment.pickup_longitude },
    drop: { address: assignment.drop_address || "", latitude: assignment.drop_latitude, longitude: assignment.drop_longitude },
    eta,
    student_event: studentEvent,
    vehicle,
    driver_name: driverName,
    driver: driverProfile ? { name: driverProfile.driver_name || "Driver", phone: driverProfile.phone || "", photo_url: await signedDriverPhotoUrl(db, driverProfile.photo_path) } : null,
    active_trip: trip,
    location: location ? { ...location, live } : null,
  };
}

async function adminOverview(db: any) {
  const [vehiclesResult, routesResult, stopsResult, driversResult, driverAssignmentsResult, studentAssignmentsResult, tripsResult, locationsResult] = await Promise.all([
    db.from("transport_vehicles").select("*").order("registration_number"),
    db.from("transport_routes").select("*").order("route_name"),
    db.from("transport_route_stops").select("*").order("route_id").order("stop_order"),
    db.from("transport_drivers").select("id,driver_code,driver_name,phone,active,created_at,updated_at,pin_hash").order("created_at", { ascending: false }),
    db.from("transport_driver_assignments").select("*").eq("active", true),
    db.from("student_transport_assignments")
      .select("*,student:student_roster(id,enroll_no,student_name,class_name,section,status)")
      .eq("active", true),
    db.from("transport_trips").select("*").eq("status", "ACTIVE").order("started_at", { ascending: false }),
    db.from("transport_live_locations").select("*"),
  ]);
  const results = [vehiclesResult, routesResult, stopsResult, driversResult, driverAssignmentsResult, studentAssignmentsResult, tripsResult, locationsResult];
  const failed = results.find((result: any) => result.error);
  if (failed?.error) {
    console.error("transport admin overview query failed:", failed.error.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  const assignments = studentAssignmentsResult.data || [];
  const driverRows = driversResult.data || [];
  const assignmentByDriver = new Map((driverAssignmentsResult.data || []).map((row: any) => [row.driver_id, row]));
  const routesById = new Map((routesResult.data || []).map((row: any) => [row.id, row]));
  const stopsById = new Map((stopsResult.data || []).map((row: any) => [row.id, row]));
  const vehiclesById = new Map((vehiclesResult.data || []).map((row: any) => [row.id, row]));
  const driverById = new Map(driverRows.map((row: any) => [row.id, row]));
  const locationsByTrip = new Map((locationsResult.data || []).map((row: any) => [row.trip_id, row]));
  return {
    vehicles: vehiclesResult.data || [],
    routes: (routesResult.data || []).map((route: any) => ({ ...route, stops: (stopsResult.data || []).filter((stop: any) => stop.route_id === route.id) })),
    drivers: driverRows.map((driver: any) => {
      const { pin_hash: pinHash, ...profile } = driver;
      return { ...profile, has_pin: Boolean(pinHash), assignment: assignmentByDriver.get(driver.id) || null };
    }),
    students: [],
    student_assignments: assignments.map((row: any) => ({ ...row, student: row.student || null, route: routesById.get(row.route_id) || null, stop: stopsById.get(row.stop_id) || null })),
    active_trips: (tripsResult.data || []).map((trip: any) => {
      const driver = driverById.get(trip.driver_id);
      return {
        ...trip,
        driver: driver ? { name: driver.driver_name, driver_code: driver.driver_code } : null,
        vehicle: vehiclesById.get(trip.vehicle_id) || null,
        route: routesById.get(trip.route_id) || null,
        location: locationsByTrip.get(trip.id) || null,
      };
    }),
  };
}

async function adminLive(db: any) {
  const [tripsResult, locationsResult] = await Promise.all([
    db.from("transport_trips")
      .select("id,driver_id,vehicle_id,route_id,direction,status,service_date,started_at")
      .eq("status", "ACTIVE").order("started_at", { ascending: false }),
    db.from("transport_live_locations")
      .select("trip_id,latitude,longitude,accuracy_m,captured_at,updated_at"),
  ]);
  if (tripsResult.error || locationsResult.error) {
    console.error("transport live refresh failed:", tripsResult.error?.message || locationsResult.error?.message);
    fail(503, "TRANSPORT_LIVE_UNAVAILABLE");
  }
  const locationsByTrip = new Map((locationsResult.data || []).map((row: any) => [row.trip_id, row]));
  return {
    active_trips: tripsResult.data || [],
    locations: (tripsResult.data || []).map((trip: any) => locationsByTrip.get(trip.id)).filter(Boolean),
  };
}
