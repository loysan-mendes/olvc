import { redirect } from "next/navigation";
import { getUserProfile } from "@/lib/auth";

export async function requireCoordinatorPage() {
  const profile = await getUserProfile();
  if (!profile) redirect("/coordinator/login");
  if (profile.role === "admin") redirect("/admin/dashboard");
  if (profile.role === "volunteer") redirect("/scanner");
  if (profile.role !== "coordinator" || !profile.parish_id) redirect("/coordinator/login");
  return profile;
}
