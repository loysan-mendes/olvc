import { NextRequest, NextResponse } from "next/server";
import { attendeeSearch } from "@/lib/admin-report-filters";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/pagination";
import { apiError } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";

export const dynamic = "force-dynamic";

function csvCell(value: unknown) {
  let text = value == null ? "" : String(value);
  if (/^[\s\u0000-\u001f]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

export async function GET(request: NextRequest) {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Export is unavailable.", 503);
  const date = request.nextUrl.searchParams.get("date") ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return apiError("Choose a valid event date.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const search = attendeeSearch(request.nextUrl.searchParams);
    const join = search ? "registrations!inner" : "registrations";
    let query = supabase.from("check_ins")
      .select(`id, event_date, checked_in_at, scanner_station, registration:${join}(registration_number, full_name, mobile_number, parish_name), volunteer:profiles(full_name)`, { count: "exact" })
      .eq("event_date", date).lte("checked_in_at", new Date().toISOString())
      .order("checked_in_at", { ascending: true }).order("id");
    if (search) query = query.or(search, { referencedTable: "registration" });
    const data = await readAllRows((from, to) => query.range(from, to));
    const rows = data.map((row) => {
      const registration = Array.isArray(row.registration) ? row.registration[0] : row.registration;
      const volunteer = Array.isArray(row.volunteer) ? row.volunteer[0] : row.volunteer;
      return [row.event_date, row.checked_in_at, registration?.registration_number, registration?.full_name, registration?.mobile_number, registration?.parish_name, volunteer?.full_name, row.scanner_station].map(csvCell).join(",");
    });
    const header = ["Event date", "Checked in at", "Registration ID", "Full name", "Mobile", "Parish", "Volunteer", "Scanner station"].map(csvCell).join(",");
    return new NextResponse([header, ...rows].join("\r\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename=olvc-attendance-${date}.csv`, "Cache-Control": "no-store" } });
  } catch { return apiError("Export could not be prepared.", 503); }
}
