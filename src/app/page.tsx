import Link from "next/link";
import Image from "next/image";
import { ArrowDown, ArrowRight, CalendarDays, MapPin, ShieldCheck, UsersRound } from "lucide-react";
import { SiteFooter, SiteHeader } from "@/components/brand";
import { defaultEvent, readPublicEvent } from "@/lib/event";
import { formatEventDates } from "@/lib/format";
import { hasTurnstileConfig } from "@/lib/env";

export const dynamic = "force-static";
export const revalidate = 30;

export default async function HomePage() {
  const liveEvent = await readPublicEvent();
  const event = liveEvent ?? defaultEvent;
  const turnstileConfigured = hasTurnstileConfig();
  const isOpen = Boolean(turnstileConfigured && liveEvent?.registration_open && liveEvent.start_date && liveEvent.end_date && (liveEvent.available_slots ?? 0) > 0);
  const dateText = formatEventDates(event.start_date, event.end_date);
  const availability = !turnstileConfigured
    ? "Registration setup is being finalized"
    : liveEvent
    ? liveEvent.registration_open
      ? (liveEvent.available_slots ?? 0) > 0 ? `${liveEvent.available_slots} places available` : "All registration places have been reserved"
      : "Registration opens soon"
    : "Registration details are being prepared";

  return (
    <>
      <SiteHeader churchName={event.church_name} logoUrl={event.logo_url} />
      <main>
        <section className="hero">
          <div className="hero-orb hero-orb-one" /><div className="hero-orb hero-orb-two" />
          <div className="container hero-grid">
            <div className="hero-copy">
              <div className="hero-kicker"><span className="kicker-line" /> OUR LADY OF VISITATION CHURCH</div>
              <p className="eyebrow hero-eyebrow">A gathering in faith</p>
              <h1 className="serif">A time to pause.<br /><em>A moment to renew.</em></h1>
              <p className="hero-description">Join our parish community for a special spiritual gathering with a visiting priest — three days set aside for prayer, reflection and fellowship.</p>
              <div className="hero-actions">
                <Link href="/register" className={`btn ${isOpen ? "btn-gold" : "btn-outline hero-closed"}`}>
                  {isOpen ? "Reserve your place" : "Registration information"}<ArrowRight size={16} />
                </Link>
                <a className="text-link" href="#about">Discover the gathering <ArrowDown size={15} /></a>
              </div>
              <div className="hero-status"><span className={`status-dot ${isOpen ? "is-open" : ""}`} />{availability}</div>
            </div>
            <div className="hero-art" aria-label="Church inspired illustration">
              <div className="art-frame"><div className="art-sun" /><div className="art-halo" />
                <div className="art-window"><div className="window-cross" /><div className="window-arch" /></div>
                <div className="art-columns"><i /><i /><i /></div>
                <div className="art-steps"><i /><i /><i /></div>
                <div className="art-caption"><span className="caption-mark">✝</span><span>WELCOME<br /><small>COME AS YOU ARE</small></span></div>
                <span className="art-number">22 <b>—</b> 24</span>
              </div>
              <div className="art-seal"><span>OLVC</span><i>✝</i><small>FAITH · HOPE · LOVE</small></div>
            </div>
          </div>
          <div className="hero-bottom-line"><span /></div>
        </section>

        <section className="event-facts" id="details">
          <div className="container facts-grid">
            <div className="fact"><span className="fact-icon"><CalendarDays size={18} /></span><div><small>WHEN</small><strong>{dateText}</strong></div></div>
            <div className="fact"><span className="fact-icon"><MapPin size={18} /></span><div><small>WHERE</small><strong>{event.venue || "Venue details shared soon"}</strong></div></div>
            <div className="fact"><span className="fact-icon"><UsersRound size={18} /></span><div><small>WHO</small><strong>Our parish community</strong></div></div>
            <div className="fact fact-capacity"><span className="fact-icon"><ShieldCheck size={18} /></span><div><small>PLACES</small><strong>{liveEvent ? `${liveEvent.available_slots ?? 0} of ${event.capacity} remaining` : `Limited · ${event.capacity.toLocaleString()} capacity`}</strong></div></div>
          </div>
        </section>

        <section className="poster-section" aria-labelledby="poster-heading">
          <div className="container poster-layout">
            <div className="poster-copy">
              <p className="eyebrow">Save the dates</p>
              <h2 className="serif" id="poster-heading">Grace Anointing<br /><em>Bible Convention</em></h2>
              <p className="poster-edition">English · Mumbai</p>
              <p className="poster-date">{event.start_date && event.end_date ? dateText : "22nd, 23rd & 24th January"}</p>
              <p className="poster-description">Join {event.visiting_priest_name || "Rev. Fr. Dominic Valanmanal"} for three days of prayer, worship and spiritual sharing at {event.church_name}.</p>
              <a className="text-link poster-open" href="/grace-anointing-bible-convention-poster.jpeg" target="_blank" rel="noreferrer">View full poster <ArrowRight size={15} /></a>
            </div>
            <a className="poster-image-link" href="/grace-anointing-bible-convention-poster.jpeg" target="_blank" rel="noreferrer" aria-label="Open the full Grace Anointing Bible Convention poster">
              <Image src="/grace-anointing-bible-convention-poster.jpeg" alt="Grace Anointing Bible Convention poster, English in Mumbai, 22nd to 24th January 2027, led by Rev. Fr. Dominic Valanmanal." width={765} height={1280} sizes="(max-width: 760px) 100vw, 40vw" />
            </a>
          </div>
        </section>

        <section className="intro-section" id="about">
          <div className="container intro-grid">
            <div className="intro-heading"><p className="eyebrow">A little space for the soul</p><h2 className="serif">Come together.<br /><em>Be renewed.</em></h2><span className="gold-rule" /></div>
            <div className="intro-body"><p className="intro-lead">There are moments in life when we need to step away from the noise and listen a little more closely.</p>
              <p>{event.event_description}</p>
              <p>Our parish warmly invites you to spend these days in prayer and community. Whether you come with family or on your own, you will be welcome here.</p>
              <div className="priest-note"><span className="priest-cross">✝</span><div><small>GUEST MINISTRY</small><strong>{event.visiting_priest_name || "A visiting priest"}</strong><span>{event.visiting_priest_details || "Details will be shared by the parish."}</span></div></div>
            </div>
          </div>
        </section>

        <section className="days-section">
          <div className="container days-layout">
            <div><p className="eyebrow">Three days · One community</p><h2 className="serif">A simple invitation<br /><em>to be present.</em></h2><p className="muted days-copy">Each day is an opportunity to gather, reflect and share in the life of our parish.</p></div>
            <div className="day-cards">
              {[22, 23, 24].map((day, index) => <div className="day-card" key={day}><span className="day-index">0{index + 1}</span><strong className="serif">{day}</strong><span className="day-label">Day {index + 1}</span><i /></div>)}
            </div>
          </div>
        </section>

        <section className="registration-band">
          <div className="container band-inner"><div><span className="eyebrow">A place is waiting for you</span><h2 className="serif">We would be glad to see you.</h2></div><Link href="/register" className="btn btn-primary">{isOpen ? "Register now" : "View registration"}<ArrowRight size={16} /></Link></div>
        </section>

        <section className="faq-section" id="faq"><div className="container faq-grid"><div><p className="eyebrow">A few helpful notes</p><h2 className="serif">Questions &<br /><em>answers.</em></h2></div>
          <div className="faq-list"><details><summary>How do I reserve a place?<span>+</span></summary><p>Complete the online form with your name, mobile number, parish, selected event days, and acceptance of the event rules. A personal QR pass will be shown after registration while places remain available.</p></details>
            <details><summary>Do I need to register for each day?<span>+</span></summary><p>No. Make one registration and select which of the three event days (one, two, or all three) you plan to attend. Your QR pass is valid on your selected days only.</p></details>
            <details><summary>What should I bring?<span>+</span></summary><p>Please bring your QR pass on your phone or as a printed copy, and follow the published event rules displayed during registration and on your pass.</p></details>
            <details><summary>Where can I ask for help?<span>+</span></summary><p>Please contact the parish office using the details in the footer. Venue and schedule information will be updated here.</p></details>
          </div></div></section>
      </main>
      <SiteFooter contactEmail={event.contact_email} contactPhone={event.contact_phone} churchName={event.church_name} logoUrl={event.logo_url} />
    </>
  );
}
