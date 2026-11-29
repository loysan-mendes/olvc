import { createSupabaseServiceClient } from "@/lib/supabase/server";
import { hasTurnstileConfig } from "@/lib/env";

export type AdminOverview = {
  eventName: string;
  startDate: string | null;
  endDate: string | null;
  confirmed: number;
  capacity: number;
  available: number;
  registrationStatus: "Open" | "Closed" | "Full";
  days: { date: string; scheduled: number; checkedIn: number; today: boolean }[];
};

// The calling page verifies the administrator before requesting these counts.
export async function getAdminOverview(): Promise<AdminOverview> {
  const db = createSupabaseServiceClient();
  const [summary, parishes] = await Promise.all([
    db.rpc("get_public_event_summary")
      .select("event_name,start_date,end_date,timezone,capacity,registration_open,total_registrations,available_slots").single(),
    db.from("parishes").select("id").eq("active", true).limit(1),
  ]);
  if (summary.error || !summary.data || parishes.error) throw new Error("Could not load event details.");
  const event = summary.data as {
    event_name: string; start_date: string | null; end_date: string | null; timezone: string;
    capacity: number; registration_open: boolean; total_registrations: number; available_slots: number;
  };
  const dates: string[] = [];
  if (event.start_date && event.end_date) {
    const day = new Date(`${event.start_date}T12:00:00Z`);
    while (day.toISOString().slice(0, 10) <= event.end_date) {
      dates.push(day.toISOString().slice(0, 10));
      day.setUTCDate(day.getUTCDate() + 1);
    }
  }
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: event.timezone }).format(new Date());
  const days = await Promise.all(dates.map(async (date) => {
    const [scheduled, checkedIn] = await Promise.all([
      db.from("registration_days").select("registration_id,registration:registrations!inner(status)", { count: "exact", head: true })
        .eq("event_date", date).eq("registration.status", "confirmed"),
      db.from("check_ins").select("id", { count: "exact", head: true }).eq("event_date", date),
    ]);
    if (scheduled.error || checkedIn.error || scheduled.count === null || checkedIn.count === null) {
      throw new Error("Could not load attendance.");
    }
    return { date, scheduled: scheduled.count, checkedIn: checkedIn.count, today: date === today };
  }));
  const canRegister = event.registration_open && dates.length > 0 && parishes.data.length > 0 && hasTurnstileConfig();
  return {
    eventName: event.event_name, startDate: event.start_date, endDate: event.end_date,
    confirmed: event.total_registrations, capacity: event.capacity, available: event.available_slots,
    registrationStatus: !canRegister ? "Closed" : event.available_slots === 0 ? "Full" : "Open",
    days,
  };
}
