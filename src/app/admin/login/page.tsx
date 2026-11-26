import Link from "next/link";
import { BrandMark } from "@/components/brand";
import { AdminLoginForm } from "@/components/admin-login-form";
import { hasServiceConfig } from "@/lib/env";

export default function AdminLoginPage() {
  return <main className="login-page"><header className="form-header"><div className="container form-header-inner"><BrandMark /><Link className="back-link" href="/">Public event page</Link></div></header><div className="login-backdrop"><div className="login-card card"><span className="login-icon">✝</span><p className="eyebrow">Volunteer & administrator access</p><h1 className="serif">Welcome back.</h1><p className="login-description">Sign in to manage registrations or verify event entry.</p><AdminLoginForm configured={hasServiceConfig()} /><p className="login-help">Need staff access? Contact the event administrator.</p></div></div></main>;
}
