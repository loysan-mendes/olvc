import { AdminShell } from "@/components/admin-shell";
import { AdminDashboard } from "@/components/admin-dashboard";
import { getAdminOverview } from "@/lib/admin-overview";
import { requireAdminPage } from "@/lib/page-auth";

export default async function DashboardPage() {
  const profile = await requireAdminPage();
  const overview = await getAdminOverview().catch(() => null);
  return (
    <AdminShell name={profile.full_name} role="admin">
      {overview ? <AdminDashboard data={overview} /> : (
        <section>
          <h1 className="serif">Event overview</h1>
          <p className="admin-error" role="alert">Event data could not be loaded.</p>
          <form method="get" action="/admin/dashboard"><button className="btn btn-outline" type="submit">Try again</button></form>
        </section>
      )}
    </AdminShell>
  );
}
