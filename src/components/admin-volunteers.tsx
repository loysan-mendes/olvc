"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, KeyRound, ShieldCheck, UserRoundCheck, UserRoundX } from "lucide-react";

type Volunteer = { id: string; full_name: string; email: string | null; role: "admin" | "volunteer" | "coordinator"; active: boolean; shared_volunteer: boolean; created_at: string };
function date(value: string) { return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value)); }

export function AdminVolunteers({ currentId }: { currentId: string }) {
  const [rows, setRows] = useState<Volunteer[]>([]);
  const [password, setPassword] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const sharedAccount = rows.find((row) => row.shared_volunteer);
  const [accountsLoaded, setAccountsLoaded] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try { const response = await fetch("/api/admin/volunteers", { cache: "no-store" }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not load volunteer accounts."); setRows(result.volunteers); setAccountsLoaded(true); }
    catch (e) { setAccountsLoaded(false); setError(e instanceof Error ? e.message : "Could not load volunteer accounts."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  async function createAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/admin/volunteers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409) await load();
        throw new Error(result.error || "Could not create the shared account.");
      }
      setPassword("");
      setNotice("Shared account created. Volunteers can now sign in with the email and password you chose.");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not create the shared account.");
    } finally {
      setBusy(false);
    }
  }

  async function toggle(user: Volunteer) {
    const next = !user.active;
    if (!next && user.id === currentId) { setError("You cannot deactivate your own administrator account."); return; }
    setError(""); setNotice("");
    try { const response = await fetch("/api/admin/volunteers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: user.id, active: next }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Staff access could not be updated."); setNotice(`${user.full_name || user.email} ${next ? "activated" : "deactivated"}.`); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Staff access could not be updated."); }
  }

  return <div className="volunteers-layout">
    <section className="invite-card card">
      <div className="invite-heading">
        <span className="invite-icon"><KeyRound size={19} /></span>
        <h2 className="serif">Shared volunteer login</h2>
      </div>
      {loading ? <p role="status">Checking the team account…</p>
        : !accountsLoaded ? <button className="btn btn-outline" onClick={() => void load()}>Retry loading accounts</button>
        : sharedAccount ? <>
          <p><strong>{sharedAccount.email}</strong><br />{sharedAccount.active ? "Active" : "Deactivated"}</p>
          <p>Volunteers sign in at <a className="text-link" href="/admin/login">staff login</a> and go directly to the entry scanner. Each device can enter its station name.</p>
        </> : <>
          <p>Choose one email address and password to share with the entry team.</p>
          <form onSubmit={createAccount} className="invite-form">
            <div className="form-field"><label className="field-label" htmlFor="vol-email">Team email address</label>
              <input className="field" id="vol-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required maxLength={254} />
            </div>
            <div className="form-field"><label className="field-label" htmlFor="vol-password">Team password</label>
              <input className="field" id="vol-password" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={12} maxLength={128} required aria-describedby="vol-password-hint" />
              <small className="field-hint" id="vol-password-hint">Use at least 12 characters. Save the password before creating the account.</small>
            </div>
            <button className="btn btn-primary" disabled={busy}>{busy ? "Creating account…" : "Create shared account"}</button>
          </form>
        </>}
    </section>
    <section className="staff-list-card card"><div className="staff-list-head"><div><span className="eyebrow">Access control</span><h2 className="serif">Staff accounts</h2></div><span className="staff-total">{loading ? "…" : rows.length}</span></div>{error && <div className="staff-alert" role="alert">{error}</div>}{notice && <div className="staff-notice" role="status">{notice}</div>}{loading ? <div className="admin-empty"><LoaderCircle className="spin" size={18} /> Loading staff…</div> : rows.length === 0 ? <div className="admin-empty">No staff accounts found.</div> : <div className="staff-list">{rows.map((user) => <div className="staff-row" key={user.id}><span className="staff-avatar">{user.full_name.trim().charAt(0).toUpperCase() || "S"}</span><div className="staff-detail"><strong>{user.full_name || "Staff account"}{user.id === currentId && <small className="you-label">YOU</small>}</strong><span>{user.email || "No email recorded"}</span></div><span className={`role-pill ${user.role}`}>{user.role === "admin" ? <ShieldCheck size={13} /> : <UserRoundCheck size={13} />}{user.shared_volunteer ? "Volunteer team" : user.role === "volunteer" ? "Parish staff" : user.role}</span><span className={`staff-active ${user.active ? "active" : "inactive"}`}><i />{user.active ? "Active" : "Inactive"}</span><button className={`staff-toggle ${user.active ? "deactivate" : "activate"}`} disabled={user.id === currentId} onClick={() => void toggle(user)} aria-label={`${user.active ? "Deactivate" : "Activate"} ${user.full_name}`}>{user.active ? <><UserRoundX size={14} /> Deactivate</> : <><UserRoundCheck size={14} /> Activate</>}</button><small className="staff-date">Added {date(user.created_at)}</small></div>)}</div>}</section></div>;
}
