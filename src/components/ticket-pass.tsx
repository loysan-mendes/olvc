"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import QRCode from "qrcode";
import { ArrowLeft, Download, LoaderCircle, ShieldCheck } from "lucide-react";
import { createPassPdf, type TicketData } from "@/lib/pass-pdf";
import { conventionTime } from "@/lib/convention";
import { formatEventDates } from "@/lib/format";
import { qrPayload } from "@/lib/security/qr";

export type { TicketData } from "@/lib/pass-pdf";

export function TicketPass({ data, children }: { data: TicketData; children?: ReactNode }) {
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
      const doc = await createPassPdf(data, qr);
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
        <p className="ticket-date">{formatEventDates(event.start_date, event.end_date)} · {conventionTime}</p>
        <div className="ticket-divider" />
        <div className="ticket-person"><span>REGISTERED GUEST</span><strong>{data.registration.full_name}</strong><small>{data.registration.registration_number}</small><small>{data.registration.parish_name || "Parish not listed"}</small></div>
        <div className="ticket-qr">{qr ? <Image src={qr} alt="Your unique entry QR code" width={300} height={300} unoptimized /> : qrError ? <span className="muted">QR preview unavailable</span> : <LoaderCircle className="spin" size={24} />}</div>
        <div className="ticket-confirm"><span className="confirm-check">✓</span><span><strong>Registration {data.registration.status}</strong><small>{sortedEventDays.map((date) => new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))).join(" · ") || "No dates listed"}</small></span></div>
        {event.venue && <p className="ticket-venue">{event.venue}</p>}
        <div className="ticket-instruction">Please show this QR code at the entrance. Keep your pass private and do not share it.</div>
      </div>
      <button className="btn btn-primary ticket-download" onClick={downloadPdf} disabled={!qr || downloading}>{downloading ? <><LoaderCircle size={16} className="spin" /> Preparing your pass…</> : <><Download size={16} /> Download PDF pass</>}</button>
      {children}
      {(data.registration.accepted_rules?.length ?? 0) > 0 && <div className="ticket-rules"><h2 className="serif">Guidelines for attendees</h2><Link href="/#guidelines" className="text-link">Check for updates</Link><ol>{data.registration.accepted_rules?.map((rule, index) => <li key={index}>{rule.text}</li>)}</ol></div>}
    </div>
  );
}
