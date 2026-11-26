import { PageHeading } from "@/components/admin-shell";
import { CoordinatorShell } from "@/components/coordinator-shell";
import { CoordinatorRegistrations } from "@/components/coordinator-registrations";
import { requireCoordinatorPage } from "@/lib/coordinator-auth";
import { getPublicEvent } from "@/lib/event";

export const dynamic = "force-dynamic";
export default async function CoordinatorRegistrationsPage() {
  const profile = await requireCoordinatorPage(); const event = await getPublicEvent();
  return <CoordinatorShell name={profile.full_name}><PageHeading eyebrow="Parish attendees" title="Registrations" description="View attendee records from your parish and assist with new registrations." /><CoordinatorRegistrations event={event} /></CoordinatorShell>;
}
