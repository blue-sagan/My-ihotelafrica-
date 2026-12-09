import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function isCount(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) <= 100;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Method not allowed." });

  try {
    const authorization = req.headers.get("Authorization") || "";
    const token = authorization.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!token) return reply(401, { error: "A signed-in session is required." });

    const url = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !anonKey || !serviceKey) return reply(500, { error: "Hotel operations are not configured." });

    const authClient = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data: authData, error: authError } = await authClient.auth.getUser();
    const user = authData?.user;
    if (authError || !user) return reply(401, { error: "Your sign-in could not be verified." });

    const input = await req.json();
    const hotelId = typeof input?.hotel_id === "string" ? input.hotel_id : "";
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(hotelId)) {
      return reply(400, { error: "A valid hotel workspace is required." });
    }

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: hotel, error: hotelError } = await admin
      .from("hotels")
      .select("id,owner_id,mode,suspended_at,billing_blocked_at")
      .eq("id", hotelId)
      .maybeSingle();
    if (hotelError || !hotel) return reply(404, { error: "Hotel workspace not found." });

    let role = hotel.owner_id === user.id ? "Admin" : "";
    if (!role) {
      const { data: staff, error: staffError } = await admin
        .from("hotel_staff")
        .select("role")
        .eq("hotel_id", hotelId)
        .eq("auth_user_id", user.id)
        .eq("active", true)
        .maybeSingle();
      if (staffError) return reply(403, { error: "Hotel membership could not be verified." });
      role = staff?.role || "";
    }
    if (!["Admin", "Manager"].includes(role)) return reply(403, { error: "Only the hotel administrator or a manager can create rooms and tables." });
    if (hotel.suspended_at || hotel.billing_blocked_at) return reply(403, { error: "This hotel workspace is currently unavailable for changes." });

    const rooms = input?.rooms ?? null;
    const tables = input?.tables ?? null;
    const menuItems = Array.isArray(input?.menu_items) ? input.menu_items : [];
    const stockItems = Array.isArray(input?.stock_items) ? input.stock_items : [];
    const staffProfiles = Array.isArray(input?.staff_profiles) ? input.staff_profiles : [];
    if (!rooms && !tables && !menuItems.length && !stockItems.length && !staffProfiles.length) return reply(400, { error: "Choose at least one setup item to create." });
    if (hotel.mode === "hotel_only" && tables) return reply(400, { error: "Dining tables are not enabled for this hotel type." });
    if (hotel.mode === "fast_food_only" && rooms) return reply(400, { error: "Guest rooms are not enabled for restaurant-only workspaces." });
    if ([menuItems, stockItems, staffProfiles].some((items) => items.length > 100)) return reply(400, { error: "Each setup category supports up to 100 records." });

    let roomRows: Record<string, unknown>[] = [];
    let tableRows: Record<string, unknown>[] = [];
    if (rooms) {
      if (!isCount(rooms.count) || rooms.count < 1) return reply(400, { error: "Room count must be between 1 and 100." });
      if (typeof rooms.room_type !== "string" || !rooms.room_type.trim() || rooms.room_type.length > 100) return reply(400, { error: "Enter a valid room type." });
      if (typeof rooms.rate !== "number" || !Number.isFinite(rooms.rate) || rooms.rate < 0) return reply(400, { error: "Enter a valid non-negative nightly rate." });
      if (!Number.isInteger(rooms.floor) || rooms.floor < 0 || rooms.floor > 999) return reply(400, { error: "Enter a valid floor number." });
      if (!Number.isInteger(rooms.capacity) || rooms.capacity < 1 || rooms.capacity > 100) return reply(400, { error: "Room capacity must be between 1 and 100." });
      const { data: existing, error } = await admin.from("hotel_rooms").select("number").eq("hotel_id", hotelId);
      if (error) return reply(500, { error: "Existing room numbers could not be checked." });
      const used = new Set((existing || []).map((row) => String(row.number).toUpperCase()));
      let next = Math.max(0, ...(existing || []).map((row) => /^\d+$/.test(String(row.number)) ? Number(row.number) : 0)) + 1;
      while (roomRows.length < rooms.count) {
        const number = String(next++).padStart(3, "0");
        if (!used.has(number.toUpperCase())) {
          used.add(number.toUpperCase());
          roomRows.push({ hotel_id: hotelId, number, room_type: rooms.room_type.trim(), rate: rooms.rate, floor: rooms.floor, capacity: rooms.capacity, notes: "" });
        }
      }
    }
    if (tables) {
      if (!isCount(tables.count) || tables.count < 1) return reply(400, { error: "Table count must be between 1 and 100." });
      if (!Number.isInteger(tables.seats) || tables.seats < 1 || tables.seats > 100) return reply(400, { error: "Table seats must be between 1 and 100." });
      if (typeof tables.zone !== "string" || !tables.zone.trim() || tables.zone.length > 100) return reply(400, { error: "Enter a valid dining zone." });
      const { data: existing, error } = await admin.from("hotel_tables").select("code").eq("hotel_id", hotelId);
      if (error) return reply(500, { error: "Existing table codes could not be checked." });
      const used = new Set((existing || []).map((row) => String(row.code).toUpperCase()));
      let next = 1;
      while (tableRows.length < tables.count) {
        const code = "T" + String(next++).padStart(3, "0");
        if (!used.has(code.toUpperCase())) {
          used.add(code.toUpperCase());
          tableRows.push({ hotel_id: hotelId, code, name: "Table " + code.slice(1), zone: tables.zone.trim(), seats: tables.seats, status: "Available" });
        }
      }
    }

    const menuRows = menuItems.map((item: any) => {
      if (typeof item?.name !== "string" || !item.name.trim() || item.name.length > 120 || typeof item.category !== "string" || !item.category.trim() || item.category.length > 80 || typeof item.price !== "number" || !Number.isFinite(item.price) || item.price < 0) throw new Error("Menu item names, categories and prices must be valid.");
      return { hotel_id: hotelId, name: item.name.trim(), category: item.category.trim(), price: item.price, prep_mins: 10, available: true };
    });
    const stockRows = stockItems.map((item: any) => {
      if (typeof item?.name !== "string" || !item.name.trim() || item.name.length > 120 || typeof item.category !== "string" || item.category.length > 80 || typeof item.unit !== "string" || !item.unit.trim() || item.unit.length > 40 || ![item.quantity, item.low_stock, item.unit_cost].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) throw new Error("Opening stock names, units and non-negative quantities, reorder levels and costs are required.");
      return { hotel_id: hotelId, name: item.name.trim(), category: item.category.trim(), unit: item.unit.trim(), quantity: item.quantity, low_stock: item.low_stock, unit_cost: item.unit_cost, supplier: "", batch_code: "" };
    });
    const allowedStaffRoles = ["Waiter", "Kitchen", "Reception", "Housekeeping", "Other"];
    const staffRows = staffProfiles.map((item: any) => {
      if (typeof item?.name !== "string" || !item.name.trim() || item.name.length > 100 || !allowedStaffRoles.includes(item.role)) throw new Error("Staff profiles need a name and a supported non-manager role.");
      return { hotel_id: hotelId, name: item.name.trim(), role: item.role, active: true };
    });

    const createdIds: Record<string, string[]> = {};
    const rollback = async () => {
      let failed = false;
      for (const table of ["hotel_staff", "hotel_stock_batches", "hotel_menu", "hotel_tables", "hotel_rooms"]) {
        const ids = createdIds[table] || [];
        if (!ids.length) continue;
        const { error } = await admin.from(table).delete().eq("hotel_id", hotelId).in("id", ids);
        if (error) failed = true;
      }
      return !failed;
    };
    const insertRows = async (table: string, rows: Record<string, unknown>[]) => {
      if (!rows.length) return;
      const { data, error } = await admin.from(table).insert(rows).select("id");
      if (error) throw new Error("Could not create " + table.replace("hotel_", "").replaceAll("_", " ") + ". " + error.message);
      createdIds[table] = (data || []).map((row: { id: string }) => row.id);
    };
    try {
      await insertRows("hotel_rooms", roomRows);
      await insertRows("hotel_tables", tableRows);
      await insertRows("hotel_menu", menuRows);
      await insertRows("hotel_stock_batches", stockRows);
      await insertRows("hotel_staff", staffRows);
    } catch (insertError) {
      if (!(await rollback())) return reply(500, { error: "Setup failed and automatic rollback was incomplete. Review Rooms, Tables, Menu, Stock and Staff before retrying." });
      return reply(400, { error: (insertError as Error).message + " No records from this setup attempt were kept." });
    }

    return reply(200, {
      success: true,
      created: {
        rooms: (createdIds.hotel_rooms || []).length,
        tables: (createdIds.hotel_tables || []).length,
        menu_items: (createdIds.hotel_menu || []).length,
        stock_items: (createdIds.hotel_stock_batches || []).length,
        staff_profiles: (createdIds.hotel_staff || []).length,
      },
    });
  } catch (_error) {
    return reply(400, { error: "The setup request was invalid or could not be completed." });
  }
});
