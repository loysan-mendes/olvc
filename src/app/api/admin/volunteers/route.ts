import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";
import { writeAudit } from "@/lib/admin";

export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Volunteer accounts are unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const { data, error: dbError } = await supabase.from("profiles").select("id, full_name, email, role, active, created_at").order("created_at", { ascending: false }).limit(500);
    if (dbError) return apiError("Volunteer accounts could not be loaded.", 503);
    return NextResponse.json({ volunteers: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Volunteer accounts could not be loaded.", 503); }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Volunteer invitations are unavailable.", 503);
  const parsed = z.object({ email: z.string().trim().email().max(254), full_name: z.string().trim().min(2).max(120) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Enter a valid name and email address.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || request.nextUrl.origin;
    let redirectOrigin: string;
    try {
      const redirectUrl = new URL(siteUrl);
      const localHost = ["localhost", "127.0.0.1", "[::1]"].includes(redirectUrl.hostname) || redirectUrl.hostname.endsWith(".localhost");
      if (process.env.NODE_ENV === "production" && (redirectUrl.protocol !== "https:" || localHost)) {
        return apiError("Set NEXT_PUBLIC_SITE_URL to the deployed HTTPS domain before inviting staff.", 503);
      }
      redirectOrigin = redirectUrl.origin;
    } catch {
      return apiError("The staff invitation redirect URL is invalid.", 503);
    }
    const { data, error: inviteError } = await supabase.auth.admin.inviteUserByEmail(parsed.data.email.toLowerCase(), { redirectTo: `${redirectOrigin}/admin/login`, data: { full_name: parsed.data.full_name } });
    if (inviteError || !data.user) return apiError("The invitation could not be sent. Check whether this email is already registered.", 409);
    const { error: profileError } = await supabase.from("profiles").upsert({ id: data.user.id, full_name: parsed.data.full_name, email: parsed.data.email.toLowerCase(), role: "volunteer", active: true });
    if (profileError) return apiError("The invitation was sent, but the staff profile could not be prepared. Contact the system administrator.", 503);
    await writeAudit(supabase, profile.id, "invite_volunteer", "profile", data.user.id, { role: "volunteer" });
    return NextResponse.json({ ok: true }, { status: 201 });
  } catch { return apiError("The invitation could not be sent.", 503); }
}

export async function PATCH(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  const parsed = z.object({ id: z.string().uuid(), active: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Choose a valid staff account.", 422);
  if (parsed.data.id === profile.id && !parsed.data.active) return apiError("You cannot deactivate your own administrator account.", 409);
  try {
    const supabase = createSupabaseServiceClient();
    const { error: updateError } = await supabase.from("profiles").update({ active: parsed.data.active }).eq("id", parsed.data.id);
    if (updateError) return apiError("Staff access could not be updated.", 503);
    await writeAudit(supabase, profile.id, parsed.data.active ? "activate_profile" : "deactivate_profile", "profile", parsed.data.id);
    return NextResponse.json({ ok: true });
  } catch { return apiError("Staff access could not be updated.", 503); }
}
