"use client";

import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, MailPlus, ShieldCheck, UserRoundCheck, UserRoundX } from "lucide-react";

type Volunteer = { id: string; full_name: string; email: string | null; role: "admin" | "volunteer" | "coordinator"; active: boolean; created_at: string };
function date(value: string) { return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value)); }

export function AdminVolunteers({ currentId }: { currentId: string }) {
  const [rows, setRows] = useState<Volunteer[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try { const response = await fetch("/api/admin/volunteers", { cache: "no-store" }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Could not load volunteer accounts."); setRows(result.volunteers); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load volunteer accounts."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);

  async function invite(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(""); setNotice("");
    try { const response = await fetch("/api/admin/volunteers", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: name, email }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Invitation could not be sent."); setName(""); setEmail(""); setNotice("Invitation sent. The volunteer can set a password from the email link."); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Invitation could not be sent."); }
    finally { setBusy(false); }
  }

  async function toggle(user: Volunteer) {
    const next = !user.active;
    if (!next && user.id === currentId) { setError("You cannot deactivate your own administrator account."); return; }
    setError(""); setNotice("");
    try { const response = await fetch("/api/admin/volunteers", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: user.id, active: next }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || "Staff access could not be updated."); setNotice(`${user.full_name || user.email} ${next ? "activated" : "deactivated"}.`); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : "Staff access could not be updated."); }
  }

  return <div className="volunteers-layout"><section className="invite-card card"><div className="invite-heading"><span className="invite-icon"><MailPlus size={19} /></span><div><span className="eyebrow">Add an entry volunteer</span><h2 className="serif">Invite your team.</h2></div></div><p>Volunteers receive an email invitation to set their password. Their account can verify entry, but cannot view attendee records or event settings.</p><form onSubmit={invite} className="invite-form"><div className="form-field"><label className="field-label" htmlFor="vol-name">Full name</label><input className="field" id="vol-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required /></div><div className="form-field"><label className="field-label" htmlFor="vol-email">Email address</label><input className="field" id="vol-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div><button className="btn btn-primary" disabled={busy}>{busy ? <><LoaderCircle size={16} className="spin" /> Sending…</> : "Send volunteer invitation"}</button></form></section>
    <section className="staff-list-card card"><div className="staff-list-head"><div><span className="eyebrow">Access control</span><h2 className="serif">Staff accounts</h2></div><span className="staff-total">{loading ? "…" : rows.length}</span></div>{error && <div className="staff-alert" role="alert">{error}</div>}{notice && <div className="staff-notice" role="status">{notice}</div>}{loading ? <div className="admin-empty"><LoaderCircle className="spin" size={18} /> Loading staff…</div> : rows.length === 0 ? <div className="admin-empty">No volunteer accounts yet.</div> : <div className="staff-list">{rows.map((user) => <div className="staff-row" key={user.id}><span className="staff-avatar">{user.full_name.trim().charAt(0).toUpperCase() || "S"}</span><div className="staff-detail"><strong>{user.full_name || "Staff account"}{user.id === currentId && <small className="you-label">YOU</small>}</strong><span>{user.email || "No email recorded"}</span></div><span className={`role-pill ${user.role}`}>{user.role === "admin" ? <ShieldCheck size={13} /> : <UserRoundCheck size={13} />}{user.role}</span><span className={`staff-active ${user.active ? "active" : "inactive"}`}><i />{user.active ? "Active" : "Inactive"}</span><button className={`staff-toggle ${user.active ? "deactivate" : "activate"}`} disabled={user.id === currentId} onClick={() => void toggle(user)} aria-label={`${user.active ? "Deactivate" : "Activate"} ${user.full_name}`}>{user.active ? <><UserRoundX size={14} /> Deactivate</> : <><UserRoundCheck size={14} /> Activate</>}</button><small className="staff-date">Added {date(user.created_at)}</small></div>)}</div>}</section></div>;
}
