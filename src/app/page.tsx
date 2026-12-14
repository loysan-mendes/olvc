import type { Viewport } from "next";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight, CalendarDays, MapPin } from "lucide-react";
import { churchLocation, SiteFooter, SiteHeader } from "@/components/brand";
import { defaultEvent, readPublicEvent } from "@/lib/event";
import { formatEventDates } from "@/lib/format";
import { hasTurnstileConfig } from "@/lib/env";
import { conventionTimes, defaultConventionGuidelines } from "@/lib/convention";

export const dynamic = "force-static";
export const revalidate = 30;
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

const convention = {
  name: "Grace Anointing Bible Convention",
  startDate: "2027-01-22",
  endDate: "2027-01-24",
  priest: "Rev. Fr. Dominic Valanmanal",
  venue: churchLocation.name,
  poster: "/grace-anointing-bible-convention-poster.jpeg",
};

export default async function HomePage() {
  const liveEvent = await readPublicEvent();
  const event = liveEvent ?? defaultEvent;
  const isConvention =
    event.event_name === defaultEvent.event_name ||
    event.event_name.toLowerCase().includes(convention.name.toLowerCase());
  const startDate = event.start_date ?? (isConvention ? convention.startDate : null);
  const endDate = event.end_date ?? (isConvention ? convention.endDate : null);
  const showPoster = isConvention && startDate === convention.startDate && endDate === convention.endDate;
  const eventName = event.event_name === defaultEvent.event_name ? convention.name : event.event_name;
  const guest = event.visiting_priest_name || (isConvention ? convention.priest : null);
  const guidelines = liveEvent ? liveEvent.event_rules ?? [] : defaultConventionGuidelines;
  const venue = event.venue || (isConvention ? convention.venue : null);
  // The published convention venue may include the older, abbreviated address.
  const showAddress = showPoster && (
    !event.venue || [event.church_name, convention.venue].includes(event.venue) ||
    event.venue.startsWith(`${convention.venue} Seawoods,`)
  );
  const turnstileConfigured = hasTurnstileConfig();
  const canRegister = Boolean(turnstileConfigured && liveEvent?.registration_open && liveEvent.start_date && liveEvent.end_date);
  const slots = liveEvent?.available_slots ?? 0;
  const isOpen = canRegister && slots > 0;
  const availability = canRegister
    ? slots > 0 ? `${slots.toLocaleString("en-IN")} places available` : "All registration places have been reserved"
    : "Registration is not open yet";

  return (
    <>
      <SiteHeader churchName={event.church_name} logoUrl={event.logo_url} />
      <main>
        <section className="hero" aria-labelledby="event-title">
          <div className="container hero-grid">
            <div className="hero-copy">
              {isConvention && <p className="eyebrow hero-eyebrow">English · Mumbai</p>}
              <h1 className="serif" id="event-title">
                {eventName === convention.name ? <>Grace Anointing <em>Bible Convention</em></> : eventName}
              </h1>
              {guest && <p className="hero-guest">
                Led by <strong>{guest}</strong>
                {guest === convention.priest && <span>Founder and Director<br />Marian Retreat Centre<br />Anakkara, Kerala</span>}
              </p>}

              <dl className="hero-facts" id="details">
                <div className="hero-fact">
                  <dt><CalendarDays size={20} aria-hidden="true" />{showPoster ? "Dates & times" : "Dates"}</dt>
                  <dd>
                    <strong>{startDate && endDate ? formatEventDates(startDate, endDate) : "Dates to be announced"}</strong>
                    {showPoster && <>
                      <span>Programme on Fri &amp; Sat, {conventionTimes[convention.startDate]}</span>
                      <span>Programme on Sun, {conventionTimes[convention.endDate]}</span>
                    </>}
                  </dd>
                </div>
                <div className="hero-fact">
                  <dt><MapPin size={20} aria-hidden="true" />Venue</dt>
                  <dd>
                    <strong>{showAddress ? convention.venue : venue || "Venue details to be announced"}</strong>
                    {showAddress && (
                      <a className="venue-address" href={churchLocation.mapsUrl} target="_blank" rel="noopener noreferrer">
                        {churchLocation.address}
                      </a>
                    )}
                  </dd>
                </div>
              </dl>

              <div className="hero-registration">
                <Link href="/register" className={`btn ${isOpen ? "btn-primary" : "btn-outline"}`}>
                  {isOpen ? "Register now" : "Registration information"}<ArrowRight size={16} aria-hidden="true" />
                </Link>
                <p className="hero-status">{availability}</p>
                <Link href="/ticket" className="text-link">Find my passes <ArrowRight size={15} aria-hidden="true" /></Link>
              </div>
            </div>

            <figure className="hero-photo">
              <Image
                src="/olvc-church.jpeg"
                alt="Front entrance of Our Lady of the Visitation Church in Nerul"
                width={1280}
                height={960}
                sizes="(max-width: 760px) calc(100vw - 48px), (max-width: 1168px) 45vw, 500px"
                preload
              />
              <figcaption>Our Lady of the Visitation Church, Nerul</figcaption>
            </figure>
          </div>
        </section>

        {guidelines.length > 0 && (
          <section className="guidelines-section" id="guidelines" aria-labelledby="guidelines-heading">
            <div className="container">
              {showPoster && <p className="eyebrow">Grace Anointing Bible Convention Mumbai 2027</p>}
              <h2 className="serif" id="guidelines-heading">Guidelines for attendees</h2>
              <ol>{guidelines.map((rule, index) => <li key={index}>{rule}</li>)}</ol>
            </div>
          </section>
        )}

        {showPoster && (
          <section className="poster-section" aria-labelledby="poster-heading">
            <div className="container poster-layout">
              <div className="poster-copy">
                <h2 className="serif" id="poster-heading">Convention programme</h2>
                <ul className="programme-list">
                  <li>Holy Eucharist and Eucharistic adoration</li>
                  <li>Preaching of the Word of God</li>
                  <li>Deliverance and healing ministry</li>
                  <li>Praise and worship, rosary, and spiritual sharing</li>
                </ul>
              </div>
              <a className="poster-image-link" href={convention.poster} target="_blank" rel="noreferrer">
                <Image src={convention.poster} alt="Grace Anointing Bible Convention poster" width={765} height={1280} sizes="(max-width: 760px) 100vw, 360px" />
                <span className="text-link poster-open">View full poster <ArrowRight size={15} aria-hidden="true" /></span>
              </a>
            </div>
          </section>
        )}

        <section className="intro-section" id="about">
          <div className="container intro-grid">
            <div className="intro-heading"><h2 className="serif">About the gathering</h2></div>
            <div className="intro-body">
              <p>{event.event_description && event.event_description !== defaultEvent.event_description
                ? event.event_description
                : "Our parish warmly invites you to spend these days in prayer and community. Whether you come with family or on your own, you will be welcome here."}</p>
              {guest && event.visiting_priest_details && (
                <div className="priest-note">
                  <span className="priest-cross" aria-hidden="true">✝</span>
                  <div><small>GUEST MINISTRY</small><strong>{guest}</strong><span>{event.visiting_priest_details}</span></div>
                </div>
              )}
            </div>
          </div>
        </section>

        <section className="faq-section" id="faq"><div className="container faq-grid"><div><h2 className="serif">Questions &amp; answers</h2></div>
          <div className="faq-list"><details><summary>How do I reserve a place?<span aria-hidden="true">+</span></summary><p>Register each person separately. Up to two attendees can use the same mobile number. Each person chooses their own days and receives a separate QR pass to download or print.</p></details>
            <details><summary>Do I need to register for each day?<span aria-hidden="true">+</span></summary><p>Register once and select the days you plan to attend. Your QR pass is valid on your selected days only.</p></details>
            <details><summary>What should I bring?<span aria-hidden="true">+</span></summary><p>Please bring your QR pass on your phone or as a printed copy, and check the <a className="text-link" href="#guidelines">attendee guidelines</a> before you travel.</p></details>
            <details><summary>Where can I ask for help?<span aria-hidden="true">+</span></summary><p>Please contact the parish office using the details in the footer.</p></details>
          </div></div></section>
      </main>
      <SiteFooter contactEmail={event.contact_email} contactPhone={event.contact_phone} churchName={event.church_name} logoUrl={event.logo_url} />
    </>
  );
}
