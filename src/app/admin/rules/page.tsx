import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminRules } from "@/components/admin-rules";
import { requireAdminPage } from "@/lib/page-auth";

export default async function RulesPage() {
  const profile = await requireAdminPage();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Attendee guidance" title="Event rules" description="Edit the rules shown during registration and on each downloadable pass." /><AdminRules /></AdminShell>;
}
