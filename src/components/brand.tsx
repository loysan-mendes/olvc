import Link from "next/link";
import Image from "next/image";
import { ArrowUpRight, MapPin } from "lucide-react";

// Use the church pin from the parish contact page, not the separate office address.
export const churchLocation = {
  name: "Our Lady of the Visitation Church",
  address: "Plot No. 3, Sector 42A, Seawoods West, Nerul, Navi Mumbai, Maharashtra 400706",
  mapsUrl: "https://www.google.com/maps?cid=9522486939158573297",
  embedUrl: "https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3772.0719971292165!2d73.01247041424398!3d19.016548858781736!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3be7c39837399213%3A0x8426ab6b3ad7f0f1!2sOur%20Lady%20of%20the%20Visitation%20Church!5e0!3m2!1sen!2sin!4v1627924210192!5m2!1sen!2sin",
};

export function BrandMark({ light = false, churchName = "Our Lady of Visitation Church", logoUrl }: { light?: boolean; churchName?: string; logoUrl?: string | null }) {
  return (
    <Link href="/" className={`brand-mark${light ? " brand-mark-light" : ""}`} aria-label={`${churchName} home`}>
      <span className="brand-image">
        <Image src={logoUrl || "/icon.png"} alt="" width={46} height={46} unoptimized={Boolean(logoUrl)} />
      </span>
      <span className="brand-copy"><strong>{churchName.toUpperCase()}</strong><small>CHURCH · EVENT PORTAL</small></span>
    </Link>
  );
}

export function SiteHeader({ churchName, logoUrl }: { churchName?: string; logoUrl?: string | null }) {
  return (
    <header className="site-header">
      <div className="container header-inner">
        <BrandMark churchName={churchName} logoUrl={logoUrl} />
        <nav aria-label="Main navigation" className="header-nav">
          <Link href="/#details">Event details</Link>
          <Link href="/#guidelines">Guidelines</Link>
          <Link href="/#about">About</Link>
          <Link href="/#faq">FAQs</Link>
        </nav>
      </div>
    </header>
  );
}

export function SiteFooter({ contactEmail, contactPhone, churchName, logoUrl }: { contactEmail?: string | null; contactPhone?: string | null; churchName?: string; logoUrl?: string | null }) {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div>
          <BrandMark light churchName={churchName} logoUrl={logoUrl} />
          <p className="footer-note">A welcoming place of faith, prayer and community.</p>
          <div className="footer-contact">
            <span className="eyebrow">Parish office</span>
            {contactEmail ? <a href={`mailto:${contactEmail}`}>{contactEmail}</a> : <span>Contact details will be shared by the parish.</span>}
            {contactPhone && <a href={`tel:${contactPhone}`}>{contactPhone}</a>}
          </div>
        </div>
        <div className="footer-location">
          <h2 className="eyebrow"><MapPin size={16} aria-hidden="true" /> Church location</h2>
          <address>{churchLocation.address}</address>
          <a href={churchLocation.mapsUrl} target="_blank" rel="noopener noreferrer">
            Open in Google Maps <ArrowUpRight size={16} aria-hidden="true" />
          </a>
        </div>
        <iframe className="footer-map" title={`Google Maps — ${churchLocation.name}, Nerul`}
          src={churchLocation.embedUrl} loading="lazy" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
        <div className="footer-bottom"><span>© {new Date().getFullYear()} Our Lady of Visitation Church</span><Link href="/admin/login">Staff sign in</Link></div>
      </div>
    </footer>
  );
}
