import Link from "next/link";
import { BrandMark } from "@/components/brand";
import { RegistrationSuccess } from "@/components/ticket-pass";

export default function RegistrationSuccessPage() {
  return <main className="pass-page"><header className="form-header"><div className="container form-header-inner"><BrandMark /><Link className="back-link" href="/">Return to event</Link></div></header><div className="container pass-content"><RegistrationSuccess /></div></main>;
}
