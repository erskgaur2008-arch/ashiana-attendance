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
function requiredStaffId(value: unknown) {
  const id = clean(value, 80);
  if (!id) fail(400, "INVALID_STAFF_ID");
  return id;
}
function validTime(value: unknown) {
  const time = clean(value, 8);
  return /^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(time) ? time : "";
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

    const bearer = req.headers.get("Authorization") || "";
    const accessToken = bearer.startsWith("Bearer ") ? bearer.slice(7).trim() : "";
    if (!accessToken) fail(401, "AUTHENTICATION_REQUIRED");
    const { data: authData, error: authError } = await db.auth.getUser(accessToken);
    const user = authData?.user;
    const email = clean(user?.email, 200).toLowerCase();
    if (authError || !user?.id || !email) fail(401, "AUTHENTICATION_REQUIRED");

    const { data: adminRow, error: adminLookupError } = await db.from("admin_users")
      .select("email").ilike("email", escapeLike(email)).eq("active", true).maybeSingle();
    if (adminLookupError) {
      console.error("transport admin authorization lookup failed:", adminLookupError.message);
      fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
    }
    const isAdmin = Boolean(adminRow);

    const driver = isAdmin ? null : await findDriverByEmail(db, email);
    const needAdmin = () => { if (!isAdmin) fail(403, "ADMINISTRATOR_ACCESS_REQUIRED"); };
    const needDriver = () => { if (!driver) fail(403, "ACTIVE_TRANSPORT_DRIVER_REQUIRED"); return driver; };

    if (action === "admin-overview") {
      needAdmin();
      return json({ success: true, ...(await adminOverview(db)) });
    }

    if (action === "vehicle-save") {
      needAdmin();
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
      needAdmin();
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
      needAdmin();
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

    if (action === "driver-register") {
      needAdmin();
      const staffId = requiredStaffId(body?.staff_id);
      const { data: staff, error: staffError } = await db.from("staff")
        .select("id,status,emp_id,email").eq("id", staffId).maybeSingle();
      if (staffError) throw staffError;
      if (!staff || staff.status !== "ACTIVE" || !clean(staff.emp_id, 80) || !clean(staff.email, 200)) fail(404, "ACTIVE_STAFF_LOGIN_NOT_FOUND");
      const { data, error } = await db.from("transport_drivers").upsert({ staff_id: staffId, active: true, updated_at: new Date().toISOString() }, { onConflict: "staff_id" }).select("id").single();
      if (error) { console.error("transport driver register failed:", error.message); fail(500, "DRIVER_REGISTER_FAILED"); }
      return json({ success: true, id: data.id });
    }

    if (action === "driver-assign") {
      needAdmin();
      const staffId = requiredStaffId(body?.staff_id);
      const active = body?.active !== false;
      const { data: driverRow, error: driverError } = await db.from("transport_drivers")
        .select("id,active").eq("staff_id", staffId).maybeSingle();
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

    if (action === "driver-disable") {
      needAdmin();
      const staffId = requiredStaffId(body?.staff_id);
      const { data: driverRow, error: driverError } = await db.from("transport_drivers")
        .select("id").eq("staff_id", staffId).maybeSingle();
      if (driverError) throw driverError;
      if (!driverRow) fail(404, "TRANSPORT_DRIVER_NOT_FOUND");
      const busy = await db.from("transport_trips").select("id").eq("driver_id", driverRow.id).eq("status", "ACTIVE").maybeSingle();
      if (busy.error) throw busy.error;
      if (busy.data) fail(409, "END_ACTIVE_TRIP_BEFORE_DISABLING_DRIVER");
      const [{ error: driverUpdateError }, { error: assignmentUpdateError }] = await Promise.all([
        db.from("transport_drivers").update({ active: false, updated_at: new Date().toISOString() }).eq("id", driverRow.id),
        db.from("transport_driver_assignments").update({ active: false, updated_at: new Date().toISOString() }).eq("driver_id", driverRow.id),
      ]);
      if (driverUpdateError) throw driverUpdateError;
      if (assignmentUpdateError) throw assignmentUpdateError;
      return json({ success: true });
    }

    if (action === "student-assign") {
      needAdmin();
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
      const { error } = await db.from("student_transport_assignments").upsert({ student_id: studentId, route_id: routeId, stop_id: stopId, active: true, updated_at: new Date().toISOString() }, { onConflict: "student_id" });
      if (error) { console.error("transport student assignment failed:", error.message); fail(500, "STUDENT_ASSIGNMENT_FAILED"); }
      return json({ success: true });
    }

    if (action === "student-unassign") {
      needAdmin();
      const studentId = requiredId(body?.student_id, "student id");
      const { error } = await db.from("student_transport_assignments").update({ active: false, updated_at: new Date().toISOString() }).eq("student_id", studentId);
      if (error) { console.error("transport student unassign failed:", error.message); fail(500, "STUDENT_UNASSIGN_FAILED"); }
      return json({ success: true });
    }

    if (action === "driver-context") {
      const authenticatedDriver = needDriver();
      return json({ success: true, ...(await driverContext(db, authenticatedDriver)) });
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
      const capturedMs = Date.parse(String(body?.captured_at || ""));
      if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
          !Number.isFinite(longitude) || longitude < -180 || longitude > 180 ||
          !Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 5000 ||
          !Number.isFinite(capturedMs) || Math.abs(Date.now() - capturedMs) > 120000) {
        fail(400, "INVALID_LOCATION");
      }
      const trip = await db.from("transport_trips").select("id")
        .eq("id", tripId).eq("driver_id", authenticatedDriver.id).eq("status", "ACTIVE").maybeSingle();
      if (trip.error) throw trip.error;
      if (!trip.data) fail(403, "ACTIVE_DRIVER_TRIP_REQUIRED");
      const { error } = await db.from("transport_live_locations").upsert({
        trip_id: tripId,
        latitude,
        longitude,
        accuracy_m: accuracy,
        captured_at: new Date(capturedMs).toISOString(),
        updated_at: new Date().toISOString(),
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

async function findDriverByEmail(db: any, email: string) {
  const { data: staff, error: staffError } = await db.from("staff")
    .select("id,name,emp_id,status,email").ilike("email", escapeLike(email)).eq("status", "ACTIVE").limit(2);
  if (staffError) {
    console.error("transport driver staff lookup failed:", staffError.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  if (!staff || staff.length !== 1) return null;
  const { data: driver, error } = await db.from("transport_drivers")
    .select("id,staff_id,active").eq("staff_id", staff[0].id).eq("active", true).maybeSingle();
  if (error) {
    console.error("transport driver lookup failed:", error.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  return driver ? { ...driver, staff: staff[0] } : null;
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
  let vehicle = null, route = null, stops: any[] = [], location = null;
  if (assignment) {
    const [vehicleResult, routeResult, stopsResult] = await Promise.all([
      db.from("transport_vehicles").select("id,registration_number,vehicle_type,capacity,active").eq("id", assignment.vehicle_id).maybeSingle(),
      db.from("transport_routes").select("id,route_name,notes,active").eq("id", assignment.route_id).maybeSingle(),
      db.from("transport_route_stops").select("id,route_id,stop_order,stop_name,pickup_time,drop_time,active")
        .eq("route_id", assignment.route_id).eq("active", true).order("stop_order"),
    ]);
    if (vehicleResult.error) throw vehicleResult.error;
    if (routeResult.error) throw routeResult.error;
    if (stopsResult.error) throw stopsResult.error;
    vehicle = vehicleResult.data;
    route = routeResult.data;
    stops = stopsResult.data || [];
  }
  if (trip) {
    const { data, error } = await db.from("transport_live_locations").select("latitude,longitude,accuracy_m,captured_at,updated_at")
      .eq("trip_id", trip.id).maybeSingle();
    if (error) throw error;
    location = data || null;
  }
  return { driver: { id: driver.id, staff_id: driver.staff_id, name: driver.staff?.name || "Driver", emp_id: driver.staff?.emp_id || "" }, assignment: assignment ? { ...assignment, vehicle, route } : null, stops, active_trip: trip || null, location };
}

async function familyStatus(db: any, studentId: string) {
  const { data: assignment, error: assignmentError } = await db.from("student_transport_assignments")
    .select("student_id,route_id,stop_id,active").eq("student_id", studentId).eq("active", true).maybeSingle();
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
  let vehicle = null, trip = null, location = null, driverName = "";
  if (driverAssignment) {
    const [vehicleResult, tripResult, driverResult] = await Promise.all([
      db.from("transport_vehicles").select("id,registration_number,vehicle_type,active").eq("id", driverAssignment.vehicle_id).eq("active", true).maybeSingle(),
      db.from("transport_trips").select("id,direction,status,started_at,service_date,vehicle_id")
        .eq("route_id", assignment.route_id).eq("driver_id", driverAssignment.driver_id).eq("status", "ACTIVE").maybeSingle(),
      db.from("transport_drivers").select("staff_id").eq("id", driverAssignment.driver_id).eq("active", true).maybeSingle(),
    ]);
    if (vehicleResult.error) throw vehicleResult.error;
    if (tripResult.error) throw tripResult.error;
    if (driverResult.error) throw driverResult.error;
    vehicle = vehicleResult.data;
    trip = tripResult.data;
    if (driverResult.data?.staff_id) {
      const { data: staff, error } = await db.from("staff").select("name").eq("id", driverResult.data.staff_id).maybeSingle();
      if (error) throw error;
      driverName = staff?.name || "";
    }
    if (trip) {
      const { data, error } = await db.from("transport_live_locations")
        .select("latitude,longitude,accuracy_m,captured_at,updated_at").eq("trip_id", trip.id).maybeSingle();
      if (error) throw error;
      location = data || null;
    }
  }
  const staleAfterMs = 90_000;
  const live = Boolean(location?.captured_at && Date.now() - Date.parse(location.captured_at) <= staleAfterMs);
  return {
    assigned: true,
    route: routeResult.data,
    stop: stopResult.data,
    stops: stopsResult.data || [],
    vehicle,
    driver_name: driverName,
    active_trip: trip,
    location: location ? { ...location, live } : null,
  };
}

async function adminOverview(db: any) {
  const [vehiclesResult, routesResult, stopsResult, driversResult, driverAssignmentsResult, studentsResult, studentAssignmentsResult, tripsResult, locationsResult, activeStaffResult] = await Promise.all([
    db.from("transport_vehicles").select("*").order("registration_number"),
    db.from("transport_routes").select("*").order("route_name"),
    db.from("transport_route_stops").select("*").order("route_id").order("stop_order"),
    db.from("transport_drivers").select("*").order("created_at", { ascending: false }),
    db.from("transport_driver_assignments").select("*").eq("active", true),
    db.from("student_roster").select("id,enroll_no,student_name,class_name,section,status").eq("school_code", "ashiana").eq("status", "ACTIVE").order("student_name").range(0, 4999),
    db.from("student_transport_assignments").select("*").eq("active", true),
    db.from("transport_trips").select("*").eq("status", "ACTIVE").order("started_at", { ascending: false }),
    db.from("transport_live_locations").select("*"),
    db.from("staff").select("id,name,emp_id,email,role,status").eq("status", "ACTIVE").not("email", "is", null).order("name").range(0, 999),
  ]);
  const results = [vehiclesResult, routesResult, stopsResult, driversResult, driverAssignmentsResult, studentsResult, studentAssignmentsResult, tripsResult, locationsResult, activeStaffResult];
  const failed = results.find((result: any) => result.error);
  if (failed?.error) {
    console.error("transport admin overview query failed:", failed.error.message);
    fail(503, "TRANSPORT_SERVICE_UNAVAILABLE");
  }
  const driverRows = driversResult.data || [];
  const staffIds = [...new Set(driverRows.map((row: any) => row.staff_id))];
  const staffResult = staffIds.length
    ? await db.from("staff").select("id,name,emp_id,email,role,status,phone").in("id", staffIds)
    : { data: [], error: null };
  if (staffResult.error) throw staffResult.error;
  const staffById = new Map((staffResult.data || []).map((row: any) => [row.id, row]));
  const registeredStaffIds = new Set(driverRows.filter((row: any) => row.active).map((row: any) => row.staff_id));
  const assignmentByDriver = new Map((driverAssignmentsResult.data || []).map((row: any) => [row.driver_id, row]));
  const studentsById = new Map((studentsResult.data || []).map((row: any) => [row.id, row]));
  const routesById = new Map((routesResult.data || []).map((row: any) => [row.id, row]));
  const stopsById = new Map((stopsResult.data || []).map((row: any) => [row.id, row]));
  const vehiclesById = new Map((vehiclesResult.data || []).map((row: any) => [row.id, row]));
  const driverById = new Map(driverRows.map((row: any) => [row.id, row]));
  const locationsByTrip = new Map((locationsResult.data || []).map((row: any) => [row.trip_id, row]));
  return {
    vehicles: vehiclesResult.data || [],
    routes: (routesResult.data || []).map((route: any) => ({ ...route, stops: (stopsResult.data || []).filter((stop: any) => stop.route_id === route.id) })),
    drivers: driverRows.map((driver: any) => ({ ...driver, staff: staffById.get(driver.staff_id) || null, assignment: assignmentByDriver.get(driver.id) || null })),
    available_staff: (activeStaffResult.data || []).filter((row: any) => !registeredStaffIds.has(row.id)),
    students: studentsResult.data || [],
    student_assignments: (studentAssignmentsResult.data || []).map((row: any) => ({ ...row, student: studentsById.get(row.student_id) || null, route: routesById.get(row.route_id) || null, stop: stopsById.get(row.stop_id) || null })),
    active_trips: (tripsResult.data || []).map((trip: any) => {
      const driver = driverById.get(trip.driver_id);
      return {
        ...trip,
        driver: driver ? staffById.get(driver.staff_id) || null : null,
        vehicle: vehiclesById.get(trip.vehicle_id) || null,
        route: routesById.get(trip.route_id) || null,
        location: locationsByTrip.get(trip.id) || null,
      };
    }),
  };
}
