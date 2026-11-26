import { PageHeading } from "@/components/admin-shell";
import { CoordinatorShell } from "@/components/coordinator-shell";
import { CoordinatorDashboard } from "@/components/coordinator-dashboard";
import { requireCoordinatorPage } from "@/lib/coordinator-auth";

export default async function CoordinatorDashboardPage() {
  const profile = await requireCoordinatorPage();
  return <CoordinatorShell name={profile.full_name}><PageHeading eyebrow="Parish overview" title={`Welcome, ${profile.full_name.split(" ")[0]}.`} description="Registrations and attendance for your assigned parish." /><CoordinatorDashboard /></CoordinatorShell>;
}
