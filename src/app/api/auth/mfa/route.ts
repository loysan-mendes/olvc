import { NextRequest, NextResponse } from "next/server";
import QRCode from "qrcode";
import { z } from "zod";
import { readStaffSession } from "@/lib/auth";
import { apiError, hashRateKey, requireSameOrigin } from "@/lib/security/request";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";

const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enroll") }),
  z.object({ action: z.literal("verify"), factorId: z.uuid().optional(), code: z.string().regex(/^\d{6}$/) }),
]);
const noStore = { headers: { "Cache-Control": "private, no-store" } };

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const body = input.safeParse(await request.json().catch(() => null));
  if (!body.success) return apiError("Enter the six digits from your authenticator app.", 422);
  try {
    const client = await createSupabaseServerClient();
    const staff = await readStaffSession(client);
    if (!staff || staff.role !== "admin") return apiError("Sign in as an administrator first.", 403);
    if (!staff.needs_mfa) return NextResponse.json({ verified: true }, noStore);

    const action = body.data.action;
    const limit = await createSupabaseServiceClient().rpc("consume_rate_limit", {
      p_key_hash: hashRateKey(`admin-mfa:${action}:${staff.id}`),
      p_limit: action === "enroll" ? 4 : 8, p_window_seconds: 600,
    });
    if (limit.error) return apiError("Verification is temporarily unavailable.", 503);
    if (limit.data !== true) return apiError("Too many attempts. Try again in ten minutes.", 429);

    const mfa = client.auth.mfa;
    if (body.data.action === "enroll") {
      if (staff.enrolled) return apiError("An authenticator is already set up. Reload this page.", 409);
      const { data, error } = await mfa.enroll({ factorType: "totp", issuer: "OLVC Admin" });
      if (error || !data) return apiError("Could not start setup. Sign in again and retry.", 503);
      // Generate locally so the authenticator secret never goes to a QR service.
      const qr = await QRCode.toDataURL(data.totp.uri, { width: 260, margin: 4 });
      return NextResponse.json({ factorId: data.id, qr, secret: data.totp.secret }, noStore);
    }

    let factorId = body.data.factorId;
    if (staff.enrolled) {
      const factors = await mfa.listFactors();
      if (factors.error) return apiError("Could not load your authenticator. Try again.", 503);
      // Never allow an unverified factor to replace a previously verified one.
      factorId = factors.data.totp[0]?.id;
    }
    if (!factorId) return apiError("Reload this page to start setup.", 409);
    const verified = await mfa.challengeAndVerify({ factorId, code: body.data.code });
    if (verified.error) return apiError("The code was invalid or expired. Enter a new code.", 401);
    const current = await readStaffSession(client);
    if (current?.id !== staff.id || current.needs_mfa || !current.enrolled) {
      return apiError("Sign in again to finish verification.", 403);
    }
    return NextResponse.json({ verified: true }, noStore);
  } catch {
    return apiError("Could not complete verification. Please sign in again.", 503);
  }
}
