import type { SupabaseClient } from "@supabase/supabase-js";

export async function writeAudit(
  supabase: SupabaseClient,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  metadata: Record<string, unknown> = {},
) {
  const { error } = await supabase.from("audit_logs").insert({ actor_id: actorId, action, target_type: targetType, target_id: targetId, metadata });
  if (error) {
    // Keep the already-committed admin action successful, but make the audit gap visible in server logs.
    console.error("Audit log insert failed", { action, targetType });
  }
}
