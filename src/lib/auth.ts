import { createSupabaseServerClient } from "@/lib/supabase/server";
import { hasSupabaseConfig } from "@/lib/env";
import { apiError } from "@/lib/security/request";

export type UserProfile = { id: string; full_name: string; role: "admin" | "volunteer" | "coordinator"; active: boolean; parish_id: string | null };

export async function getUserProfile(): Promise<UserProfile | null> {
  if (!hasSupabaseConfig()) return null;
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data: profile } = await supabase.from("profiles").select("id, full_name, role, active, parish_id").eq("id", user.id).maybeSingle();
  if (!profile || !profile.active) return null;
  return profile as UserProfile;
}

export async function requireApiRole(roles: Array<UserProfile["role"]>) {
  const profile = await getUserProfile();
  if (!profile) return { profile: null, error: apiError("Please sign in to continue.", 401) };
  if (!roles.includes(profile.role)) return { profile: null, error: apiError("You do not have access to this action.", 403) };
  return { profile, error: null };
}
