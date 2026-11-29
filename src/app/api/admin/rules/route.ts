import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";
import { refreshPublicEventPages } from "@/lib/event";

export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Event rules are unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const [{ data: event }, { data: rules }, { data: versions }] = await Promise.all([
      supabase.from("events").select("rules_version").eq("is_current", true).maybeSingle(),
      supabase.from("event_rules").select("id, rule_text, display_order").eq("active", true).order("display_order"),
      supabase.from("event_rule_versions").select("version, published_at").order("version", { ascending: false }).limit(10),
    ]);
    if (!event) return apiError("Event rules could not be loaded.", 503);
    return NextResponse.json({ rules: rules ?? [], rules_version: event.rules_version, versions: versions ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Event rules could not be loaded.", 503); }
}

export async function PUT(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Event rules are unavailable.", 503);
  const parsed = z.object({ rules: z.array(z.string().trim().min(3).max(500)).min(1).max(40), publish: z.boolean() }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Keep between 1 and 40 rules, each between 3 and 500 characters." }, { status: 422 });
  try {
    const supabase = createSupabaseServiceClient();
    const { data, error: saveError } = await supabase.rpc("admin_update_event_rules", { p_actor_id: profile.id, p_rules: parsed.data.rules, p_publish: parsed.data.publish });
    if (saveError) return apiError("Event rules could not be saved.", 503);
    const result = data as { status?: string; rules_version?: number };
    if (result.status !== "saved") return apiError("Event rules could not be saved. Check that each rule is at least 3 characters.", 422);
    if (parsed.data.publish) refreshPublicEventPages();
    return NextResponse.json({ ok: true, rules_version: result.rules_version });
  } catch { return apiError("Event rules could not be saved.", 503); }
}
