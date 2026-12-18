import { redirect } from "next/navigation";
import { AdminShell, PageHeading } from "@/components/admin-shell";
import { VolunteerScanner } from "@/components/scanner";
import { getUserProfile } from "@/lib/auth";

export default async function ScannerPage() {
  const profile = await getUserProfile();
  if (!profile) redirect("/admin/login");
  if (profile.role === "coordinator") redirect("/coordinator/dashboard");
  return <AdminShell name={profile.full_name} role={profile.role}><PageHeading eyebrow="Volunteer entry" title="Guest check-in" description="Verify each guest once per event day." /><VolunteerScanner name={profile.full_name} /></AdminShell>;
}
