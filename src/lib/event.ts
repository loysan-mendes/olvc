import { OTHER_PARISH_ID } from "@/lib/parish";
import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { hasPassEmailConfig, hasServiceConfig, hasSupabaseConfig, hasTurnstileConfig, publicSupabaseKey, requiredEnv } from "@/lib/env";
import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";

export type EventSettings = {
  id: string;
  church_name: string;
  event_name: string;
  event_description: string | null;
  visiting_priest_name: string | null;
  visiting_priest_details: string | null;
  venue: string | null;
  start_date: string | null;
  end_date: string | null;
  timezone: string;
  capacity: number;
  registration_open: boolean;
  contact_email: string | null;
  contact_phone: string | null;
  logo_url: string | null;
  optional_fields: { email: boolean; parish_name: boolean; age: boolean };
  rules_version?: number;
  event_days?: string[];
  parishes?: Array<{ id: string; parish_name: string; parish_code?: string; active?: boolean }>;
  all_parishes?: Array<{ id: string; parish_name: string; parish_code?: string; active: boolean }>;
  event_rules?: string[];
  total_registrations?: number;
  available_slots?: number;
};

export const defaultEvent: Omit<EventSettings, "id"> = {
  church_name: "Our Lady of Visitation Church",
  event_name: "Special Spiritual Gathering",
  event_description: "A three-day spiritual gathering with a visiting priest. Further event details will be shared by the parish.",
  visiting_priest_name: null,
  visiting_priest_details: null,
  venue: null,
  start_date: null,
  end_date: null,
  timezone: "Asia/Kolkata",
  capacity: 2000,
  registration_open: false,
  contact_email: null,
  contact_phone: null,
  logo_url: null,
  optional_fields: { email: false, parish_name: false, age: false },
  rules_version: 1,
  event_days: [],
  parishes: [],
  event_rules: [],
};

export async function readPublicEvent(): Promise<EventSettings | null> {
  if (!hasSupabaseConfig()) return null;
  // ISR caches the finished public page. Each regeneration reads fresh data
  // and throws on failure so the CDN can continue serving the previous page.
  const supabase = createClient(requiredEnv("NEXT_PUBLIC_SUPABASE_URL"), publicSupabaseKey()!, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store" }) },
  });
  const [summary, parishes] = await Promise.all([
    supabase.rpc("get_public_event_summary").maybeSingle(),
    supabase.from("parishes").select("id, parish_code, parish_name").eq("active", true).order("parish_name"),
  ]);
  if (summary.error || parishes.error) throw new Error("Public event details are unavailable.");
  if (!summary.data) return null;
  const event = summary.data as unknown as EventSettings;
  const rules = await supabase.from("event_rule_versions").select("rules").eq("version", event.rules_version ?? 1).single();
  if (rules.error) throw new Error("Published event rules are unavailable.");
  const dates: string[] = [];
  if (event.start_date && event.end_date) {
    const start = new Date(`${event.start_date}T12:00:00Z`);
    for (let i = 0; i < 3; i++) {
      const date = new Date(start);
      date.setUTCDate(date.getUTCDate() + i);
      dates.push(date.toISOString().slice(0, 10));
    }
  }
  const ruleRows = Array.isArray(rules.data.rules) ? rules.data.rules as Array<{ text?: string }> : [];
  return {
    ...event,
    registration_open: event.registration_open && hasTurnstileConfig() && hasPassEmailConfig(),
    event_days: dates,
    parishes: parishes.data.sort((a, b) => Number(a.id === OTHER_PARISH_ID) - Number(b.id === OTHER_PARISH_ID)),
    event_rules: ruleRows.map((rule) => rule.text ?? "").filter(Boolean),
  };
}

export function refreshPublicEventPages() {
  revalidatePath("/");
  revalidatePath("/register");
  revalidatePath("/api/availability");
}

export async function getPublicEvent(): Promise<EventSettings | null> {
  try {
    return await readPublicEvent();
  } catch {
    return null;
  }
}

export async function getAllParishes(): Promise<Array<{ id: string; parish_code: string; parish_name: string; active: boolean }>> {
  if (!hasServiceConfig()) return [];
  try {
    const supabase = createSupabaseServiceClient();
    const { data } = await supabase.from("parishes").select("id, parish_code, parish_name, active").order("parish_name");
    return data ?? [];
  } catch {
    return [];
  }
}
