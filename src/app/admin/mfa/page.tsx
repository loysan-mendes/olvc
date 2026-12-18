import { redirect } from "next/navigation";

import { getStaffSession } from "@/lib/auth";
import { AdminMfaForm } from "@/components/admin-mfa-form";

export default async function AdminMfaPage() {
  const staff = await getStaffSession();
  if (!staff || staff.role !== "admin") redirect("/admin/login");
  if (!staff.needs_mfa) redirect("/admin/dashboard");
  return <main className="login-page"><div className="login-backdrop">
    <section className="login-card card">
      <p className="eyebrow">Administrator access</p>
      <h1 className="serif">{staff.enrolled ? "Verify your sign-in" : "Set up two-step sign-in"}</h1>
      <AdminMfaForm enrolled={staff.enrolled} />
    </section>
  </div></main>;
}
