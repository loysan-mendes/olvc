import { after, NextRequest, NextResponse } from "next/server";
import { normalizeMobileNumber, registrationMobileDigits } from "@/lib/validation/mobile";
import { registrationSchema } from "@/lib/validation/registration";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { deliverPassEmail } from "@/lib/pass-email";
import { hasPassEmailConfig, hasServiceConfig, hasTurnstileConfig } from "@/lib/env";
import { apiError, getClientAddress, hashRateKey, requireSameOrigin } from "@/lib/security/request";
import { bookingQrToken, createRecoveryCode, hashQrToken } from "@/lib/security/qr";

export const dynamic = "force-dynamic";

async function verifyTurnstile(token: string, request: NextRequest): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY;
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!secret || !siteKey || !token) return false;
  try {
    const form = new URLSearchParams({ secret, response: token });
    const address = getClientAddress(request);
    if (address !== "unknown") form.set("remoteip", address);
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form, cache: "no-store", signal: AbortSignal.timeout(5000) });
    const result = await response.json() as { success?: boolean; action?: string; hostname?: string };
    const rawHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host")?.trim();
    const expectedHostname = rawHost ? new URL(`http://${rawHost}`).hostname.toLowerCase() : null;
    const verifiedHostname = result.hostname?.toLowerCase();
    return result.success === true && result.action === "olvc-registration" && (!expectedHostname || verifiedHostname === expectedHostname);
  } catch { return false; }
}

const registrationMessages: Record<string, string> = {
  mobile_limit: "This mobile number already has two active registrations. Use Find my passes or contact the parish office for help.",
  duplicate: "This registration already exists. Use Find my passes or contact the parish office for help.",
  full: "All places have been reserved.",
  closed: "Registration is currently closed. Please contact the parish office.",
  unavailable: "Registration is temporarily unavailable. Please try again later.",
  invalid: "Please refresh the page and check the event dates and your details before trying again.",
};

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!hasServiceConfig()) return apiError("Registration is not set up yet. Please contact the parish office.", 503);
  if (!hasTurnstileConfig()) return apiError("Online registration is temporarily unavailable while anti-spam protection is configured.", 503);

  if (!hasPassEmailConfig()) return apiError("Registration is temporarily unavailable. Please contact the parish office.", 503);

  let body: unknown;
  try { body = await request.json(); }
  catch { return apiError("Please submit a valid registration form."); }
  const parsed = registrationSchema.safeParse(body);
  if (!parsed.success) {
    const fields = parsed.error.flatten().fieldErrors;
    const error = fields.family_members ? "Please refresh the page and register each person separately." : fields.email?.[0] ?? "Please check your details.";
    return NextResponse.json({ error, fields }, { status: 422 });
  }
  if (parsed.data.website) return apiError("Please try again.", 400);
  if (!parsed.data.event_start) return apiError("Please reload this page to get the latest event dates before registering.", 409);
  if (!parsed.data.turnstile_token) return apiError("Please complete the anti-spam check and try again.", 422);
  const mobile = normalizeMobileNumber(`+91${registrationMobileDigits(parsed.data.mobile_number)}`);
  if (!mobile) return NextResponse.json({ error: "Enter a valid 10-digit mobile number.", fields: { mobile_number: ["Enter a valid 10-digit mobile number."] } }, { status: 422 });

  try {
    const supabase = createSupabaseServiceClient();
    // A whole parish may register over one Wi-Fi connection. Limit bursts at
    // the network level and repeated verified submissions per mobile number.
    const { data: allowed, error: rateError } = await supabase.rpc("consume_rate_limit", {
      p_key_hash: hashRateKey(`registration-network:${getClientAddress(request)}`), p_limit: 600, p_window_seconds: 60,
    });
    if (rateError) return apiError("Registration is temporarily unavailable. Please try again.", 503);
    if (allowed !== true) return apiError("Too many registration attempts. Please wait a little and try again.", 429);
    if (!await verifyTurnstile(parsed.data.turnstile_token, request)) return apiError("Please complete the anti-spam check and try again.", 422);

    const recoveryCode = parsed.data.recovery_code ?? createRecoveryCode();
    const token = bookingQrToken(recoveryCode, 0);
    const { data, error } = await supabase.rpc("register_for_schedule", {
      p_start_date: parsed.data.event_start,
      p_mobile_number: mobile,
      p_mobile_key: hashRateKey(`registration-mobile:${mobile}`),
      p_full_name: parsed.data.full_name,
      p_age: typeof parsed.data.age === "number" ? parsed.data.age : null,
      p_parish_id: parsed.data.parish_id,
      p_parish_name: parsed.data.parish_name ?? null,
      p_event_days: parsed.data.event_days,
      p_rules_version: parsed.data.rules_version,
      p_qr_token_hash: hashQrToken(token),
    });
    if (error) return apiError("Registration could not be completed. Please try again later.", 503);
    const result = data as { status?: string; id?: string; registration_number?: string } | null;
    if (result?.status !== "created" || !result.registration_number) {
      const status = result?.status ?? "unavailable";
      if (status === "rate_limit") return apiError("Too many registration attempts for this mobile number. Please try again later.", 429);
      if (status === "inactive_parish") return apiError("Choose an active parish.", 422);
      if (status === "rules_changed") return apiError("The event rules have changed. Review and accept the current rules before registering.", 409);
      if (status === "dates_changed") return apiError("The event dates have changed. Please review the new dates and select your days again.", 409);
      if (status === "unavailable") return apiError(registrationMessages.unavailable, 503);
      return apiError(registrationMessages[status] ?? registrationMessages.unavailable, ["full", "duplicate", "mobile_limit"].includes(status) ? 409 : 400);
    }
    const email = parsed.data.email;
    const id = result.id;
    if (id) {
      after(async () => {
        await deliverPassEmail(supabase, id, { email, code: recoveryCode });
      });
    }
    return NextResponse.json({
      registration_number: result.registration_number,
      full_name: parsed.data.full_name,
      token,
      recovery_code: recoveryCode,
    }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError("Registration could not be completed. Please try again later.", 503);
  }
}
