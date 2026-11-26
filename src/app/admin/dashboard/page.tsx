import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminDashboard } from "@/components/admin-dashboard";
import { requireAdminPage } from "@/lib/page-auth";

export default async function DashboardPage() {
  const profile = await requireAdminPage();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Event overview" title={`Good day, ${profile.full_name.split(" ")[0]}.`} description="A clear view of registrations and attendance." /><AdminDashboard /></AdminShell>;
}
