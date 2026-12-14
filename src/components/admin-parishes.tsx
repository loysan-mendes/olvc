"use client";

import { OTHER_PARISH_ID } from "@/lib/parish";
import { useEffect, useState } from "react";
import { Check, LoaderCircle, Plus, Save, UsersRound } from "lucide-react";

type Parish = {
  id: string; parish_code: string; parish_name: string; coordinator_name: string | null; coordinator_mobile: string | null;
  coordinator_user_id: string | null; active: boolean;
  stats: { registrations: number; confirmed: number; cancelled: number; selected: number; checkins: number; days: Record<string, { selected: number; checked_in: number }> };
};
type Coordinator = { id: string; full_name: string; email: string | null; role: string; parish_id: string | null; active: boolean };
type Form = { id: string; parish_name: string; coordinator_user_id: string; coordinator_name: string; coordinator_mobile: string; active: boolean };
const blank: Form = { id: "", parish_name: "", coordinator_user_id: "", coordinator_name: "", coordinator_mobile: "", active: true };

export function AdminParishes() {
  const [parishes, setParishes] = useState<Parish[]>([]);
  const [coordinators, setCoordinators] = useState<Coordinator[]>([]);
  const [form, setForm] = useState<Form | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/parishes", { cache: "no-store" }); const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Parish data could not be loaded.");
      setParishes(result.parishes); setCoordinators(result.coordinators);
    } catch (e) { setError(e instanceof Error ? e.message : "Parish data could not be loaded."); }
    finally { setLoading(false); }
  }
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, []);

  function edit(parish?: Parish) {
    setNotice(""); setError("");
    setForm(parish ? { id: parish.id, parish_name: parish.parish_name, coordinator_user_id: parish.coordinator_user_id ?? "", coordinator_name: parish.coordinator_name ?? "", coordinator_mobile: parish.coordinator_mobile ?? "", active: parish.active } : { ...blank });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form) return; setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/parishes", { method: form.id ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, id: form.id || undefined, coordinator_user_id: form.coordinator_user_id || null }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Parish details could not be saved.");
      setForm(null); setNotice("Parish details saved."); await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Parish details could not be saved."); }
    finally { setBusy(false); }
  }

  const selectedCoordinator = form ? coordinators.find((item) => item.id === form.coordinator_user_id) : undefined;
  const selectableCoordinators = form ? coordinators.filter((item) => (item.active && (!item.parish_id || item.parish_id === form.id)) || item.id === form.coordinator_user_id) : [];

  if (loading) return <div className="dashboard-loading"><LoaderCircle className="spin" /> Loading parishes…</div>;
  return <div className="parish-management">
    <div className="registration-toolbar"><div><strong>{parishes.length} parishes</strong><p className="muted">Parish codes are assigned automatically as OLVC-PAR-001, OLVC-PAR-002, and so on.</p></div><button className="btn btn-primary" onClick={() => edit()}><Plus size={16} /> Add parish</button></div>
    {error && <div className="admin-error" role="alert">{error}</div>}{notice && <div className="settings-notice" role="status">{notice}</div>}
    {form && <form className="settings-section card parish-edit-form" onSubmit={save}><div className="settings-section-head"><span className="settings-section-number">{form.id ? "EDIT" : "NEW"}</span><div><h2 className="serif">{form.id ? "Edit parish" : "Add a parish"}</h2><p>Assign an active staff account as the parish coordinator.</p></div></div><div className="settings-fields two-col"><div className="form-field"><label className="field-label" htmlFor="parish-name">Parish name</label><input className="field" id="parish-name" required minLength={2} maxLength={160} value={form.parish_name} onChange={(e) => setForm({ ...form, parish_name: e.target.value })} /></div><div className="form-field"><label className="field-label" htmlFor="parish-coordinator">Coordinator account</label><select className="field" id="parish-coordinator" value={form.coordinator_user_id} onChange={(e) => setForm({ ...form, coordinator_user_id: e.target.value })}><option value="">Unassigned</option>{selectableCoordinators.map((item) => <option key={item.id} value={item.id}>{item.full_name}{item.email ? ` · ${item.email}` : ""}{!item.active ? " (Inactive)" : ""}</option>)}</select><small className="field-hint">{selectedCoordinator && !selectedCoordinator.active ? "This coordinator account is inactive. Choose an active parish staff account or Unassigned before saving." : "Assign an individual parish staff account here. A person can coordinate one parish."}</small></div><div className="form-field"><label className="field-label" htmlFor="coordinator-name">Coordinator contact name</label><input className="field" id="coordinator-name" maxLength={120} value={form.coordinator_name} onChange={(e) => setForm({ ...form, coordinator_name: e.target.value })} /></div><div className="form-field"><label className="field-label" htmlFor="coordinator-mobile">Coordinator mobile</label><input className="field" id="coordinator-mobile" type="tel" maxLength={30} value={form.coordinator_mobile} onChange={(e) => setForm({ ...form, coordinator_mobile: e.target.value })} /></div><label className="optional-field full-width"><span className="check-control"><input type="checkbox" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} /><i /></span><span><strong>Active parish</strong><small>Active parishes appear in the public registration form.</small></span></label></div><div className="modal-actions"><button className="btn btn-outline" type="button" onClick={() => setForm(null)}>Close</button><button className="btn btn-primary" disabled={busy}>{busy ? <LoaderCircle size={16} className="spin" /> : notice ? <Check size={16} /> : <Save size={16} />} Save parish</button></div></form>}
    {!parishes.length ? <div className="chart-empty">Add parishes to enable parish-based registration. No parish names were provided in the project requirements.</div> : <div className="parish-grid">{parishes.map((parish) => { const assigned = coordinators.find((item) => item.id === parish.coordinator_user_id); return <article className="parish-card card" key={parish.id}><div className="parish-card-head"><span className="parish-code">{parish.parish_code}</span><span className={`table-status ${parish.active ? "confirmed" : "cancelled"}`}>{parish.active ? "Active" : "Inactive"}</span></div><h2>{parish.parish_name}</h2>{parish.id === OTHER_PARISH_ID ? <p className="parish-coordinator">Attendees enter their own parish names.</p> : <p className="parish-coordinator"><UsersRound size={15} /> {parish.coordinator_name || assigned?.full_name || "Coordinator not assigned"}{assigned && !assigned.active ? " (inactive)" : ""}</p>}<div className="parish-stats"><span><strong>{parish.stats.registrations}</strong><small>registrations</small></span><span><strong>{parish.stats.confirmed}</strong><small>confirmed</small></span><span><strong>{parish.stats.cancelled}</strong><small>cancelled</small></span><span><strong>{parish.stats.selected}</strong><small>day selections</small></span><span><strong>{parish.stats.checkins}</strong><small>check-ins</small></span></div><div className="parish-day-stats">{Object.entries(parish.stats.days).sort(([a], [b]) => a.localeCompare(b)).map(([day, values]) => <span key={day}>{day}: {values.checked_in} / {values.selected} attended</span>)}</div><div className="parish-card-actions"><a className="btn btn-outline" href={`/api/admin/registrations/export?parish_id=${parish.id}`} download>Export attendees</a>{parish.id !== OTHER_PARISH_ID && <button className="btn btn-primary" onClick={() => edit(parish)}>Edit</button>}</div></article>; })}</div>}
  </div>;
}
