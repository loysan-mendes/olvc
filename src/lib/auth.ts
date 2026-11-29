import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/env";
import { apiError } from "@/lib/security/request";

export type UserProfile = { id: string; full_name: string; role: "admin" | "volunteer" | "coordinator"; active: boolean; parish_id: string | null };

export function canSignIn(profile: { role: string; active: boolean; shared_volunteer: boolean }) {
  return profile.active && (profile.role === "admin" || profile.role === "coordinator" ||
    (profile.role === "volunteer" && profile.shared_volunteer));
}

export async function getUserProfile(): Promise<UserProfile | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("id, full_name, role, active, parish_id, shared_volunteer").eq("id", user.id).maybeSingle();
  if (!profile || !canSignIn(profile)) return null;
  return profile as UserProfile;
}

export async function requireApiRole(roles: Array<UserProfile["role"]>) {
  const profile = await getUserProfile();
  if (!profile) return { profile: null, error: apiError("Please sign in to continue.", 401) };
  if (!roles.includes(profile.role)) return { profile: null, error: apiError("You do not have access to this action.", 403) };
  return { profile, error: null };
}
