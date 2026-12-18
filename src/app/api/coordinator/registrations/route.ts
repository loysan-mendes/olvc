import { after, NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/pagination";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { attendeeEmail } from "@/lib/validation/registration";
import { deliverPassEmail } from "@/lib/pass-email";
import { hasPassEmailConfig, hasServiceConfig } from "@/lib/env";
import { writeAudit } from "@/lib/admin";
import { normalizeMobileNumber } from "@/lib/validation/mobile";
import { bookingQrToken, createRecoveryCode, hashQrToken } from "@/lib/security/qr";

export const dynamic = "force-dynamic";

export async function GET() {
  const { profile, error } = await requireApiRole(["coordinator"]);
  if (error || !profile?.parish_id) return error ?? apiError("Coordinator access is not assigned to a parish.", 403);
  if (!hasServiceConfig()) return apiError("Parish registrations are unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const { data: parish } = await supabase.from("parishes").select("id").eq("id", profile.parish_id).eq("active", true).maybeSingle();
    if (!parish) return apiError("This parish is inactive. Contact the event administrator.", 403);
    const query = supabase.from("registrations")
      .select("id, registration_number, full_name, mobile_number, status, registered_at, assistance_required, duplicate_mobile_override, registration_days(event_date)", { count: "exact" })
      .eq("parish_id", profile.parish_id).lte("registered_at", new Date().toISOString())
      .order("registered_at", { ascending: false }).order("id");
    const data = await readAllRows((from, to) => query.range(from, to));
    const registrations = data.map((row) => ({
      ...row,
      registration_days: [...(row.registration_days ?? [])].sort((a, b) => a.event_date.localeCompare(b.event_date)),
    }));
    return NextResponse.json({ registrations }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Parish registrations could not be loaded.", 503); }
}

const assistedSchema = z.object({
  email: attendeeEmail,
  full_name: z.string().trim().min(2).max(120),
  mobile_number: z.string().trim().min(7).max(30),
  event_days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(3),
  assistance_required: z.string().trim().max(2000).optional(),
  rules_version: z.number().int().positive(),
  rules_accepted: z.literal(true),
});

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const { profile, error } = await requireApiRole(["coordinator"]);
  if (error || !profile?.parish_id) return error ?? apiError("Coordinator access is not assigned to a parish.", 403);
  if (!hasServiceConfig()) return apiError("Parish registration is unavailable.", 503);
  const parsed = assistedSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten().fieldErrors.email?.[0] ?? "Check the registration details.", fields: parsed.error.flatten().fieldErrors }, { status: 422 });
  if (!hasPassEmailConfig()) return apiError("Pass email delivery is unavailable. Please try again later.", 503);
  const mobile = normalizeMobileNumber(parsed.data.mobile_number);
  if (!mobile) return apiError("Enter a valid mobile number with country code.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const [{ data: parish }, { data: event }] = await Promise.all([
      supabase.from("parishes").select("id, parish_name, active").eq("id", profile.parish_id).eq("active", true).maybeSingle(),
      supabase.from("events").select("rules_version, optional_fields").eq("is_current", true).maybeSingle(),
    ]);
    if (!parish || !event) return apiError("Parish registration is unavailable.", 503);
    if (parsed.data.rules_version !== event.rules_version) return apiError("The event rules changed. Reload this form before registering.", 409);
    const recoveryCode = createRecoveryCode();
    const token = bookingQrToken(recoveryCode, 0);
    const { data, error: registerError } = await supabase.rpc("register_attendee", {
      p_full_name: parsed.data.full_name, p_mobile_number: mobile, p_email: null, p_parish_name: parish.parish_name,
      p_age: null, p_qr_token_hash: hashQrToken(token), p_admin_actor: profile.id, p_parish_id: parish.id,
      p_event_days: parsed.data.event_days, p_assistance: parsed.data.assistance_required || null,
      p_rules_version: parsed.data.rules_version,
    });
    if (registerError) return apiError("Registration could not be completed.", 503);
    const result = data as { status?: string; id?: string; registration_number?: string };
    if (result.status !== "created" || !result.id || !result.registration_number) {
      const messages: Record<string, string> = { mobile_limit: "This mobile number already has two active registrations.", duplicate: "This registration already exists.", full: "Event registration capacity is full.", closed: "Event dates are not configured.", unauthorized: "This account can only register attendees for its assigned parish.", invalid: "Check the parish, selected days and current rules." };
      return apiError(messages[result.status ?? ""] || "Registration could not be completed.", result.status === "duplicate" || result.status === "mobile_limit" ? 409 : 422);
    }
    await writeAudit(supabase, profile.id, "coordinator_assisted_registration", "registration", result.id, { parish_id: parish.id });
    const id = result.id;
    after(async () => {
      await deliverPassEmail(supabase, id, { email: parsed.data.email, code: recoveryCode });
    });
    return NextResponse.json({ registration_number: result.registration_number, full_name: parsed.data.full_name, token }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Registration could not be completed.", 503); }
}
