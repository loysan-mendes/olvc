import { redirect } from "next/navigation";
import { getUserProfile } from "@/lib/auth";

export async function requireAdminPage() {
  const profile = await getUserProfile();
  if (!profile) redirect("/admin/login");
  if (profile.role !== "admin") redirect("/scanner");
  return profile;
}
