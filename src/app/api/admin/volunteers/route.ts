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
    const { data, error: dbError } = await supabase.from("profiles").select("id, full_name, email, role, shared_volunteer, active, created_at").order("shared_volunteer", { ascending: false }).order("created_at", { ascending: false }).limit(500);
    if (dbError) return apiError("Volunteer accounts could not be loaded.", 503);
    return NextResponse.json({ volunteers: data ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Volunteer accounts could not be loaded.", 503); }
}

export async function POST(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Volunteer account setup is unavailable.", 503);
  const parsed = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
  }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Enter a valid email and a password of 12 to 128 characters.", 422);

  try {
    const supabase = createSupabaseServiceClient();
    const findShared = () => supabase.from("profiles").select("id").eq("shared_volunteer", true).maybeSingle();
    const existing = await findShared();
    if (existing.error) return apiError("Volunteer account setup is unavailable.", 503);
    if (existing.data) return apiError("The shared volunteer account already exists.", 409);

    const { data, error: createError } = await supabase.auth.admin.createUser({
      email: parsed.data.email.toLowerCase(),
      password: parsed.data.password,
      email_confirm: true,
      app_metadata: { olvc_shared_volunteer: true },
    });
    if (createError || !data.user) {
      if ((await findShared()).data) return apiError("The shared volunteer account already exists.", 409);
      if (createError?.code === "email_exists" || createError?.code === "user_already_exists") {
        return apiError("This email belongs to another account. Choose a dedicated team email.", 409);
      }
      if (createError?.code === "weak_password") return apiError("Choose a stronger password.", 422);
      return apiError("The shared volunteer account could not be created.", 503);
    }
    await writeAudit(supabase, profile.id, "create_shared_volunteer", "profile", data.user.id);
    return NextResponse.json({ ok: true }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("The shared volunteer account could not be created.", 503); }
}

export async function PATCH(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  const parsed = z.object({ id: z.string().uuid(), active: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return apiError("Choose a valid staff account.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const { data, error: updateError } = await supabase.from("profiles").update({ active: parsed.data.active })
      .eq("id", parsed.data.id).in("role", ["volunteer", "coordinator"]).select("id").maybeSingle();
    if (updateError) return apiError("Staff access could not be updated.", 503);
    if (!data) return apiError("Only volunteer and coordinator accounts can be updated here.", 403);
    await writeAudit(supabase, profile.id, parsed.data.active ? "activate_profile" : "deactivate_profile", "profile", parsed.data.id);
    return NextResponse.json({ ok: true });
  } catch { return apiError("Staff access could not be updated.", 503); }
}
