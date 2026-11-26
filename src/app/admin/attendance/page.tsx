import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminAttendance } from "@/components/admin-attendance";
import { requireAdminPage } from "@/lib/page-auth";
import { getPublicEvent } from "@/lib/event";

export const dynamic = "force-dynamic";

export default async function AttendancePage() {
  const profile = await requireAdminPage(); const event = await getPublicEvent();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Entry reports" title="Attendance" description="Review verified entries and duplicate scan attempts by event day." /><AdminAttendance event={event} /></AdminShell>;
}
