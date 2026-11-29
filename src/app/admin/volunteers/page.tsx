import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminVolunteers } from "@/components/admin-volunteers";
import { requireAdminPage } from "@/lib/page-auth";

export default async function VolunteersPage() {
  const profile = await requireAdminPage();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="People & access" title="Volunteers" description="Manage the shared scanner login and staff access." /><AdminVolunteers currentId={profile.id} /></AdminShell>;
}
