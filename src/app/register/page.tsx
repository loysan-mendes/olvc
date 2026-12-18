import Link from "next/link";
import { ArrowLeft, LockKeyhole } from "lucide-react";
import { BrandMark } from "@/components/brand";
import { readPublicEvent } from "@/lib/event";
import { formatEventDates } from "@/lib/format";
import { RegistrationForm } from "@/components/registration-form";
import { hasPassEmailConfig, hasTurnstileConfig } from "@/lib/env";

export const dynamic = "force-static";
export const revalidate = 30;

export default async function RegisterPage() {
  const event = await readPublicEvent();
  const turnstileConfigured = hasTurnstileConfig();
  return (
    <main className="form-page">
      <header className="form-header"><div className="container form-header-inner"><BrandMark churchName={event?.church_name} logoUrl={event?.logo_url} /><Link href="/" className="back-link"><ArrowLeft size={16} /> Back to event</Link></div></header>
      <div className="container register-layout">
        <aside className="register-aside">
          <p className="eyebrow">Our Lady of Visitation Church</p>
          <h1 className="serif">Reserve your<br /><em>place.</em></h1>
          <p className="register-lede">Register one person at a time. Each attendee gets a personal QR pass to download or print.</p>
          <div className="register-event-card">
            <div className="event-card-icon"><span>✝</span></div>
            <div><small>EVENT</small><strong>{event?.event_name ?? "Special Spiritual Gathering"}</strong><span>{formatEventDates(event?.start_date, event?.end_date)}</span></div>
          </div>
          <div className="privacy-note"><LockKeyhole size={16} /><span>Your details are used only to manage event registration and entry.</span></div>
        </aside>
        <section className="register-panel card">
          <div className="panel-heading"><span className="eyebrow">Attendee details</span><h2 className="serif">Tell us a little about you.</h2><p>Fields marked with an asterisk are required.</p></div>
          <p className="register-recovery">Already registered? <Link href="/ticket" className="text-link">Find my passes</Link></p>
          {!event ? <div className="setup-message"><strong>Registration is being prepared.</strong><p>The parish has not opened online registration yet. Please check back or contact the parish office.</p><Link href="/" className="text-link">Return to event page <ArrowLeft size={15} /></Link></div>
            : !turnstileConfigured ? <div className="setup-message"><strong>Online registration is being prepared.</strong><p>The parish will open registration after its anti-spam protection is configured. Please check back or contact the parish office.</p><Link href="/" className="text-link">Return to event page <ArrowLeft size={15} /></Link></div>
            : !event.parishes?.length ? <div className="setup-message"><strong>Parish choices are being prepared.</strong><p>The parish office is setting up the parish list. Please check back later.</p><Link href="/" className="text-link">Return to event page <ArrowLeft size={15} /></Link></div>
            : !event.registration_open || !event.start_date || !event.end_date || (event.available_slots ?? 0) < 1
              ? <div className="setup-message"><strong>{(event.available_slots ?? 0) < 1 && event.registration_open ? "All places have been reserved." : "Registration is not open yet."}</strong><p>{(event.available_slots ?? 0) < 1 && event.registration_open ? "The parish has reached the event capacity." : "Please check back for registration updates."}</p><Link href="/" className="text-link">Return to event page <ArrowLeft size={15} /></Link></div>
            : !hasPassEmailConfig() ? <div className="setup-message">Registration is temporarily unavailable. Please try again later or contact the parish office.</div>
              : <RegistrationForm event={event} />}
          <div className="form-capacity"><span className="capacity-dot" /> {event ? `${event.available_slots ?? 0} of ${event.capacity} places remaining` : "Event details are being finalized"}</div>
        </section>
      </div>
      <div className="form-bottom"><span>Our Lady of Visitation Church</span><span>Safe, simple registration</span></div>
    </main>
  );
}
