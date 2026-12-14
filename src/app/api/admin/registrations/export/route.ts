import { NextRequest, NextResponse } from "next/server";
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
  try {
    const supabase = createSupabaseServiceClient();
    const parishId = request.nextUrl.searchParams.get("parish_id");
    const assistanceOnly = request.nextUrl.searchParams.get("assistance_only") === "1";
    if (parishId && !/^[0-9a-f-]{36}$/i.test(parishId)) return apiError("Choose a valid parish.", 422);
    let query = supabase.from("registrations")
      .select("id, registration_number, full_name, mobile_number, parish_name, age, status, qr_revoked_at, registered_at, assistance_required, duplicate_mobile_override, duplicate_override_reason, cancellation_reason, accepted_rules_version, registration_days(event_date)", { count: "exact" })
      .lte("registered_at", new Date().toISOString()).order("registered_at", { ascending: true }).order("id");
    if (parishId) query = query.eq("parish_id", parishId);
    if (assistanceOnly) query = query.not("assistance_required", "is", null);
    const data = await readAllRows((from, to) => query.range(from, to));
    const headers = ["Registration ID", "Full name", "Mobile", "Parish", "Age", "Selected dates", "Assistance required", "Shared mobile exception", "Exception reason", "Accepted rules version", "Status", "Cancellation reason", "QR revoked at", "Registered at"];
    const rows = data.map((row) => [row.registration_number, row.full_name, row.mobile_number, row.parish_name, row.age, [...(row.registration_days ?? [])].map((day) => day.event_date).sort().join("; "), row.assistance_required, row.duplicate_mobile_override ? "Yes" : "No", row.duplicate_override_reason, row.accepted_rules_version, row.status, row.cancellation_reason, row.qr_revoked_at, row.registered_at].map(csvCell).join(","));
    return new NextResponse([headers.map(csvCell).join(","), ...rows].join("\r\n"), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=olvc-registrations.csv", "Cache-Control": "no-store" },
    });
  } catch { return apiError("Export could not be prepared.", 503); }
}
