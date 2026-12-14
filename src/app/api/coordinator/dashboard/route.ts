import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/pagination";
import { apiError } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

export async function GET() {
  const { profile, error } = await requireApiRole(["coordinator"]);
  if (error || !profile?.parish_id) return error ?? apiError("Coordinator access is not assigned to a parish.", 403);
  if (!hasServiceConfig()) return apiError("Parish statistics are unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const { data: parish } = await supabase.from("parishes").select("id, parish_code, parish_name, active").eq("id", profile.parish_id).eq("active", true).maybeSingle();
    if (!parish) return apiError("This parish is inactive. Contact the event administrator.", 403);
    const query = supabase.from("registrations")
      .select("id, status, registration_days(event_date), check_ins(event_date)", { count: "exact" })
      .eq("parish_id", profile.parish_id).lte("registered_at", new Date().toISOString()).order("id");
    const registrations = await readAllRows((from, to) => query.range(from, to));
    const confirmed = registrations.filter((row) => row.status === "confirmed");
    const cancelled = registrations.filter((row) => row.status === "cancelled");
    const selectedByDay = new Map<string, number>();
    const checkinsByDay = new Map<string, number>();
    const checkedInRegistrations = new Set<string>();
    for (const row of registrations) {
      const days = row.status === "confirmed" && Array.isArray(row.registration_days) ? row.registration_days : [];
      const checkins = row.status === "confirmed" && Array.isArray(row.check_ins) ? row.check_ins : [];
      for (const day of days) selectedByDay.set(day.event_date, (selectedByDay.get(day.event_date) ?? 0) + 1);
      for (const checkin of checkins) { checkinsByDay.set(checkin.event_date, (checkinsByDay.get(checkin.event_date) ?? 0) + 1); checkedInRegistrations.add(row.id); }
    }
    return NextResponse.json({
      parish,
      total_registrations: registrations.length,
      confirmed_registrations: confirmed.length,
      cancelled_registrations: cancelled.length,
      selected_attendance_days: [...selectedByDay.entries()].map(([date, count]) => ({ date, count })),
      actual_daily_checkins: [...checkinsByDay.entries()].map(([date, count]) => ({ date, count })),
      remaining_registrations: confirmed.length - checkedInRegistrations.size,
      remaining_selected_days: [...selectedByDay.values()].reduce((sum, count) => sum + count, 0) - [...checkinsByDay.values()].reduce((sum, count) => sum + count, 0),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Parish statistics could not be loaded.", 503); }
}
