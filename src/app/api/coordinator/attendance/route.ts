import { NextRequest, NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/pagination";
import { apiError } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { profile, error } = await requireApiRole(["coordinator"]);
  if (error || !profile?.parish_id) return error ?? apiError("Coordinator access is not assigned to a parish.", 403);
  if (!hasServiceConfig()) return apiError("Parish attendance is unavailable.", 503);
  const date = request.nextUrl.searchParams.get("date");
  try {
    const supabase = createSupabaseServiceClient();
    const { data: parish } = await supabase.from("parishes").select("id").eq("id", profile.parish_id).eq("active", true).maybeSingle();
    if (!parish) return apiError("This parish is inactive. Contact the event administrator.", 403);
    let query = supabase
      .from("check_ins")
      .select("id, event_date, checked_in_at, scanner_station, registration:registrations!inner(full_name, registration_number, parish_id)", { count: "exact" })
      .eq("registration.parish_id", profile.parish_id)
      .lte("checked_in_at", new Date().toISOString())
      .order("checked_in_at", { ascending: false }).order("id");
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) query = query.eq("event_date", date);
    const attendance = await readAllRows((from, to) => query.range(from, to));
    return NextResponse.json({ attendance }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Parish attendance could not be loaded.", 503); }
}
