"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LoaderCircle, Plus, Search, X } from "lucide-react";
import { OTHER_PARISH_ID, PARISH_NAME_LIMIT } from "@/lib/parish";
import type { EventSettings } from "@/lib/event";

type Registration = { id: string; pass_email_status: "pending" | "accepted" | "failed" | null; registration_number: string; full_name: string; mobile_number: string; parish_name: string | null; parish_id: string | null; age: number | null; status: "confirmed" | "cancelled"; qr_revoked_at: string | null; registered_at: string; assistance_required: string | null; duplicate_mobile_override: boolean; duplicate_override_reason: string | null; cancellation_reason: string | null; registration_days: Array<{ event_date: string }> };
type ParishOption = { id: string; parish_name: string; active: boolean };
function when(value: string) { return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(value)); }
function dayLabel(value: string) { return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`)); }

export function AdminRegistrations({ event, allParishes }: { event: EventSettings | null; allParishes: ParishOption[] }) {
  const router = useRouter(); const [rows, setRows] = useState<Registration[]>([]); const [total, setTotal] = useState(0); const [page, setPage] = useState(1); const [pageSize, setPageSize] = useState(150);
  const [query, setQuery] = useState(""); const [status, setStatus] = useState("all"); const [parishId, setParishId] = useState(""); const [assistanceOnly, setAssistanceOnly] = useState(false); const [loading, setLoading] = useState(true); const [error, setError] = useState("");
  const [mailNotice, setMailNotice] = useState("");
  const [modal, setModal] = useState(false); const [busyId, setBusyId] = useState(""); const [manualBusy, setManualBusy] = useState(false); const [manualError, setManualError] = useState("");
  const [cancelTarget, setCancelTarget] = useState<Registration | null>(null); const [cancelReason, setCancelReason] = useState(""); const [cancelConfirmCheckedIn, setCancelConfirmCheckedIn] = useState(false); const [cancelRequireConfirm, setCancelRequireConfirm] = useState(false); const [cancelError, setCancelError] = useState("");
  const [parishName, setParishName] = useState("");
  const [fullName, setFullName] = useState(""); const [mobile, setMobile] = useState(""); const [parish, setParish] = useState(""); const [age, setAge] = useState(""); const [days, setDays] = useState<string[]>([]); const [assistance, setAssistance] = useState(""); const [rulesAccepted, setRulesAccepted] = useState(false);

  const load = useCallback(async (search = query, filter = status, parishFilter = parishId, assistanceFilter = assistanceOnly, pageNumber = page) => {
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams(); if (search.trim()) params.set("q", search.trim()); if (filter !== "all") params.set("status", filter); if (parishFilter) params.set("parish_id", parishFilter); if (assistanceFilter) params.set("assistance_only", "1"); if (pageNumber > 1) params.set("page", String(pageNumber));
      const response = await fetch(`/api/admin/registrations?${params}`, { cache: "no-store" }); const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load registrations.");
      setRows(result.registrations); setTotal(result.total ?? result.registrations.length); setPageSize(result.page_size ?? 150);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load registrations."); }
    finally { setLoading(false); }
  }, [query, status, parishId, assistanceOnly, page]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 250); return () => window.clearTimeout(timer); }, [load]);

  async function resendPass(row: Registration) {
    if (!window.confirm(`Email the current QR pass for ${row.full_name} to the original address? The QR code will stay the same.`)) return;
    setBusyId(row.id); setError(""); setMailNotice("");
    try {
      const response = await fetch("/api/admin/registrations", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: row.id, action: "resend_pass" }),
      });
      const result = await response.json();
      await load();
      if (!response.ok) throw new Error(result.error || "The email could not be sent.");
      setMailNotice(`Brevo accepted the pass email for ${row.registration_number}.`);
    } catch (e) { setError(e instanceof Error ? e.message : "The email could not be sent."); }
    finally { setBusyId(""); }
  }

  async function revokeQr(id: string) {
    if (!window.confirm("Revoke this QR pass? The guest will no longer be able to use it.")) return;
    setBusyId(id); setError("");
    try {
      const response = await fetch("/api/admin/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: "revoke_qr" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Update failed."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Update failed."); }
    finally { setBusyId(""); }
  }

  async function reissueQr(id: string) {
    if (!window.confirm("Replace this guest’s QR pass? Verify the guest’s identity before giving them the replacement. The previous QR code will stop working.")) return;
    setBusyId(id); setError("");
    try {
      const response = await fetch("/api/admin/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action: "reissue_qr" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "QR pass could not be replaced.");
      router.push(`/registration-success#${result.recovery_code}`);
    } catch (e) { setError(e instanceof Error ? e.message : "QR pass could not be replaced."); }
    finally { setBusyId(""); }
  }

  function openCancelModal(row: Registration) {
    setCancelTarget(row); setCancelReason(""); setCancelConfirmCheckedIn(false); setCancelRequireConfirm(false); setCancelError("");
  }
  function closeCancelModal() {
    setCancelTarget(null); setCancelReason(""); setCancelConfirmCheckedIn(false); setCancelRequireConfirm(false); setCancelError("");
  }
  async function submitCancel(e: React.FormEvent) {
    e.preventDefault(); if (!cancelTarget) return;
    const trimmed = cancelReason.trim();
    if (trimmed.length < 3) { setCancelError("Enter a cancellation reason of at least 3 characters."); return; }
    if (cancelRequireConfirm && !cancelConfirmCheckedIn) { setCancelError("Confirm that you reviewed this attendee's check-in records."); return; }
    setBusyId(cancelTarget.id); setCancelError("");
    try {
      const response = await fetch("/api/admin/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: cancelTarget.id, action: "cancel", reason: trimmed, confirm_checked_in: cancelConfirmCheckedIn }) });
      const result = await response.json();
      if (response.status === 409 && result.confirmation_required) { setCancelRequireConfirm(true); setCancelError(result.error); return; }
      if (!response.ok) throw new Error(result.error || "Cancellation failed.");
      closeCancelModal(); await load();
    } catch (e) { setCancelError(e instanceof Error ? e.message : "Cancellation failed."); }
    finally { setBusyId(""); }
  }

  function closeModal() { setModal(false); setManualError(""); setFullName(""); setMobile(""); setParish(""); setParishName(""); setAge(""); setDays([]); setAssistance(""); setRulesAccepted(false); }
  async function addManual(e: React.FormEvent) {
    e.preventDefault(); setManualBusy(true); setManualError("");
    try {
      const response = await fetch("/api/admin/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ full_name: fullName, mobile_number: mobile, parish_id: parish, parish_name: parish === OTHER_PARISH_ID ? parishName : undefined, age, event_days: days, assistance_required: assistance, rules_version: event?.rules_version ?? 1, rules_accepted: rulesAccepted }) });
      const result = await response.json();
      if (!response.ok) {
        if (response.status === 409 && typeof result.error === "string" && result.error.toLowerCase().includes("rules")) router.refresh();
        throw new Error(result.error || "Manual registration failed.");
      }
      sessionStorage.setItem("olvc-ticket", JSON.stringify({ token: result.token, registration_number: result.registration_number, full_name: result.full_name })); router.push("/registration-success");
    } catch (e) { setManualError(e instanceof Error ? e.message : "Manual registration failed."); }
    finally { setManualBusy(false); }
  }

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const exportParams = new URLSearchParams(); if (parishId) exportParams.set("parish_id", parishId); if (assistanceOnly) exportParams.set("assistance_only", "1");
  return <div className="registrations-content"><div className="registration-toolbar"><div className="search-box"><Search size={17} /><input aria-label="Search registrations" placeholder="Search name, mobile or registration ID" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} /><select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="all">All statuses</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option></select>{allParishes.length ? <select aria-label="Filter by parish" value={parishId} onChange={(e) => { setParishId(e.target.value); setPage(1); }}><option value="">All parishes</option>{allParishes.map((item) => <option key={item.id} value={item.id}>{item.parish_name}{item.active ? "" : " (Inactive)"}</option>)}</select> : null}<label className="filter-checkbox"><input type="checkbox" checked={assistanceOnly} onChange={(e) => { setAssistanceOnly(e.target.checked); setPage(1); }} /> Assistance</label></div><div className="toolbar-actions"><a className="btn btn-outline" href={`/api/admin/registrations/export${exportParams.size ? `?${exportParams}` : ""}`}><Download size={16} /> Export CSV</a><button className="btn btn-primary" onClick={() => setModal(true)}><Plus size={17} /> Add attendee</button></div></div>
    {mailNotice && <div className="settings-notice" role="status">{mailNotice}</div>}
    {error && <div className="admin-error" role="alert">{error}</div>}
    <div className="registration-table card"><div className="table-count"><span>{loading ? "Loading…" : `${total} registration${total === 1 ? "" : "s"}`}</span><span>{totalPages > 1 ? `Page ${page} of ${totalPages}` : `Showing ${rows.length} of ${total}`}</span></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Attendee</th><th>Registration ID</th><th>Mobile</th><th>Parish & days</th><th>Registered</th><th>Status</th><th>Pass</th><th>Actions</th></tr></thead><tbody>{!loading && rows.map((row) => { const subline = [row.assistance_required ? `Assistance: ${row.assistance_required}` : "", row.duplicate_mobile_override ? `Shared mobile: ${row.duplicate_override_reason}` : ""].filter(Boolean).join(" · "); return <tr key={row.id}><td><strong>{row.full_name}</strong><small className="table-subline">{subline || "—"}</small>{row.cancellation_reason && <small className="table-subline">Cancellation: {row.cancellation_reason}</small>}</td><td className="table-mono">{row.registration_number}</td><td>{row.mobile_number}</td><td>{row.parish_name || "—"}<small className="table-subline">{row.registration_days?.map((day) => dayLabel(day.event_date)).join(", ") || "—"}</small></td><td>{when(row.registered_at)}</td><td><span className={`table-status ${row.status}`}>{row.status}</span></td><td>{row.qr_revoked_at ? <span className="table-status cancelled">Revoked</span> : <span className="table-status confirmed">Active</span>}{row.pass_email_status && <small className="table-subline">Email {row.pass_email_status}</small>}</td><td><div className="row-actions">{row.status === "confirmed" && <><button disabled={busyId === row.id} onClick={() => openCancelModal(row)}>Cancel</button>{!row.qr_revoked_at && row.pass_email_status && row.pass_email_status !== "pending" && <button disabled={busyId === row.id} onClick={() => void resendPass(row)}>Resend pass</button>}{!row.qr_revoked_at && <button disabled={busyId === row.id} onClick={() => void reissueQr(row.id)}>Replace QR</button>}{!row.qr_revoked_at && <button className="danger-action" disabled={busyId === row.id} onClick={() => void revokeQr(row.id)}>Revoke QR</button>}</>}</div></td></tr>; })}</tbody></table>{!loading && rows.length === 0 && <div className="admin-empty">{error ? "" : "No registrations match this search."}</div>}{loading && <div className="admin-empty"><LoaderCircle className="spin" size={19} /> Loading registrations…</div>}</div>{totalPages > 1 && <div className="pagination-bar"><button className="btn btn-outline btn-small" disabled={loading || page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>Previous</button><span>Page {page} of {totalPages}</span><button className="btn btn-outline btn-small" disabled={loading || page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>Next</button></div>}</div>
    {modal && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closeModal(); }}><section className="modal-card card" role="dialog" aria-modal="true" aria-labelledby="manual-title"><div className="modal-head"><div><span className="eyebrow">Staff entry</span><h2 className="serif" id="manual-title">Register an attendee</h2></div><button className="icon-button" onClick={closeModal} aria-label="Close"><X size={19} /></button></div><form className="modal-form" onSubmit={addManual}><div className="form-field"><label className="field-label" htmlFor="manual-name">Full name *</label><input className="field" id="manual-name" value={fullName} onChange={(e) => setFullName(e.target.value)} required minLength={2} maxLength={120} /></div><div className="form-field"><label className="field-label" htmlFor="manual-mobile">Mobile number *</label><input className="field" id="manual-mobile" type="tel" placeholder="+91 98765 43210" value={mobile} onChange={(e) => setMobile(e.target.value)} required /><small className="field-hint">Up to two active registrations per mobile number.</small></div><div className="form-field"><label className="field-label" htmlFor="manual-parish">Parish *</label><select className="field" id="manual-parish" value={parish} onChange={(e) => { setParish(e.target.value); setParishName(""); }} required><option value="">Select parish</option>{event?.parishes?.map((item) => <option key={item.id} value={item.id}>{item.parish_name}</option>)}</select></div>
      {parish === OTHER_PARISH_ID && <div className="form-field">
        <label className="field-label" htmlFor="manual-parish-name">Parish name *</label>
        <input className="field" id="manual-parish-name" value={parishName} onChange={(e) => setParishName(e.target.value)} required minLength={2} maxLength={PARISH_NAME_LIMIT} />
      </div>}
      {event?.optional_fields.age && <div className="form-field"><label className="field-label" htmlFor="manual-age">Age</label><input className="field" id="manual-age" type="number" min={1} max={120} value={age} onChange={(e) => setAge(e.target.value)} /></div>}<fieldset className="form-field day-choice-field"><legend className="field-label">Event days *</legend>{event?.event_days?.length ? <div className="day-choice-list">{event.event_days.map((day) => <label className="day-choice" key={day}><input type="checkbox" checked={days.includes(day)} onChange={(e) => setDays(e.target.checked ? [...days, day] : days.filter((value) => value !== day))} /><span>{dayLabel(day)}</span></label>)}</div> : <p className="field-hint">Configure the event dates in Event settings before adding registrations.</p>}</fieldset><div className="form-field"><label className="field-label" htmlFor="manual-assistance">Assistance required</label><textarea className="field textarea" id="manual-assistance" rows={3} maxLength={2000} value={assistance} onChange={(e) => setAssistance(e.target.value)} /></div><div className="registration-rules"><strong>Guidelines for attendees</strong><ol>{event?.event_rules?.map((rule, index) => <li key={index}>{rule}</li>)}</ol><label className="rules-agreement"><input type="checkbox" checked={rulesAccepted} onChange={(e) => setRulesAccepted(e.target.checked)} /><span>Attendee has read and accepted the current rules.</span></label></div>{manualError && <div className="form-alert" role="alert">{manualError}</div>}<div className="modal-actions"><button className="btn btn-outline" type="button" onClick={closeModal}>Close</button><button className="btn btn-primary" disabled={manualBusy || !parish || !days.length || !rulesAccepted}>{manualBusy ? <><LoaderCircle size={16} className="spin" /> Saving…</> : "Register & create pass"}</button></div></form></section></div>}
    {cancelTarget && <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) closeCancelModal(); }}><section className="modal-card card" role="dialog" aria-modal="true" aria-labelledby="cancel-title"><div className="modal-head"><div><span className="eyebrow">Cancel registration</span><h2 className="serif" id="cancel-title">{cancelTarget.full_name}</h2></div><button className="icon-button" onClick={closeCancelModal} aria-label="Close"><X size={19} /></button></div><form className="modal-form" onSubmit={submitCancel}><p className="muted">Cancelling {cancelTarget.registration_number} will revoke its QR pass and release its capacity slot.</p><div className="form-field"><label className="field-label" htmlFor="cancel-reason">Cancellation reason *</label><textarea className="field textarea" id="cancel-reason" rows={3} minLength={3} maxLength={500} required value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="Enter the reason for cancelling this registration" /></div>{cancelRequireConfirm && <label className="rules-agreement"><input type="checkbox" checked={cancelConfirmCheckedIn} onChange={(e) => setCancelConfirmCheckedIn(e.target.checked)} /><span>I reviewed the recorded check-ins and still want to cancel this registration.</span></label>}{cancelError && <div className="form-alert" role="alert">{cancelError}</div>}<div className="modal-actions"><button className="btn btn-outline" type="button" onClick={closeCancelModal}>Keep registration</button><button className="btn btn-primary" disabled={busyId === cancelTarget.id}>{busyId === cancelTarget.id ? <><LoaderCircle size={16} className="spin" /> Cancelling…</> : "Confirm cancellation"}</button></div></form></section></div>}
  </div>;
}
