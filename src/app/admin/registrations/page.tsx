import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminRegistrations } from "@/components/admin-registrations";
import { requireAdminPage } from "@/lib/page-auth";
import { getAllParishes, getPublicEvent } from "@/lib/event";

export const dynamic = "force-dynamic";

export default async function RegistrationsPage() {
  const [profile, event, allParishes] = await Promise.all([requireAdminPage(), getPublicEvent(), getAllParishes()]);
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Attendee management" title="Registrations" description="Search, update, export or manually add guest registrations." /><AdminRegistrations event={event} allParishes={allParishes} /></AdminShell>;
}
