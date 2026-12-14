import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { bookingQrToken, createQrToken, createRecoveryCode, hashQrToken } from "@/lib/security/qr";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { deliverPassEmail } from "@/lib/pass-email";
import { hasPassEmailConfig, hasServiceConfig } from "@/lib/env";
import { writeAudit } from "@/lib/admin";
import { registrationParishName } from "@/lib/parish";
import { parishSelectionSchema } from "@/lib/validation/registration";
import { normalizeMobileNumber } from "@/lib/validation/mobile";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Registrations are unavailable.", 503);
  const query = (request.nextUrl.searchParams.get("q") ?? "").trim().slice(0, 80).replace(/[^\p{L}\p{N}+@.\-'\s]/gu, "");
  const status = request.nextUrl.searchParams.get("status"); const parishId = request.nextUrl.searchParams.get("parish_id"); const assistanceOnly = request.nextUrl.searchParams.get("assistance_only") === "1";
  const pageParam = Number(request.nextUrl.searchParams.get("page") ?? "1");
  const page = Number.isInteger(pageParam) && pageParam >= 1 ? pageParam : 1;
  const pageSize = 150;
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  try {
    const supabase = createSupabaseServiceClient();
    let select = supabase.from("registrations").select("id, registration_number, full_name, mobile_number, parish_name, parish_id, age, status, qr_revoked_at, registered_at, assistance_required, duplicate_mobile_override, duplicate_override_reason, cancellation_reason, accepted_rules_version, rules_accepted_at, registration_days(event_date)", { count: "exact" }).order("registered_at", { ascending: false }).range(from, to);
    if (status === "confirmed" || status === "cancelled") select = select.eq("status", status);
    if (parishId && /^[0-9a-f-]{36}$/i.test(parishId)) select = select.eq("parish_id", parishId);
    if (assistanceOnly) select = select.not("assistance_required", "is", null);
    if (query) select = select.or(`full_name.ilike.%${query}%,mobile_number.ilike.%${query}%,registration_number.ilike.%${query}%`);
    const { data, count, error: dbError } = await select;
    if (dbError) return apiError("Registrations could not be loaded.", 503);
    const mailStatus = new Map<string, string>();
    if (hasPassEmailConfig() && data?.length) {
      const { data: emails } = await supabase.from("pass_emails")
        .select("registration_id, status").in("registration_id", data.map(row => row.id));
      for (const email of emails ?? []) mailStatus.set(email.registration_id, email.status);
    }
    const registrations = (data ?? []).map((row) => ({
      pass_email_status: mailStatus.get(row.id) ?? null,
      ...row,
      registration_days: [...(row.registration_days ?? [])].sort((a, b) => a.event_date.localeCompare(b.event_date)),
    }));
    return NextResponse.json({ registrations, total: count ?? registrations.length, page, page_size: pageSize }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Registrations could not be loaded.", 503); }
}

const actionSchema = z.object({
  action: z.enum(["cancel", "revoke_qr", "reissue_qr", "resend_pass"]), id: z.string().uuid(),
  reason: z.string().trim().max(500).optional(), confirm_checked_in: z.boolean().optional(),
});
const manualSchema = parishSelectionSchema.safeExtend({
  full_name: z.string().trim().min(2).max(120), mobile_number: z.string().trim().min(7).max(30),
  age: z.union([z.coerce.number().int().min(1).max(120), z.literal(""), z.undefined()]).optional(),
  event_days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(3),
  assistance_required: z.string().trim().max(2000).optional(),
  rules_version: z.coerce.number().int().positive().optional(),
  rules_accepted: z.literal(true),
});

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Registration management is unavailable.", 503);
  const body = await request.json().catch(() => null);
  const parsedAction = actionSchema.safeParse(body);
  if (parsedAction.success) {
    const { action, id } = parsedAction.data;
    try {
      const supabase = createSupabaseServiceClient();
      if (action === "resend_pass") {
        if (!hasPassEmailConfig()) return apiError("Email delivery is unavailable.", 503);
        const accepted = await deliverPassEmail(supabase, id);
        await writeAudit(supabase, profile.id, "resend_pass", "registration", id, { accepted });
        if (!accepted) return apiError("The email could not be sent. Check the pass status and Brevo limits before retrying.", 503);
        return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
      }
      if (action === "reissue_qr") {
        const recoveryCode = createRecoveryCode();
        const { data, error: reissueError } = await supabase.rpc("reissue_registration_pass", {
          p_registration_id: id, p_actor_id: profile.id, p_new_token_hash: hashQrToken(bookingQrToken(recoveryCode, 0)),
        });
        if (reissueError) return apiError("QR pass could not be replaced.", 503);
        if (data?.status !== "reissued") return apiError("This registration does not have an active pass.", 409);
        return NextResponse.json({ recovery_code: recoveryCode }, { headers: { "Cache-Control": "no-store" } });
      }
      const { data: record } = await supabase.from("registrations").select("registration_number, status").eq("id", id).maybeSingle();
      if (!record) return apiError("Registration not found.", 404);
      if (action === "cancel") {
        if (!parsedAction.data.reason || parsedAction.data.reason.length < 3) return apiError("Enter a cancellation reason.", 422);
        const { data, error: cancelError } = await supabase.rpc("cancel_registration", {
          p_registration_id: id, p_actor_id: profile.id, p_reason: parsedAction.data.reason,
          p_confirm_checked_in: parsedAction.data.confirm_checked_in ?? false,
        });
        if (cancelError) return apiError("Registration could not be cancelled.", 503);
        const result = data as { status?: string; checkins?: number };
        if (result.status === "checkins_require_confirmation") return NextResponse.json({ error: `This attendee has ${result.checkins ?? 0} recorded check-in(s). Confirm cancellation after reviewing their attendance.`, confirmation_required: true }, { status: 409 });
        if (result.status !== "cancelled") return apiError(result.status === "not_found" ? "Registration not found." : "Registration could not be cancelled.", result.status === "not_found" ? 404 : 409);
      } else {
        const { error: updateError } = await supabase.from("registrations").update({ qr_revoked_at: new Date().toISOString() }).eq("id", id);
        if (updateError) return apiError("QR pass could not be revoked.", 503);
        await writeAudit(supabase, profile.id, action, "registration", id, { registration_number: record.registration_number });
      }
      return NextResponse.json({ ok: true });
    } catch { return apiError("Registration could not be updated.", 503); }
  }

  const manual = manualSchema.safeParse(body);
  if (!manual.success) {
    const fields = manual.error.flatten().fieldErrors;
    return NextResponse.json({ error: fields.parish_name?.[0] ?? "Check the attendee details.", fields }, { status: 422 });
  }
  const mobile = normalizeMobileNumber(manual.data.mobile_number);
  if (!mobile) return apiError("Enter a valid mobile number with country code.", 422);
  const token = createQrToken();
  try {
    const supabase = createSupabaseServiceClient();
    const [{ data: event }, { data: parish }] = await Promise.all([
      supabase.from("events").select("rules_version, optional_fields").eq("is_current", true).maybeSingle(),
      supabase.from("parishes").select("id, parish_name").eq("id", manual.data.parish_id).eq("active", true).maybeSingle(),
    ]);
    if (!event || !parish) return apiError("Choose an active parish and check that event settings are ready.", 422);
    if (manual.data.rules_version !== undefined && manual.data.rules_version !== event.rules_version) {
      return apiError("The event rules changed. Reload this form before registering.", 409);
    }
    const optional = event.optional_fields as { age?: boolean };
    const { data, error: registerError } = await supabase.rpc("register_attendee", {
      p_full_name: manual.data.full_name, p_mobile_number: mobile,
      p_email: null, p_parish_name: registrationParishName(parish, manual.data.parish_name),
      p_age: optional.age && manual.data.age !== "" && manual.data.age !== undefined && Number.isInteger(Number(manual.data.age)) ? Number(manual.data.age) : null,
      p_qr_token_hash: hashQrToken(token), p_admin_actor: profile.id, p_parish_id: parish.id,
      p_event_days: manual.data.event_days, p_assistance: manual.data.assistance_required || null,
      p_rules_version: event.rules_version,
    });
    if (registerError) return apiError("Manual registration could not be completed.", 503);
    const result = data as { status?: string; id?: string; registration_number?: string };
    if (result.status !== "created" || !result.id || !result.registration_number) {
      const messages: Record<string, string> = { mobile_limit: "This mobile number already has two active registrations.", duplicate: "This registration already exists.", full: "All active registration places have been filled.", closed: "Configure the event dates before adding registrations.", invalid: "Choose an active parish, current rules and valid event days.", unauthorized: "This account cannot add this registration." };
      return apiError(messages[result.status ?? ""] || "Manual registration could not be completed.", result.status === "duplicate" || result.status === "mobile_limit" ? 409 : 422);
    }
    await writeAudit(supabase, profile.id, "manual_register", "registration", result.id, { registration_number: result.registration_number, parish_id: parish.id });
    return NextResponse.json({ registration_number: result.registration_number, full_name: manual.data.full_name, token }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Manual registration could not be completed.", 503); }
}
