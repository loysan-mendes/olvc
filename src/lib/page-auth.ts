import { redirect } from "next/navigation";
import { getStaffSession } from "@/lib/auth";

export async function requireAdminPage() {
  const profile = await getStaffSession();
  if (!profile) redirect("/admin/login");
  if (profile.role !== "admin") redirect("/scanner");
  if (profile.needs_mfa) redirect("/admin/mfa");
  return profile;
}
