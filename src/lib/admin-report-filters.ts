import type { SupabaseClient } from "@supabase/supabase-js";

export function attendeeSearch(params: URLSearchParams) {
  const query = (params.get("q") ?? "").trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}+@.\-'\s]/gu, "");
  return query ? `full_name.ilike.%${query}%,mobile_number.ilike.%${query}%,registration_number.ilike.%${query}%` : "";
}

// Keep the table and the full CSV on the same filters. Only the table paginates.
export function registrationReport(db: SupabaseClient, params: URLSearchParams) {
  const search = attendeeSearch(params);
  const parishId = params.get("parish_id");
  const status = params.get("status");
  if (parishId && !/^[0-9a-f-]{36}$/i.test(parishId)) return null;
  if (status && !["confirmed", "cancelled", "all"].includes(status)) return null;
  let query = db.from("registrations").select(
    "id, registration_number, full_name, mobile_number, parish_name, parish_id, age, status, qr_revoked_at, registered_at, assistance_required, duplicate_mobile_override, duplicate_override_reason, cancellation_reason, accepted_rules_version, rules_accepted_at, registration_days(event_date)",
    { count: "exact" },
  );
  if (status === "confirmed" || status === "cancelled") query = query.eq("status", status);
  if (parishId) query = query.eq("parish_id", parishId);
  if (params.get("assistance_only") === "1") query = query.not("assistance_required", "is", null);
  if (search) query = query.or(search);
  return query;
}
