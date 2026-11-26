"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Download, LoaderCircle, Search } from "lucide-react";
import type { EventSettings } from "@/lib/event";

type Related<T> = T | T[] | null;
type CheckIn = { id: string; event_date: string; checked_in_at: string; scanner_station: string | null; registration: Related<{ id: string; full_name: string; registration_number: string; mobile_number: string }>; volunteer: Related<{ full_name: string }> };
type Duplicate = { id: string; attempted_at: string; scanner_station: string | null; registration: Related<{ full_name: string; registration_number: string }>; volunteer: Related<{ full_name: string }> };
function one<T>(value: Related<T>): T | null { return Array.isArray(value) ? value[0] ?? null : value as T | null; }
function clock(value: string) { return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(value)); }

export function AdminAttendance({ event }: { event: EventSettings | null }) {
  const days = (() => {
    if (!event?.start_date || !event.end_date) return [];
    return [0, 1, 2].map((offset) => { const date = new Date(`${event.start_date}T12:00:00Z`); date.setUTCDate(date.getUTCDate() + offset); return { value: date.toISOString().slice(0, 10), label: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date) }; });
  })();
  const [date, setDate] = useState(days[0]?.value ?? "");
  const [query, setQuery] = useState("");
  const [attendance, setAttendance] = useState<CheckIn[]>([]);
  const [duplicates, setDuplicates] = useState<Duplicate[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    if (!date) return;
    setLoading(true); setError("");
    try {
      const params = new URLSearchParams({ date }); if (query.trim()) params.set("q", query.trim());
      const response = await fetch(`/api/admin/attendance?${params}`, { cache: "no-store" }); const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not load attendance.");
      setAttendance(result.attendance); setDuplicates(result.duplicates);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load attendance."); }
    finally { setLoading(false); }
  }, [date, query]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 200); return () => window.clearTimeout(timer); }, [load]);

  if (!days.length) return <div className="admin-empty card">Configure the event dates before viewing attendance. <Link href="/admin/settings">Open event settings</Link></div>;
  return <div className="attendance-content"><div className="attendance-toolbar"><label className="date-select-label">Event day<select className="field" value={date} onChange={(e) => setDate(e.target.value)}>{days.map((day) => <option key={day.value} value={day.value}>{day.label}</option>)}</select></label><div className="attendance-search"><Search size={17} /><input aria-label="Search attendee" placeholder="Search attendee or registration ID" value={query} onChange={(e) => setQuery(e.target.value)} /></div><a className="btn btn-outline" href={`/api/admin/attendance/export?date=${date}`}><Download size={16} /> Export day</a></div>
    {error && <div className="admin-error" role="alert">{error}</div>}
    <section className="attendance-section card"><div className="attendance-section-title"><div><span className="eyebrow">Verified entries</span><h2 className="serif">Checked in</h2></div><strong>{loading ? "…" : attendance.length.toLocaleString()}</strong></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Attendee</th><th>Registration ID</th><th>Check-in time</th><th>Volunteer</th><th>Station</th></tr></thead><tbody>{attendance.map((item) => { const reg = one(item.registration); const volunteer = one(item.volunteer); return <tr key={item.id}><td><strong>{reg?.full_name ?? "Attendee"}</strong><small className="table-subline">{reg?.mobile_number ?? ""}</small></td><td className="table-mono">{reg?.registration_number ?? "—"}</td><td>{clock(item.checked_in_at)}</td><td>{volunteer?.full_name ?? "—"}</td><td>{item.scanner_station || "—"}</td></tr>; })}</tbody></table>{!loading && attendance.length === 0 && <div className="admin-empty">No verified check-ins for this day yet.</div>}{loading && <div className="admin-empty"><LoaderCircle size={18} className="spin" /> Loading attendance…</div>}</div></section>
    <section className="attendance-section card duplicate-section"><div className="attendance-section-title"><div><span className="eyebrow">Entry control</span><h2 className="serif">Duplicate scan attempts</h2></div><strong>{loading ? "…" : duplicates.length.toLocaleString()}</strong></div><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Attendee</th><th>Registration ID</th><th>Attempt time</th><th>Volunteer</th><th>Station</th></tr></thead><tbody>{duplicates.map((item) => { const reg = one(item.registration); const volunteer = one(item.volunteer); return <tr key={item.id}><td>{reg?.full_name ?? "Attendee"}</td><td className="table-mono">{reg?.registration_number ?? "—"}</td><td>{clock(item.attempted_at)}</td><td>{volunteer?.full_name ?? "—"}</td><td>{item.scanner_station || "—"}</td></tr>; })}</tbody></table>{!loading && duplicates.length === 0 && <div className="admin-empty">No duplicate scans recorded for this day.</div>}</div></section>
  </div>;
}
