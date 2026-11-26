import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminParishes } from "@/components/admin-parishes";
import { requireAdminPage } from "@/lib/page-auth";

export default async function ParishesPage() {
  const profile = await requireAdminPage();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Parish management" title="Parishes" description="Create parishes, assign coordinators, and review registration and attendance totals." /><AdminParishes /></AdminShell>;
}
