import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { hasServiceConfig } from "@/lib/env";
import { BOOKING_RECOVERY_SLOTS, RECOVERY_CODE_PATTERN } from "@/lib/booking";
import { bookingQrToken, hashQrToken, parseQrPayload } from "@/lib/security/qr";
import { apiError, getClientAddress, hashRateKey, requireSameOrigin } from "@/lib/security/request";

export const dynamic = "force-dynamic";

const ticketRequestSchema = z.union([
  z.object({ recovery_code: z.string().trim().regex(RECOVERY_CODE_PATTERN) }),
  z.object({ token: z.string().min(30).max(100) }),
]);

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!hasServiceConfig()) return apiError("Tickets are temporarily unavailable.", 503);
  const body = await request.json().catch(() => null);
  const parsed = ticketRequestSchema.safeParse(body);
  if (!parsed.success) return apiError("Ticket not found.", 404);
  try {
    const supabase = createSupabaseServiceClient();
    const credentials = parsed.data;
    const recovery = "recovery_code" in credentials;
    if (recovery) {
      const rate = await supabase.rpc("consume_rate_limit", {
        p_key_hash: hashRateKey(`pass-recovery:${getClientAddress(request)}`), p_limit: 120, p_window_seconds: 60,
      });
      if (rate.error) return apiError("Ticket details are temporarily unavailable.", 503);
      if (rate.data !== true) return apiError("Too many attempts. Please wait a minute and try again.", 429);
    }
    const tokens = recovery
      ? Array.from({ length: BOOKING_RECOVERY_SLOTS }, (_, index) => bookingQrToken(credentials.recovery_code, index))
      : [parseQrPayload(credentials.token) ?? credentials.token];
    const hashes = tokens.map(hashQrToken);
    const { data: registrations, error: lookupError } = await supabase.from("registrations")
      .select("id, full_name, registration_number, status, qr_revoked_at, registered_at, parish_name, accepted_rules_version, qr_token_hash, registration_days(event_date)")
      .in("qr_token_hash", hashes).eq("status", "confirmed").is("qr_revoked_at", null);
    if (lookupError) return apiError("Ticket details are temporarily unavailable.", 503);
    if (!registrations?.length) return apiError("No active passes were found. Check your latest pass link or contact the parish office.", 404);
    const versions = [...new Set(registrations.flatMap(({ accepted_rules_version }) => accepted_rules_version ? [accepted_rules_version] : []))];
    const [event, acceptedRules] = await Promise.all([
      supabase.rpc("get_public_event_summary").maybeSingle(),
      versions.length ? supabase.from("event_rule_versions").select("version, rules").in("version", versions) : Promise.resolve({ data: [], error: null }),
    ]);
    if (event.error || !event.data || acceptedRules.error || acceptedRules.data?.length !== versions.length) return apiError("Ticket details are temporarily unavailable.", 503);
    const rules = new Map(acceptedRules.data.map((row) => [row.version, row.rules]));
    const byHash = new Map(registrations.map((row) => [row.qr_token_hash, row]));
    const passes = hashes.flatMap((hash, index) => {
      const row = byHash.get(hash);
      if (!row) return [];
      return [{ token: tokens[index], registration: {
        id: row.id, full_name: row.full_name, registration_number: row.registration_number,
        status: row.status, qr_revoked_at: row.qr_revoked_at, registered_at: row.registered_at,
        parish_name: row.parish_name, accepted_rules_version: row.accepted_rules_version,
        event_days: row.registration_days.map((day) => day.event_date).sort(),
        accepted_rules: rules.get(row.accepted_rules_version) ?? [],
      } }];
    });
    const payload = recovery ? { passes, event: event.data } : { registration: passes[0].registration, event: event.data };
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError("Ticket details are temporarily unavailable.", 503);
  }
}
