import Link from "next/link";
import Image from "next/image";

export function BrandMark({ light = false, churchName = "Our Lady of Visitation Church", logoUrl }: { light?: boolean; churchName?: string; logoUrl?: string | null }) {
  return (
    <Link href="/" className={`brand-mark${light ? " brand-mark-light" : ""}`} aria-label={`${churchName} home`}>
      {logoUrl ? <span className="brand-image" aria-hidden="true"><Image src={logoUrl} alt="" width={38} height={38} unoptimized /></span> : <span className="brand-symbol" aria-hidden="true"><span /><i /></span>}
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
          <Link href="/#about">About</Link><Link href="/#details">Event details</Link><Link href="/#faq">FAQs</Link>
        </nav>
        <Link href="/register" className="btn btn-primary header-cta">Register <span aria-hidden="true">↗</span></Link>
      </div>
    </header>
  );
}

export function SiteFooter({ contactEmail, contactPhone, churchName, logoUrl }: { contactEmail?: string | null; contactPhone?: string | null; churchName?: string; logoUrl?: string | null }) {
  return (
    <footer className="site-footer">
      <div className="container footer-inner">
        <div><BrandMark light churchName={churchName} logoUrl={logoUrl} /><p className="footer-note">A welcoming place of faith, prayer and community.</p></div>
        <div className="footer-contact"><span className="eyebrow">Parish office</span>
          {contactEmail ? <a href={`mailto:${contactEmail}`}>{contactEmail}</a> : <span>Contact details will be shared by the parish.</span>}
          {contactPhone && <a href={`tel:${contactPhone}`}>{contactPhone}</a>}
        </div>
        <div className="footer-bottom"><span>© {new Date().getFullYear()} Our Lady of Visitation Church</span><Link href="/admin/login">Staff sign in</Link></div>
      </div>
    </footer>
  );
}
