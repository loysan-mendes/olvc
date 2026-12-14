import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { TicketData } from "@/lib/pass-pdf";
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
        p_key_hash: hashRateKey(`pass-recovery:${getClientAddress(request)}`), p_limit: 1800, p_window_seconds: 60,
      });
      if (rate.error) return apiError("Ticket details are temporarily unavailable.", 503);
      if (rate.data !== true) return apiError("Too many attempts. Please wait a minute and try again.", 429);
    }
    const tokens = recovery
      ? Array.from({ length: BOOKING_RECOVERY_SLOTS }, (_, index) => bookingQrToken(credentials.recovery_code, index))
      : [parseQrPayload(credentials.token) ?? credentials.token];
    const hashes = tokens.map(hashQrToken);
    const { data, error } = await supabase.rpc("get_pass_details", { p_hashes: hashes });
    type PassRow = TicketData["registration"] & { qr_token_hash: string };
    const details = data as { registrations: PassRow[]; event: TicketData["event"] } | null;
    if (error || !details?.event || !Array.isArray(details.registrations) ||
        details.registrations.some(row => row.accepted_rules_version && !Array.isArray(row.accepted_rules))) {
      return apiError("Ticket details are temporarily unavailable.", 503);
    }
    const byHash = new Map(details.registrations.map(({ qr_token_hash, ...registration }) =>
      [qr_token_hash, registration] as const));
    const passes = hashes.flatMap((hash, index) => {
      const registration = byHash.get(hash);
      return registration ? [{ token: tokens[index], registration }] : [];
    });
    if (!passes.length) return apiError("No active passes were found. Check your latest pass link or contact the parish office.", 404);
    const payload = recovery ? { passes, event: details.event } : { registration: passes[0].registration, event: details.event };
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError("Ticket details are temporarily unavailable.", 503);
  }
}
