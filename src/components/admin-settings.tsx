"use client";

import { useEffect, useState } from "react";
import { eventEndDate, formatEventDates } from "@/lib/format";
import { Check, LoaderCircle, Save } from "lucide-react";

type Settings = {
  updated_at: string;
  church_name: string; event_name: string; event_description: string; visiting_priest_name: string; visiting_priest_details: string;
  venue: string; start_date: string; end_date: string; timezone: string; capacity: string; registration_open: boolean;
  contact_email: string; contact_phone: string; logo_url: string; optional_fields: { email: boolean; parish_name: boolean; age: boolean };
};

function valueForForm(input: Record<string, unknown>): Settings {
  return {
    updated_at: String(input.updated_at),
    church_name: String(input.church_name ?? ""), event_name: String(input.event_name ?? ""), event_description: String(input.event_description ?? ""),
    visiting_priest_name: String(input.visiting_priest_name ?? ""), visiting_priest_details: String(input.visiting_priest_details ?? ""),
    venue: String(input.venue ?? ""), start_date: String(input.start_date ?? ""), end_date: String(input.end_date ?? ""),
    timezone: String(input.timezone ?? "Asia/Kolkata"), capacity: String(input.capacity ?? 2000), registration_open: Boolean(input.registration_open),
    contact_email: String(input.contact_email ?? ""), contact_phone: String(input.contact_phone ?? ""), logo_url: String(input.logo_url ?? ""),
    optional_fields: { email: false, parish_name: false, age: Boolean((input.optional_fields as Settings["optional_fields"] | undefined)?.age) },
  };
}

export function AdminSettings({ turnstileConfigured }: { turnstileConfigured: boolean }) {
  const [form, setForm] = useState<Settings | null>(null);
  const [savedDates, setSavedDates] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => { void fetch("/api/admin/settings", { cache: "no-store" }).then(async (r) => { const result = await r.json(); if (!r.ok) throw new Error(result.error || "Settings could not be loaded."); const loaded = valueForForm(result.event); setForm(loaded); setSavedDates(`${loaded.start_date}/${loaded.end_date}`); }).catch((e) => setError(e instanceof Error ? e.message : "Settings could not be loaded.")).finally(() => setLoading(false)); }, []);

  function set<K extends keyof Settings>(key: K, value: Settings[K]) { setForm((current) => current ? { ...current, [key]: value } : current); }
  function setOptional(key: keyof Settings["optional_fields"], value: boolean) { setForm((current) => current ? { ...current, optional_fields: { ...current.optional_fields, [key]: value } } : current); }

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!form || busy) return;
    if (form.start_date && !form.end_date) { setError("Choose a valid start date."); return; }
    if (`${form.start_date}/${form.end_date}` !== savedDates && !window.confirm(form.start_date
      ? `Save event dates for ${formatEventDates(form.start_date, form.end_date)}? Attendees keep their selected day numbers. Please inform them separately so they can download updated passes.`
      : "Clear the event dates? Registration must be closed and there must be no selected days.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch("/api/admin/settings", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, capacity: Number(form.capacity) }) });
      const result = await response.json(); if (!response.ok) throw new Error(result.error || "Settings could not be saved.");
      const saved = valueForForm(result.event); setForm(saved); setSavedDates(`${saved.start_date}/${saved.end_date}`); setNotice("Event settings saved.");
    } catch (e) { setError(e instanceof Error ? e.message : "Settings could not be saved."); }
    finally { setBusy(false); }
  }

  if (loading) return <div className="dashboard-loading"><LoaderCircle className="spin" /> Loading event settings…</div>;
  if (!form) return <div className="admin-error" role="alert">{error || "Event settings are unavailable."}</div>;
  return <form className="settings-form" onSubmit={save} onChange={() => setNotice("")}>
    {!turnstileConfigured && <div className="admin-error" role="status">Configure the public Turnstile site key and server-only secret before opening registration.</div>}
    <div className="settings-toolbar"><div className={`registration-toggle-card ${form.registration_open ? "enabled" : ""}`}><span className="toggle-indicator"><i /></span><span><strong>{form.registration_open ? "Registration is open" : "Registration is closed"}</strong><small>{form.registration_open ? "New guests can reserve a place." : "The public form will not accept new registrations."}</small></span><label className="switch"><input type="checkbox" checked={form.registration_open} onChange={(e) => set("registration_open", e.target.checked)} /><span /></label></div><button className="btn btn-primary settings-save" disabled={busy}>{busy ? <><LoaderCircle size={16} className="spin" /> Saving…</> : notice ? <><Check size={16} /> Saved</> : <><Save size={16} /> Save settings</>}</button></div>
    {error && <div className="admin-error" role="alert">{error}</div>}{notice && <div className="settings-notice" role="status">{notice}</div>}
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">01</span><div><h2 className="serif">Event identity</h2><p>Names and details shown on the public event site and ticket pass.</p></div></div><div className="settings-fields two-col"><div className="form-field"><label className="field-label" htmlFor="church_name">Church name</label><input className="field" id="church_name" maxLength={120} value={form.church_name} onChange={(e) => set("church_name", e.target.value)} required /></div><div className="form-field"><label className="field-label" htmlFor="event_name">Event name</label><input className="field" id="event_name" maxLength={160} value={form.event_name} onChange={(e) => set("event_name", e.target.value)} required /></div><div className="form-field full-width"><label className="field-label" htmlFor="event_description">Event description</label><textarea className="field textarea" id="event_description" rows={4} maxLength={3000} value={form.event_description} onChange={(e) => set("event_description", e.target.value)} /></div><div className="form-field"><label className="field-label" htmlFor="visiting_priest_name">Visiting priest name</label><input className="field" id="visiting_priest_name" maxLength={120} placeholder="Leave blank until confirmed" value={form.visiting_priest_name} onChange={(e) => set("visiting_priest_name", e.target.value)} /></div><div className="form-field"><label className="field-label" htmlFor="visiting_priest_details">Priest details</label><input className="field" id="visiting_priest_details" maxLength={1000} placeholder="Optional details for guests" value={form.visiting_priest_details} onChange={(e) => set("visiting_priest_details", e.target.value)} /></div><div className="form-field"><label className="field-label" htmlFor="venue">Event venue</label><input className="field" id="venue" maxLength={300} placeholder="Church hall or address" value={form.venue} onChange={(e) => set("venue", e.target.value)} /></div><div className="form-field"><label className="field-label" htmlFor="logo_url">Church logo URL</label><input className="field" id="logo_url" type="url" placeholder="https://…" value={form.logo_url} onChange={(e) => set("logo_url", e.target.value)} /><small className="field-hint">Use a public HTTPS image URL.</small></div></div></section>
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">02</span><div><h2 className="serif">Dates & capacity</h2><p>Configure all three event days and set the maximum number of unique attendees.</p></div></div><div className="settings-fields two-col"><div className="form-field"><label className="field-label" htmlFor="start_date">Event start date</label><input className="field" id="start_date" type="date" required={form.registration_open} max="9999-12-29" value={form.start_date} onChange={(e) => {
        const start = e.target.value;
        setForm({ ...form, start_date: start, end_date: eventEndDate(start) });
      }} /><small className="field-hint">Choose the first day; the event runs for three consecutive days.</small></div><div className="form-field"><label className="field-label" htmlFor="end_date">Event end date</label><input className="field" id="end_date" type="date" value={form.end_date} readOnly /><small className="field-hint">Calculated automatically from the start date.</small></div>{`${form.start_date}/${form.end_date}` !== savedDates && <div className="form-field full-width"><div className="admin-error" role="status">Changing event dates also moves registered attendees’ selected days. Notify attendees to refresh or download their updated pass. Dates cannot be changed after check-ins have been recorded.</div></div>}<div className="form-field"><label className="field-label" htmlFor="capacity">Total registration capacity</label><input className="field" id="capacity" type="number" min={1} max={2000} required value={form.capacity} onChange={(e) => set("capacity", e.target.value)} /><small className="field-hint">Maximum 2,000 unique registrations across all event days.</small></div><div className="form-field"><label className="field-label" htmlFor="timezone">Event timezone</label><input className="field" id="timezone" value={form.timezone} onChange={(e) => set("timezone", e.target.value)} placeholder="Asia/Kolkata" /><small className="field-hint">Use an IANA timezone name, such as Asia/Kolkata.</small></div></div></section>
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">03</span><div><h2 className="serif">Registration form</h2><p>Choose which additional details are collected from guests.</p></div></div><div className="optional-fields"><label className="optional-field"><span className="check-control"><input type="checkbox" checked={form.optional_fields.age} onChange={(e) => setOptional("age", e.target.checked)} /><i /></span><span><strong>Age</strong><small>Adds an age field to the attendee form.</small></span></label></div><p className="field-hint">Parish selection is always required.</p></section>
    <section className="settings-section card"><div className="settings-section-head"><span className="settings-section-number">04</span><div><h2 className="serif">Parish contact</h2><p>Contact information shown to guests who need help.</p></div></div><div className="settings-fields two-col"><div className="form-field"><label className="field-label" htmlFor="contact_email">Contact email</label><input className="field" id="contact_email" type="email" value={form.contact_email} onChange={(e) => set("contact_email", e.target.value)} /></div><div className="form-field"><label className="field-label" htmlFor="contact_phone">Contact phone</label><input className="field" id="contact_phone" type="tel" value={form.contact_phone} onChange={(e) => set("contact_phone", e.target.value)} /></div></div></section>
    <div className="settings-bottom-save"><span>Changes take effect on the public event page immediately.</span><button className="btn btn-primary" disabled={busy}>{busy ? <><LoaderCircle size={16} className="spin" /> Saving…</> : <><Save size={16} /> Save settings</>}</button></div>
  </form>;
}
