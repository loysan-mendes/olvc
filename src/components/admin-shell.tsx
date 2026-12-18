"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ClipboardList, DoorOpen, LayoutDashboard, LogOut, Menu, Settings2, UsersRound, MapPinned, ScrollText, X } from "lucide-react";

const links = [
  { href: "/admin/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/admin/registrations", label: "Registrations", icon: ClipboardList },
  { href: "/admin/attendance", label: "Attendance", icon: CalendarDays },
  { href: "/admin/volunteers", label: "Volunteers", icon: UsersRound },
  { href: "/admin/parishes", label: "Parishes", icon: MapPinned },
  { href: "/admin/rules", label: "Event rules", icon: ScrollText },
  { href: "/admin/settings", label: "Event settings", icon: Settings2 },
];

export function AdminShell({ children, name, role }: { children: React.ReactNode; name: string; role: "admin" | "volunteer" }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  async function signOut() {
    setMenuOpen(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/admin/login");
    } catch { window.alert("Sign-out failed. Please check your connection and try again."); }
  }
  const navItems = (
    <>
      {role === "admin" && links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} prefetch className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17} />{label}</Link>)}
      <Link href="/scanner" prefetch className={pathname === "/scanner" ? "active" : ""} onClick={() => setMenuOpen(false)}><DoorOpen size={17} />Entry scanner</Link>
    </>
  );
  return <div className="admin-app"><aside className="admin-sidebar"><Link href="/" className="admin-logo"><span className="admin-logo-cross">✝</span><span><strong>OLVC</strong><small>EVENT PORTAL</small></span></Link>
    <div className="sidebar-section-label">{role === "admin" ? "EVENT MANAGEMENT" : "ENTRY TEAM"}</div><nav className="admin-nav">{navItems}</nav>
    <div className="sidebar-bottom"><div className="user-chip"><span className="avatar-mark">{name.trim().charAt(0).toUpperCase() || "V"}</span><span><strong>{name || "Volunteer"}</strong><small>{role === "admin" ? "Administrator" : "Volunteer"}</small></span></div><button type="button" className="signout-btn" onClick={signOut}><LogOut size={16} /> Sign out</button></div>
  </aside><main className="admin-main"><header className="admin-mobile-head"><Link href="/" className="admin-logo"><span className="admin-logo-cross">✝</span><span><strong>OLVC</strong><small>EVENT PORTAL</small></span></Link><div className="admin-mobile-actions"><button type="button" onClick={() => setMenuOpen((open) => !open)} aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen}>{menuOpen ? <X size={19} /> : <Menu size={19} />}</button><button type="button" onClick={signOut} aria-label="Sign out"><LogOut size={18} /></button></div></header>{menuOpen && <nav className="admin-mobile-nav" aria-label="Mobile navigation">{navItems}</nav>}<div className="admin-content">{children}</div></main></div>;
}

export function PageHeading({ eyebrow, title, description, action }: { eyebrow: string; title: string; description?: string; action?: React.ReactNode }) {
  return <div className="admin-page-heading"><div><span className="eyebrow">{eyebrow}</span><h1 className="serif">{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="heading-action">{action}</div>}</div>;
}
