import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hashQrToken, parseQrPayload } from "@/lib/security/qr";
import { apiError, requireSameOrigin } from "@/lib/security/request";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { error: authError } = await requireApiRole(["admin", "volunteer"]);
  if (authError) return authError;
  const body = await request.json().catch(() => null);
  const parsed = z.object({
    qr: z.string().min(1).max(160), station: z.string().max(120).optional(), scan_request_id: z.string().uuid().optional(),
  }).safeParse(body);
  if (!parsed.success) return apiError("QR code could not be read.", 422);
  const token = parseQrPayload(parsed.data.qr);
  if (!token) return NextResponse.json({ status: "invalid" }, { headers: { "Cache-Control": "no-store" } });
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.rpc("check_in_attendee", {
      p_qr_token_hash: hashQrToken(token),
      p_scanner_station: parsed.data.station?.trim() || null,
      ...(parsed.data.scan_request_id ? { p_scan_request_id: parsed.data.scan_request_id } : {}),
    });
    if (error) return apiError("Entry could not be verified. Check your connection and try again.", 503);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return apiError("Entry could not be verified. Check your connection and try again.", 503);
  }
}
