import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Attendance is unavailable.", 503);
  const date = request.nextUrl.searchParams.get("date") ?? "";
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80).replace(/[^\p{L}\p{N}+@.\-'\s]/gu, "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return apiError("Choose a valid event date.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const registrationJoin = query ? "registration:registrations!inner" : "registration:registrations";
    let select = supabase.from("check_ins").select(`id, event_date, checked_in_at, scanner_station, volunteer_id, ${registrationJoin}(id, full_name, registration_number, mobile_number), volunteer:profiles(full_name)`).eq("event_date", date).order("checked_in_at", { ascending: false }).limit(2000);
    let attemptsQuery = supabase.from("scan_attempts").select(`id, event_date, attempted_at, scanner_station, registration_id, ${registrationJoin}(full_name, registration_number, mobile_number), volunteer:profiles(full_name)`).eq("event_date", date).eq("result", "duplicate").order("attempted_at", { ascending: false }).limit(1000);
    if (query) {
      const orFilter = `full_name.ilike.%${query}%,mobile_number.ilike.%${query}%,registration_number.ilike.%${query}%`;
      select = select.or(orFilter, { referencedTable: "registration" });
      attemptsQuery = attemptsQuery.or(orFilter, { referencedTable: "registration" });
    }
    const [checkins, attempts] = await Promise.all([
      select,
      attemptsQuery,
    ]);
    const data = checkins.data;
    const dbError = checkins.error || attempts.error;
    if (dbError) return apiError("Attendance could not be loaded.", 503);
    return NextResponse.json({ attendance: data ?? [], duplicates: attempts.data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Attendance could not be loaded.", 503); }
}
