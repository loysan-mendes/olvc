import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createSupabaseServerClient, createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError, getClientAddress, hashRateKey, requireSameOrigin } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";
import { canSignIn } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  if (!hasServiceConfig()) return apiError("Staff sign-in is not configured.", 503);
  const parsed = z.object({ email: z.string().trim().email().max(254), password: z.string().min(1).max(256) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Enter your email address and password.", 422);
  try {
    const rateLimiter = createSupabaseServiceClient();
    const normalizedEmail = parsed.data.email.toLowerCase();
    const ipLimit = await rateLimiter.rpc("consume_rate_limit", { p_key_hash: hashRateKey(`staff-login-ip:${getClientAddress(request)}`), p_limit: 60, p_window_seconds: 900 });
    if (ipLimit.error) return apiError("Staff sign-in is temporarily unavailable.", 503);
    if (!ipLimit.data) return apiError("Too many sign-in attempts. Wait before trying again.", 429);
    const shared = await rateLimiter.from("profiles").select("id").eq("shared_volunteer", true).eq("email", normalizedEmail).maybeSingle();
    if (shared.error) return apiError("Staff sign-in is temporarily unavailable.", 503);
    const emailLimit = await rateLimiter.rpc("consume_rate_limit", { p_key_hash: hashRateKey(`staff-login-email:${normalizedEmail}`), p_limit: shared.data ? 60 : 10, p_window_seconds: 900 });
    if (emailLimit.error) return apiError("Staff sign-in is temporarily unavailable.", 503);
    if (!emailLimit.data) return apiError("Too many sign-in attempts. Wait before trying again.", 429);
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password: parsed.data.password });
    if (error || !data.user) return apiError("Email or password was not recognized.", 401);
    const { data: profile, error: profileError } = await supabase.from("profiles").select("role, active, shared_volunteer").eq("id", data.user.id).maybeSingle();
    if (profileError || !profile || !canSignIn(profile)) {
      await supabase.auth.signOut({ scope: "local" });
      return apiError("This account is not active for event staff access.", 403);
    }
    return NextResponse.json({ role: profile.role }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Staff sign-in could not be completed.", 503); }
}
