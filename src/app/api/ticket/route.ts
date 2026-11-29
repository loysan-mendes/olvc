import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { hasServiceConfig } from "@/lib/env";
import { hashQrToken, parseQrPayload } from "@/lib/security/qr";
import { apiError, requireSameOrigin } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!hasServiceConfig()) return apiError("Tickets are temporarily unavailable.", 503);
  const body = await request.json().catch(() => null);
  const parsed = z.object({ token: z.string().min(30).max(100) }).safeParse(body);
  if (!parsed.success) return apiError("Ticket not found.", 404);
  const token = parseQrPayload(parsed.data.token) ?? parsed.data.token;
  try {
    const supabase = createSupabaseServiceClient();
    const { data: registration, error: lookupError } = await supabase.from("registrations")
      .select("id, full_name, registration_number, status, qr_revoked_at, registered_at, parish_name, accepted_rules_version")
      .eq("qr_token_hash", hashQrToken(token)).maybeSingle();
    if (lookupError) return apiError("Ticket details are temporarily unavailable.", 503);
    if (!registration || registration.status !== "confirmed" || registration.qr_revoked_at) return apiError("Ticket not found or no longer valid.", 404);
    const [event, days, acceptedRules] = await Promise.all([
      supabase.rpc("get_public_event_summary").maybeSingle(),
      supabase.from("registration_days").select("event_date").eq("registration_id", registration.id).order("event_date", { ascending: true }),
      registration.accepted_rules_version ? supabase.from("event_rule_versions").select("rules").eq("version", registration.accepted_rules_version).single() : Promise.resolve({ data: null, error: null }),
    ]);
    if (event.error || !event.data || days.error || acceptedRules.error) return apiError("Ticket details are temporarily unavailable.", 503);
    return NextResponse.json({ registration: { ...registration, event_days: days.data.map((day) => day.event_date), accepted_rules: acceptedRules.data?.rules ?? [] }, event: event.data }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError("Ticket details are temporarily unavailable.", 503);
  }
}
