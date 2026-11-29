"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import QRCode from "qrcode";
import { ArrowLeft, Download, LoaderCircle, ShieldCheck } from "lucide-react";
import type { EventSettings } from "@/lib/event";
import { formatEventDates } from "@/lib/format";
import { qrPayload } from "@/lib/security/qr";

export type TicketData = {
  token: string;
  registration: { full_name: string; registration_number: string; status: string; registered_at?: string; parish_name?: string | null; event_days?: string[]; accepted_rules_version?: number; accepted_rules?: Array<{ text?: string }> };
  event: Partial<EventSettings> | null;
};

export function TicketPass({ data }: { data: TicketData }) {
  const [qr, setQr] = useState("");
  const [qrError, setQrError] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const event = { ...data.event };
  const sortedEventDays = [...(data.registration.event_days ?? [])].sort((a, b) => a.localeCompare(b));

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrPayload(data.token), { width: 420, margin: 2, errorCorrectionLevel: "H", color: { dark: "#172a43", light: "#fffefa" } })
      .then((value) => { if (active) { setQr(value); setQrError(false); } })
      .catch(() => { if (active) setQrError(true); });
    return () => { active = false; };
  }, [data.token]);

  async function downloadPdf() {
    if (!qr) return;
    setDownloading(true);
    try {
      const { jsPDF } = await import("jspdf");
      const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });
      const width = doc.internal.pageSize.getWidth();
      doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F");
      doc.setDrawColor(185, 146, 86); doc.setLineWidth(.45); doc.rect(8, 8, width - 16, 194);
      doc.setTextColor(23, 42, 67); doc.setFont("times", "bold"); doc.setFontSize(12);
      doc.text((event.church_name || "Our Lady of Visitation Church").toUpperCase(), width / 2, 22, { align: "center" });
      doc.setDrawColor(185, 146, 86); doc.line(24, 29, width - 24, 29);
      doc.setFont("times", "normal"); doc.setFontSize(20); doc.text(event.event_name || "Special Spiritual Gathering", width / 2, 42, { align: "center", maxWidth: width - 30 });
      doc.setTextColor(115, 124, 135); doc.setFont("helvetica", "normal"); doc.setFontSize(9);
      doc.text(formatEventDates(event.start_date, event.end_date), width / 2, 51, { align: "center" });
      doc.setTextColor(32, 43, 58); doc.setFont("times", "bold"); doc.setFontSize(15);
      doc.text(data.registration.full_name, width / 2, 65, { align: "center", maxWidth: width - 30 });
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(105, 116, 131);
      doc.text(`Registration ID  ${data.registration.registration_number}`, width / 2, 72, { align: "center" });
      doc.text(`Parish  ${data.registration.parish_name || "—"}`, width / 2, 78, { align: "center" });
      doc.addImage(qr, "PNG", (width - 58) / 2, 83, 58, 58);
      doc.setTextColor(33, 128, 94); doc.setFont("helvetica", "bold"); doc.setFontSize(9);
      doc.text(`REGISTRATION ${data.registration.status.toUpperCase()}`, width / 2, 147, { align: "center" });
      doc.setTextColor(105, 116, 131); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      const selectedDates = sortedEventDays.map((date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`)));
      doc.text(`Selected dates: ${selectedDates.join(", ") || "—"}`, width / 2, 155, { align: "center", maxWidth: width - 30 });
      doc.text("Present this QR pass at the entry. Follow the exit and re-entry policy.", width / 2, 164, { align: "center", maxWidth: width - 30 });
      doc.text("Keep your pass private. One QR is valid on selected dates only.", width / 2, 173, { align: "center", maxWidth: width - 30 });
      const rules = (data.registration.accepted_rules ?? []).map((rule) => rule.text).filter((rule): rule is string => Boolean(rule));
      doc.addPage("a5", "portrait");
      doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F");
      doc.setDrawColor(185, 146, 86); doc.setLineWidth(.45); doc.rect(8, 8, width - 16, 194);
      doc.setTextColor(23, 42, 67); doc.setFont("times", "bold"); doc.setFontSize(18); doc.text("Event rules & guidance", 15, 25);
      doc.setFont("helvetica", "normal"); doc.setFontSize(9); doc.setTextColor(105, 116, 131);
      doc.text(`${data.registration.full_name} · ${data.registration.registration_number}`, 15, 33);
      doc.text(`Rules version ${data.registration.accepted_rules_version ?? "—"}`, 15, 39);
      let y = 51;
      for (const [index, rule] of rules.entries()) {
        const lines = doc.splitTextToSize(`${index + 1}. ${rule}`, width - 34) as string[];
        if (y + lines.length * 5 + 4 > 192) { doc.addPage("a5", "portrait"); doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F"); doc.setDrawColor(185, 146, 86); doc.rect(8, 8, width - 16, 194); y = 22; }
        doc.setTextColor(32, 43, 58); doc.setFontSize(9); doc.text(lines, 15, y); y += lines.length * 5 + 5;
      }
      const footerLines = doc.splitTextToSize("Bring drinking water and follow volunteer instructions. Maintain discipline and cleanliness.", width - 30) as string[];
      if (y + 5 + footerLines.length * 4.5 > 194) {
        doc.addPage("a5", "portrait");
        doc.setFillColor(248, 246, 241); doc.rect(0, 0, width, 210, "F");
        doc.setDrawColor(185, 146, 86); doc.rect(8, 8, width - 16, 194);
        y = 22;
      }
      doc.setFontSize(8); doc.setTextColor(105, 116, 131); doc.text(footerLines, 15, y + 4);
      doc.save(`${data.registration.registration_number}-pass.pdf`);
    } finally { setDownloading(false); }
  }

  return (
    <div className="ticket-wrap">
      <div className="ticket-topline"><Link href="/" className="back-link"><ArrowLeft size={15} /> Event page</Link><span><ShieldCheck size={15} /> Secure digital pass</span></div>
      <div className="ticket-paper">
        <div className="ticket-cut ticket-cut-left" /><div className="ticket-cut ticket-cut-right" />
        <div className="ticket-brand"><span className="ticket-cross">✝</span><span>{event.church_name || "Our Lady of Visitation Church"}</span></div>
        <span className="eyebrow">EVENT PASS · SELECTED DAYS</span>
        <h1 className="serif">{event.event_name || "Special Spiritual Gathering"}</h1>
        <p className="ticket-date">{formatEventDates(event.start_date, event.end_date)}</p>
        <div className="ticket-divider" />
        <div className="ticket-person"><span>REGISTERED GUEST</span><strong>{data.registration.full_name}</strong><small>{data.registration.registration_number}</small><small>{data.registration.parish_name || "Parish not listed"}</small></div>
        <div className="ticket-qr">{qr ? <Image src={qr} alt="Your unique entry QR code" width={300} height={300} unoptimized /> : qrError ? <span className="muted">QR preview unavailable</span> : <LoaderCircle className="spin" size={24} />}</div>
        <div className="ticket-confirm"><span className="confirm-check">✓</span><span><strong>Registration {data.registration.status}</strong><small>{sortedEventDays.map((date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))).join(" · ") || "No dates listed"}</small></span></div>
        {event.venue && <p className="ticket-venue">{event.venue}</p>}
        <div className="ticket-instruction">Please show this QR code at the entrance. Keep your pass private and do not share it.</div>
      </div>
      {(data.registration.accepted_rules?.length ?? 0) > 0 && <div className="ticket-rules"><h2 className="serif">Event rules</h2><ol>{data.registration.accepted_rules?.map((rule, index) => <li key={index}>{rule.text}</li>)}</ol></div>}
      <button className="btn btn-primary ticket-download" onClick={downloadPdf} disabled={!qr || downloading}>{downloading ? <><LoaderCircle size={16} className="spin" /> Preparing your pass…</> : <><Download size={16} /> Download PDF pass</>}</button>
    </div>
  );
}

export function RegistrationSuccess() {
  const [ticket, setTicket] = useState<TicketData | null>(null);
  const [missing, setMissing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function load() {
      const raw = sessionStorage.getItem("olvc-ticket");
      if (!raw) { if (active) setMissing(true); return; }
      try {
        const saved = JSON.parse(raw) as { token?: string };
        if (!saved.token) { if (active) setMissing(true); return; }
        const response = await fetch("/api/ticket", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: saved.token }) });
        if (response.status === 404) { if (active) setMissing(true); return; }
        if (!response.ok) {
          const payload = await response.json().catch(() => ({})) as { error?: string };
          if (active) setLoadError(payload.error || "Ticket details are temporarily unavailable.");
          return;
        }
        const result = await response.json();
        if (active) setTicket({ token: saved.token, ...result });
      } catch (err) {
        if (!active) return;
        if (err instanceof SyntaxError) setMissing(true);
        else setLoadError("We could not load your pass right now. Please retry.");
      }
    }
    void load();
    return () => { active = false; };
  }, [attempt]);

  if (ticket) return <div className="success-view"><div className="success-heading"><span className="success-symbol">✓</span><p className="eyebrow">Registration confirmed</p><h1 className="serif">We look forward<br />to welcoming you.</h1><p>Your place is reserved. Download and keep this QR pass for the event entrance.</p></div><TicketPass data={ticket} /><p className="success-recovery">Pass recovery is paused. If you lose this pass, contact the parish office.</p></div>;
  if (loadError) return <div className="success-empty"><span className="success-symbol">!</span><h1 className="serif">Could not load your pass.</h1><p>{loadError}</p><button type="button" className="btn btn-primary" onClick={() => { setLoadError(""); setAttempt((n) => n + 1); }}>Try again</button></div>;
  return <div className="success-empty"><span className="success-symbol">{missing ? "!" : <LoaderCircle size={22} className="spin" />}</span><h1 className="serif">{missing ? "Your pass is not on this device." : "Preparing your pass…"}</h1><p>{missing ? "The pass is only shown after registration in the same browser. If you lose it, contact the parish office." : "Please keep this page open for a moment."}</p>{missing && <Link className="btn btn-primary" href="/">Return to the event <ArrowLeft size={16} /></Link>}</div>;
}
