import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { hasServiceConfig } from "@/lib/env";
import { OTHER_PARISH_ID } from "@/lib/parish";
import { refreshPublicEventPages } from "@/lib/event";

export const dynamic = "force-dynamic";

type ParishStat = {
  parish_id: string; total_registrations: number; confirmed_registrations: number; cancelled_registrations: number;
  selected_days: number; checkins: number; duplicate_exceptions: number; assistance_requests: number;
  daily_statistics: Array<{ date: string; selected: number; checked_in: number }>;
};

export async function GET() {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Parish management is unavailable.", 503);
  try {
    const supabase = createSupabaseServiceClient();
    const [{ data: parishes, error: parishError }, { data: profiles, error: coordinatorError }, { data: stats, error: statsError }] = await Promise.all([
      supabase.from("parishes").select("*").order("parish_code"),
      supabase.from("profiles").select("id, full_name, email, role, parish_id, active").eq("shared_volunteer", false).in("role", ["volunteer", "coordinator"]).order("full_name"),
      supabase.rpc("get_admin_parish_statistics"),
    ]);
    if (parishError || coordinatorError || statsError) return apiError("Parish data could not be loaded.", 503);
    const assignedIds = new Set((parishes ?? []).map((parish) => parish.coordinator_user_id).filter(Boolean));
    const coordinators = (profiles ?? []).filter((person) => person.active || assignedIds.has(person.id));
    const statRows = (stats ?? []) as unknown as ParishStat[];
    const statsByParish = new Map<string, ParishStat>(statRows.map((item: ParishStat) => [item.parish_id, item]));
    const parishRows = (parishes ?? []).map((parish) => {
      const stat = statsByParish.get(parish.id);
      const days = Array.isArray(stat?.daily_statistics) ? stat.daily_statistics : [];
      return { ...parish, stats: {
        registrations: stat?.total_registrations ?? 0, confirmed: stat?.confirmed_registrations ?? 0,
        cancelled: stat?.cancelled_registrations ?? 0, selected: stat?.selected_days ?? 0, checkins: stat?.checkins ?? 0,
        duplicate_exceptions: stat?.duplicate_exceptions ?? 0, assistance_requests: stat?.assistance_requests ?? 0,
        days: Object.fromEntries(days.map((day) => [day.date, { selected: day.selected, checked_in: day.checked_in }])),
      } };
    });
    return NextResponse.json({ parishes: parishRows, coordinators: coordinators ?? [] }, { headers: { "Cache-Control": "no-store" } });
  } catch { return apiError("Parish data could not be loaded.", 503); }
}

const schema = z.object({
  id: z.string().uuid().optional(),
  parish_name: z.string().trim().min(2).max(160),
  coordinator_user_id: z.string().uuid().nullable().optional(),
  coordinator_name: z.string().trim().max(120).optional(),
  coordinator_mobile: z.string().trim().max(30).optional(),
  active: z.boolean().default(true),
});

export async function POST(request: NextRequest) { return saveParish(request); }
export async function PUT(request: NextRequest) { return saveParish(request); }

async function saveParish(request: NextRequest) {
  const originError = requireSameOrigin(request); if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Parish management is unavailable.", 503);
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Check the parish details.", fields: parsed.error.flatten().fieldErrors }, { status: 422 });
  if (parsed.data.id?.toLowerCase() === OTHER_PARISH_ID || parsed.data.parish_name.toLowerCase() === "other") {
    return apiError("Other is reserved for attendees who enter their own parish name.", 422);
  }
  try {
    const supabase = createSupabaseServiceClient();
    const { data, error: saveError } = await supabase.rpc("admin_save_parish", {
      p_actor_id: profile.id, p_parish_id: parsed.data.id ?? null, p_parish_name: parsed.data.parish_name,
      p_coordinator_user_id: parsed.data.coordinator_user_id ?? null, p_coordinator_name: parsed.data.coordinator_name || null,
      p_coordinator_mobile: parsed.data.coordinator_mobile || null, p_active: parsed.data.active,
    });
    if (saveError) return apiError("Parish details could not be saved. Check that the coordinator is active and not assigned elsewhere.", 409);
    const result = data as { status?: string; parish?: unknown };
    if (result.status !== "saved") {
      const message = result.status === "coordinator_already_assigned" ? "This coordinator is already assigned to another parish." : result.status === "not_found" ? "Parish not found." : "Parish details could not be saved.";
      return apiError(message, result.status === "not_found" ? 404 : 409);
    }
    refreshPublicEventPages();
    return NextResponse.json({ parish: result.parish });
  } catch { return apiError("Parish details could not be saved.", 503); }
}
