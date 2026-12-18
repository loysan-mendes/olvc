import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireApiRole } from "@/lib/auth";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { apiError, requireSameOrigin } from "@/lib/security/request";
import { hasPassEmailConfig, hasServiceConfig, hasTurnstileConfig } from "@/lib/env";
import { writeAudit } from "@/lib/admin";
import { eventEndDate } from "@/lib/format";
import { refreshPublicEventPages } from "@/lib/event";

export const dynamic = "force-dynamic";

export async function GET() {
  const { error } = await requireApiRole(["admin"]);
  if (error) return error;
  if (!hasServiceConfig()) return apiError("Event settings are unavailable.", 503);
  const supabase = createSupabaseServiceClient();
  const { data, error: dbError } = await supabase.from("events").select("*").eq("is_current", true).maybeSingle();
  if (dbError || !data) return apiError("Event settings could not be loaded.", 503);
  return NextResponse.json({ event: data }, { headers: { "Cache-Control": "no-store" } });
}

const settingsSchema = z.object({
  updated_at: z.iso.datetime({ offset: true }),
  church_name: z.string().trim().min(2).max(120),
  event_name: z.string().trim().min(2).max(160),
  event_description: z.string().trim().max(3000),
  visiting_priest_name: z.string().trim().max(120),
  visiting_priest_details: z.string().trim().max(1000),
  venue: z.string().trim().max(300),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal("")),
  timezone: z.string().trim().min(1).max(100),
  capacity: z.coerce.number().int().min(1).max(2000),
  registration_open: z.boolean(),
  contact_email: z.union([z.string().trim().email().max(254), z.literal("")]),
  contact_phone: z.string().trim().max(30),
  logo_url: z.union([z.string().url().max(1000), z.literal("")]),
  optional_fields: z.object({ email: z.boolean(), parish_name: z.boolean(), age: z.boolean() }),
});

export async function PUT(request: NextRequest) {
  const originError = requireSameOrigin(request);
  if (originError) return originError;
  const { profile, error } = await requireApiRole(["admin"]);
  if (error || !profile) return error;
  if (!hasServiceConfig()) return apiError("Event settings are unavailable.", 503);
  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Please correct the highlighted event settings.", fields: parsed.error.flatten().fieldErrors }, { status: 422 });
  const { updated_at, ...value } = parsed.data;
  if (value.registration_open && !hasPassEmailConfig()) return apiError("Configure pass email delivery before opening registration.", 422);
  if (value.registration_open && !hasTurnstileConfig()) return apiError("Configure both Turnstile keys before opening registration.", 422);
  if (Boolean(value.start_date) !== Boolean(value.end_date)) return apiError("Choose both the start and end date.", 422);
  if (value.start_date && eventEndDate(value.start_date) !== value.end_date) {
    return apiError("Choose three consecutive event dates.", 422);
  }
  if (value.registration_open && !value.start_date) return apiError("Set the event dates before opening registration.", 422);
  try { new Intl.DateTimeFormat("en", { timeZone: value.timezone }); }
  catch { return apiError("Choose a valid event timezone.", 422); }
  if (value.logo_url && new URL(value.logo_url).protocol !== "https:") return apiError("The church logo must use an HTTPS URL.", 422);
  try {
    const supabase = createSupabaseServiceClient();
    const update = {
      ...value,
      optional_fields: { ...value.optional_fields, email: false, parish_name: false },
      start_date: value.start_date || null,
      end_date: value.end_date || null,
      contact_email: value.contact_email.toLowerCase() || null,
      contact_phone: value.contact_phone || null,
      logo_url: value.logo_url || null,
      visiting_priest_name: value.visiting_priest_name || null,
      visiting_priest_details: value.visiting_priest_details || null,
      venue: value.venue || null,
      event_description: value.event_description || null,
    };
    const { data, error: updateError } = await supabase.from("events").update(update)
      .eq("is_current", true).eq("updated_at", updated_at).select().maybeSingle();
    if (!updateError && !data) return apiError("Another change was saved. Refresh the page before editing settings again.", 409);
    if (updateError?.code === "OV005") return apiError("Some selected days are outside the event dates. Review registrations before rescheduling.", 409);
    if (updateError?.code === "OV001") return apiError("Capacity cannot be lower than the number of confirmed registrations.", 409);
    if (updateError?.code === "OV002") return apiError("Event dates cannot be changed after check-ins have been recorded, or cleared while registrations have selected days.", 409);
    if (updateError || !data) return apiError("Event settings could not be saved.", 503);
    refreshPublicEventPages();
    await writeAudit(supabase, profile.id, "update_event_settings", "event", data.id, { fields: Object.keys(update) });
    return NextResponse.json({ event: data });
  } catch { return apiError("Event settings could not be saved.", 503); }
}
