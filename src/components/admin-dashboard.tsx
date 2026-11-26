"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, CalendarDays, CheckCircle2, ClipboardList, CircleDollarSign, LoaderCircle, UsersRound } from "lucide-react";
import { formatEventDates } from "@/lib/format";

type ParishStats = { parish_id: string; parish_code: string; parish_name: string; active: boolean; total_registrations: number; confirmed_registrations: number; cancelled_registrations: number; selected_days: number; checkins: number; duplicate_exceptions: number; assistance_requests: number };
type Overview = {
  event: { event_name: string; start_date: string | null; end_date: string | null; registration_open: boolean };
  total_registrations: number; confirmed_registrations: number; cancelled_registrations: number; available_slots: number; capacity: number;
  duplicate_exceptions: number; assistance_requests: number; registration_percent: number; checkins_today: number; remaining_today: number;
  parish_statistics: ParishStats[]; daily_attendance: Array<{ date: string; label: string; count: number }>;
  recent_registrations: Array<{ id: string; full_name: string; parish_name: string | null; registration_number: string; registered_at: string; status: string }>;
  recent_checkins: Array<{ id: string; event_date: string; checked_in_at: string; registration: { full_name: string; registration_number: string } | null }>;
};

function time(value: string) { return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }).format(new Date(value)); }

export function AdminDashboard() {
  const [data, setData] = useState<Overview | null>(null); const [error, setError] = useState(""); const [loading, setLoading] = useState(true);
  useEffect(() => { void fetch("/api/admin/overview", { cache: "no-store" }).then(async (r) => { const json = await r.json(); if (!r.ok) throw new Error(json.error || "Dashboard unavailable."); setData(json); }).catch((e) => setError(e instanceof Error ? e.message : "Dashboard unavailable.")).finally(() => setLoading(false)); }, []);
  if (loading) return <div className="dashboard-loading"><LoaderCircle className="spin" /> Loading event data…</div>;
  if (error || !data) return <div className="admin-error" role="alert">{error || "Dashboard data is unavailable."}</div>;
  const maxAttendance = Math.max(1, ...data.daily_attendance.map((day) => day.count));
  const maxParishRegistrations = Math.max(1, ...data.parish_statistics.map((parish) => parish.confirmed_registrations));
  const maxParishAttendance = Math.max(1, ...data.parish_statistics.map((parish) => parish.checkins));
  return <div className="dashboard-content">
    <div className="dashboard-event-banner"><div><span className="eyebrow">Current event</span><h2 className="serif">{data.event.event_name}</h2><p><CalendarDays size={15} /> {formatEventDates(data.event.start_date, data.event.end_date)}</p></div><span className={`registration-state ${data.event.registration_open ? "state-open" : "state-closed"}`}><i />{data.event.registration_open ? "Registration open" : "Registration closed"}</span></div>
    <section className="kpi-grid">
      <div className="kpi-card card"><span className="kpi-icon kpi-navy"><UsersRound size={18} /></span><div><small>CONFIRMED REGISTRATIONS</small><strong>{data.confirmed_registrations.toLocaleString()} <i>/ {data.capacity.toLocaleString()}</i></strong><div className="progress-track"><span style={{ width: `${data.registration_percent}%` }} /></div><em>{data.total_registrations.toLocaleString()} total records · {data.registration_percent}% of capacity</em></div></div>
      <div className="kpi-card card"><span className="kpi-icon kpi-gold"><CircleDollarSign size={18} /></span><div><small>PLACES AVAILABLE</small><strong>{data.available_slots.toLocaleString()}</strong><em>Unique attendee capacity remaining</em></div></div>
      <div className="kpi-card card"><span className="kpi-icon kpi-green"><CheckCircle2 size={18} /></span><div><small>CHECKED IN TODAY</small><strong>{data.checkins_today.toLocaleString()}</strong><em>{data.remaining_today.toLocaleString()} scheduled today yet to arrive</em></div></div>
      <div className="kpi-card card"><span className="kpi-icon kpi-navy"><ClipboardList size={18} /></span><div><small>CANCELLED</small><strong>{data.cancelled_registrations.toLocaleString()}</strong><em>Capacity slots released</em></div></div>
      <div className="kpi-card card"><span className="kpi-icon kpi-gold"><UsersRound size={18} /></span><div><small>SHARED MOBILE EXCEPTIONS</small><strong>{data.duplicate_exceptions.toLocaleString()}</strong><em>Authorized and audit logged</em></div></div>
      <div className="kpi-card card"><span className="kpi-icon kpi-green"><CheckCircle2 size={18} /></span><div><small>ASSISTANCE REQUESTS</small><strong>{data.assistance_requests.toLocaleString()}</strong><em>Attendees requested support</em></div></div>
    </section>
    <section className="dashboard-panels"><div className="dashboard-panel card"><div className="panel-title"><div><span className="eyebrow">Daily attendance</span><h3>Guests checked in</h3></div><Link href="/admin/attendance">View report <ArrowRight size={14} /></Link></div>{data.daily_attendance.length ? <div className="attendance-chart">{data.daily_attendance.map((day) => <div className="chart-day" key={day.date}><div className="chart-bar-area"><span>{day.count.toLocaleString()}</span><i style={{ height: `${Math.max(5, Math.round(day.count / maxAttendance * 100))}%` }} /></div><small>{day.label}</small></div>)}</div> : <div className="chart-empty">Set the event dates to view daily attendance.</div>}</div>
      <div className="dashboard-panel card"><div className="panel-title"><div><span className="eyebrow">Latest entries</span><h3>Recent check-ins</h3></div><Link href="/admin/attendance">All attendance <ArrowRight size={14} /></Link></div>{data.recent_checkins.length ? <ul className="mini-list">{data.recent_checkins.map((item) => <li key={item.id}><span className="mini-check">✓</span><span><strong>{item.registration?.full_name ?? "Attendee"}</strong><small>{item.registration?.registration_number ?? ""}</small></span><time>{time(item.checked_in_at)}</time></li>)}</ul> : <div className="chart-empty">No check-ins recorded yet.</div>}</div></section>
    <section className="parish-chart-grid">{(["registrations", "attendance"] as const).map((kind) => <div className="dashboard-panel card" key={kind}><div className="panel-title"><div><span className="eyebrow">Parish-wise {kind}</span><h3>{kind === "registrations" ? "Confirmed attendees" : "Recorded check-ins"}</h3></div><Link href="/admin/parishes">Manage parishes <ArrowRight size={14} /></Link></div>{data.parish_statistics.length ? <div className="parish-bars">{data.parish_statistics.map((parish) => { const count = kind === "registrations" ? parish.confirmed_registrations : parish.checkins; const max = kind === "registrations" ? maxParishRegistrations : maxParishAttendance; return <div className="parish-bar-row" key={parish.parish_id}><span>{parish.parish_name}</span><div><i style={{ width: `${Math.max(count ? 3 : 0, Math.round(count / max * 100))}%` }} /></div><strong>{count}</strong></div>; })}</div> : <div className="chart-empty">Add parishes to view parish-wise totals.</div>}</div>)}</section>
    <section className="dashboard-panel card recent-registrations"><div className="panel-title"><div><span className="eyebrow">New arrivals</span><h3>Recent registrations</h3></div><Link href="/admin/registrations">Manage registrations <ArrowRight size={14} /></Link></div>{data.recent_registrations.length ? <div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>Attendee</th><th>Registration ID</th><th>Status</th><th>Registered</th></tr></thead><tbody>{data.recent_registrations.map((item) => <tr key={item.id}><td>{item.full_name}<small className="table-subline">{item.parish_name || "—"}</small></td><td className="table-mono">{item.registration_number}</td><td><span className={`table-status ${item.status}`}>{item.status}</span></td><td>{time(item.registered_at)}</td></tr>)}</tbody></table></div> : <div className="chart-empty">No registrations yet.</div>}</section>
  </div>;
}
