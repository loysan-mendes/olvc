import { PageHeading } from "@/components/admin-shell";
import { CoordinatorShell } from "@/components/coordinator-shell";
import { CoordinatorAttendance } from "@/components/coordinator-attendance";
import { requireCoordinatorPage } from "@/lib/coordinator-auth";
import { getPublicEvent } from "@/lib/event";

export const dynamic = "force-dynamic";
export default async function CoordinatorAttendancePage() {
  const profile = await requireCoordinatorPage(); const event = await getPublicEvent();
  return <CoordinatorShell name={profile.full_name}><PageHeading eyebrow="Parish attendance" title="Attendance" description="Review check-ins for your parish by event date." /><CoordinatorAttendance event={event} /></CoordinatorShell>;
}
