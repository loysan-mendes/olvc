import Link from "next/link";
import { BrandMark } from "@/components/brand";

export default function TicketPage() {
  return <main className="pass-page"><header className="form-header"><div className="container form-header-inner"><BrandMark /><Link className="back-link" href="/">Return to event</Link></div></header><div className="container pass-content"><div className="success-empty"><span className="success-symbol">!</span><h1 className="serif">Pass recovery is paused.</h1><p>Please download your pass after registering. If you lose it, contact the parish office for help.</p><Link className="btn btn-primary" href="/">Return to the event</Link></div></div></main>;
}
