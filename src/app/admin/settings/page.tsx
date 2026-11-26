import { AdminShell, PageHeading } from "@/components/admin-shell";
import { AdminSettings } from "@/components/admin-settings";
import { requireAdminPage } from "@/lib/page-auth";
import { hasTurnstileConfig } from "@/lib/env";

export default async function SettingsPage() {
  const profile = await requireAdminPage();
  return <AdminShell name={profile.full_name} role="admin"><PageHeading eyebrow="Event configuration" title="Event settings" description="Update the public details, registration rules and parish contact information." /><AdminSettings turnstileConfigured={hasTurnstileConfig()} /></AdminShell>;
}
