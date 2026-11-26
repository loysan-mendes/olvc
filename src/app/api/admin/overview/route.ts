import { NextResponse } from "next/server";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

function localDate(date = new Date(), timezone = "Asia/Kolkata") {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export async function GET() {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Dashboard data is unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const { data: event, error: eventError } = await supabase.from("events").select("id, church_name, event_name, start_date, end_date, timezone, capacity, registration_open").eq("is_current", true).maybeSingle();
    if (eventError || !event) return apiError("Event settings are unavailable.", 503);
    const today = localDate(new Date(), event.timezone);
    const [all, confirmed, cancelled, duplicateOverrides, assistanceRequests, todayCheckins, todayScheduled, todayConfirmedCheckins, recentRegistrations, recentCheckins, parishRows] = await Promise.all([
      supabase.from("registrations").select("id", { count: "exact", head: true }),
      supabase.from("registrations").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
      supabase.from("registrations").select("id", { count: "exact", head: true }).eq("status", "cancelled"),
      supabase.from("registrations").select("id", { count: "exact", head: true }).eq("duplicate_mobile_override", true),
      supabase.from("registrations").select("id", { count: "exact", head: true }).not("assistance_required", "is", null),
      supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_date", today),
      supabase.from("registration_days").select("registration_id, registration:registrations!inner(status)", { count: "exact", head: true }).eq("event_date", today).eq("registration.status", "confirmed"),
      supabase.from("check_ins").select("id, registration:registrations!inner(status)", { count: "exact", head: true }).eq("event_date", today).eq("registration.status", "confirmed"),
      supabase.from("registrations").select("id, full_name, registration_number, parish_name, status, registered_at").order("registered_at", { ascending: false }).limit(6),
      supabase.from("check_ins").select("id, event_date, checked_in_at, registration:registrations(full_name, registration_number)").order("checked_in_at", { ascending: false }).limit(6),
      supabase.rpc("get_admin_parish_statistics"),
    ]);
    if ([all, confirmed, cancelled, duplicateOverrides, assistanceRequests, todayCheckins, todayScheduled, todayConfirmedCheckins, recentRegistrations, recentCheckins, parishRows].some((result) => result.error)) {
      return apiError("Dashboard data could not be loaded.", 503);
    }
    const registrationCount = all.count ?? 0;
    const confirmedCount = confirmed.count ?? 0;
    const totalCheckins = todayCheckins.count ?? 0;
    const daily = event.start_date && event.end_date
      ? await Promise.all([0, 1, 2].map(async (day) => {
          const date = new Date(`${event.start_date}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + day);
          const iso = date.toISOString().slice(0, 10);
          const { count, error: dayError } = await supabase.from("check_ins").select("id", { count: "exact", head: true }).eq("event_date", iso);
          if (dayError) throw dayError;
          return { date: iso, label: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(date), count: count ?? 0 };
        }))
      : [];
    return NextResponse.json({
      event, total_registrations: registrationCount, confirmed_registrations: confirmedCount, cancelled_registrations: cancelled.count ?? 0,
      duplicate_exceptions: duplicateOverrides.count ?? 0, assistance_requests: assistanceRequests.count ?? 0,
      available_slots: Math.max(event.capacity - confirmedCount, 0), capacity: event.capacity,
      registration_percent: event.capacity ? Math.min(100, Math.round(confirmedCount / event.capacity * 100)) : 0,
      checkins_today: totalCheckins, remaining_today: Math.max((todayScheduled.count ?? 0) - (todayConfirmedCheckins.count ?? 0), 0),
      parish_statistics: parishRows.data ?? [],
      daily_attendance: daily, recent_registrations: recentRegistrations.data ?? [], recent_checkins: recentCheckins.data ?? [],
    }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Dashboard data could not be loaded.", 503); }
}
