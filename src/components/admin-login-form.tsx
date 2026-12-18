"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, LockKeyhole } from "lucide-react";
import { Button } from "@/components/ui/button";

export function AdminLoginForm({ configured }: { configured: boolean }) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError(""); setBusy(true);
    try {
      if (!configured) throw new Error("Supabase is not configured. Complete the setup in README.md first.");
      const response = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Email or password was not recognized.");
      router.replace(result.needsMfa ? "/admin/mfa" : result.role === "admin" ? "/admin/dashboard" : result.role === "coordinator" ? "/coordinator/dashboard" : "/scanner"); router.refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "Sign in could not be completed."); }
    finally { setBusy(false); }
  }

  return <form className="login-form" onSubmit={submit}><label className="field-label" htmlFor="login-email">Email address</label><input id="login-email" className="field" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /><label className="field-label" htmlFor="login-password">Password</label><input id="login-password" className="field" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />{error && <div className="form-alert" role="alert">{error}</div>}<Button type="submit" className="submit-button" disabled={busy}>{busy ? <><LoaderCircle size={17} className="spin" /> Signing in…</> : <><LockKeyhole size={16} /> Sign in securely</>}</Button></form>;
}
