import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/env";
import { z } from "zod";
import { apiError } from "@/lib/security/request";

export type UserProfile = { id: string; full_name: string; role: "admin" | "volunteer" | "coordinator"; active: boolean; parish_id: string | null };

export function canSignIn(profile: { role: string; active: boolean; shared_volunteer: boolean }) {
  return profile.active && (profile.role === "admin" || profile.role === "coordinator" ||
    (profile.role === "volunteer" && profile.shared_volunteer));
}

const staffSession = z.object({
  id: z.string().uuid(), full_name: z.string(), active: z.literal(true),
  role: z.enum(["admin", "coordinator", "volunteer"]), parish_id: z.string().uuid().nullable(),
  shared_volunteer: z.boolean(), enrolled: z.boolean(), needs_mfa: z.boolean(),
});

// The database checks the signed caller, active session, staff role and MFA
// together. No profile data or assurance level comes from browser storage.
export async function readStaffSession(client: Awaited<ReturnType<typeof createSupabaseServerClient>>) {
  const { data, error } = await client.rpc("get_staff_session");
  const parsed = staffSession.safeParse(data);
  if (error || !parsed.success || !canSignIn(parsed.data)) return null;
  if (parsed.data.role === "admin" && !parsed.data.enrolled && !parsed.data.needs_mfa) return null;
  return parsed.data;
}

export async function getStaffSession() {
  if (!hasSupabaseConfig()) return null;
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) return null;
  const staff = await readStaffSession(client);
  return staff?.id === user.id ? staff : null;
}

export async function getUserProfile(): Promise<UserProfile | null> {
  const session = await getStaffSession();
  return session && !session.needs_mfa ? session : null;
}

export async function requireApiRole(roles: Array<UserProfile["role"]>) {
  const profile = await getUserProfile();
  if (!profile) return { profile: null, error: apiError("Please sign in to continue.", 401) };
  if (!roles.includes(profile.role)) return { profile: null, error: apiError("You do not have access to this action.", 403) };
  return { profile, error: null };
}
