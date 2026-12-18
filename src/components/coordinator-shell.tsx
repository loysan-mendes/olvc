"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays, ClipboardList, LayoutDashboard, LogOut, Menu, X } from "lucide-react";

const links = [
  { href: "/coordinator/dashboard", label: "Overview", icon: LayoutDashboard },
  { href: "/coordinator/registrations", label: "Registrations", icon: ClipboardList },
  { href: "/coordinator/attendance", label: "Attendance", icon: CalendarDays },
];

export function CoordinatorShell({ children, name }: { children: React.ReactNode; name: string }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  async function signOut() {
    setMenuOpen(false);
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error();
      window.location.replace("/coordinator/login");
    } catch { window.alert("Sign-out failed. Please check your connection and try again."); }
  }
  const navItems = links.map(({ href, label, icon: Icon }) => <Link key={href} href={href} className={pathname === href ? "active" : ""} onClick={() => setMenuOpen(false)}><Icon size={17} />{label}</Link>);
  return <div className="admin-app"><aside className="admin-sidebar"><Link href="/" className="admin-logo"><span className="admin-logo-cross">✝</span><span><strong>OLVC</strong><small>PARISH COORDINATOR</small></span></Link><div className="sidebar-section-label">YOUR PARISH</div><nav className="admin-nav">{navItems}</nav><div className="sidebar-bottom"><div className="user-chip"><span className="avatar-mark">{name.trim().charAt(0).toUpperCase() || "C"}</span><span><strong>{name || "Coordinator"}</strong><small>Parish Coordinator</small></span></div><button type="button" className="signout-btn" onClick={signOut}><LogOut size={16} /> Sign out</button></div></aside><main className="admin-main"><header className="admin-mobile-head"><Link href="/" className="admin-logo"><span className="admin-logo-cross">✝</span><span><strong>OLVC</strong><small>PARISH COORDINATOR</small></span></Link><div className="admin-mobile-actions"><button type="button" onClick={() => setMenuOpen((open) => !open)} aria-label={menuOpen ? "Close navigation menu" : "Open navigation menu"} aria-expanded={menuOpen}>{menuOpen ? <X size={19} /> : <Menu size={19} />}</button><button type="button" onClick={signOut} aria-label="Sign out"><LogOut size={18} /></button></div></header>{menuOpen && <nav className="admin-mobile-nav" aria-label="Mobile navigation">{navItems}</nav>}<div className="admin-content">{children}</div></main></div>;
}
