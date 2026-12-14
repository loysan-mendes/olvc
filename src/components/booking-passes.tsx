"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { postRegistrationJson } from "@/lib/registration-recovery";
import { LEGACY_BOOKING_KEY, RECOVERY_CODE_PATTERN, SAVED_BOOKINGS_KEY } from "@/lib/booking";
import { TicketPass, type TicketData } from "@/components/ticket-pass";

type Credentials = { recovery_code: string } | { token: string };
type PassResult = { passes: TicketData[]; code?: string; error?: string; retry?: boolean; limited?: boolean };

function initialCredentials(confirmation: boolean): Credentials | null {
  const fragment = window.location.hash.slice(1);
  if (fragment) return { recovery_code: fragment };
  try {
    if (confirmation) {
      const oldTicket = JSON.parse(sessionStorage.getItem("olvc-ticket") ?? "null") as { token?: string } | null;
      if (oldTicket?.token) return { token: oldTicket.token };
    }
  } catch { /* Recovery links also work without browser storage. */ }
  return null;
}

function readSavedCodes(): string[] {
  try {
    const legacy = localStorage.getItem(LEGACY_BOOKING_KEY);
    const saved: unknown = JSON.parse(localStorage.getItem(SAVED_BOOKINGS_KEY) ?? "[]");
    const codes = [legacy, ...(Array.isArray(saved) ? saved : [])];
    return [...new Set(codes.filter((code): code is string => typeof code === "string" && RECOVERY_CODE_PATTERN.test(code)))];
  } catch { return []; }
}

async function fetchPasses(credentials: Credentials | null, signal: AbortSignal): Promise<PassResult> {
  if (!credentials) return { passes: [] };
  if ("recovery_code" in credentials && !RECOVERY_CODE_PATTERN.test(credentials.recovery_code)) {
    return { passes: [], error: "This pass link is incomplete. Open the full link from your confirmation email or saved copy." };
  }
  try {
    const { response, data } = await postRegistrationJson("/api/ticket", credentials, signal, 15000);
    if (!response.ok) return { passes: [], error: data.error || "Could not load your passes.", retry: response.status === 429 || response.status >= 500, limited: response.status === 429 };
    if ("token" in credentials) return { passes: [{ token: credentials.token, registration: data.registration, event: data.event }] };
    const passes = (data.passes as Omit<TicketData, "event">[]).map((pass) => ({ ...pass, event: data.event }));
    return { passes, code: credentials.recovery_code };
  } catch {
    return { passes: [], error: "Could not load your passes. Check your connection and try again.", retry: true };
  }
}

export function BookingPasses({ confirmation = false }: { confirmation?: boolean }) {
  const [result, setResult] = useState<PassResult | null>(null);
  const [attempt, setAttempt] = useState<{ credentials: Credentials | null } | null>(null);
  const [selected, setSelected] = useState(0);
  const [savedCodes, setSavedCodes] = useState<string[]>([]);
  const [passNotice, setPassNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const credentials = attempt ? attempt.credentials : initialCredentials(confirmation);
    // Fragment-only navigation keeps the page mounted, including back/forward.
    function onHashChange() {
      controller.abort();
      setSelected(0);
      setPassNotice("");
      setResult(null);
      const code = window.location.hash.slice(1);
      setAttempt({ credentials: code ? { recovery_code: code } : null });
    }
    window.addEventListener("hashchange", onHashChange);
    async function load() {
      let next = await fetchPasses(credentials, controller.signal);
      // During a rush the booking can succeed but its first pass lookup can time out.
      if (confirmation && next.retry && !next.limited && !controller.signal.aborted) {
        await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 500));
        if (controller.signal.aborted) return;
        next = await fetchPasses(credentials, controller.signal);
      }
      if (controller.signal.aborted) return;
      setSavedCodes(readSavedCodes());
      setResult(next);
    }
    void load();
    return () => {
      window.removeEventListener("hashchange", onHashChange);
      controller.abort();
    };
  }, [attempt, confirmation]);

  function openBooking(code: string) {
    setSelected(0);
    setPassNotice("");
    setResult(null);
    setAttempt({ credentials: { recovery_code: code } });
  }

  const passes = result?.passes ?? [];
  const pass = passes[selected];
  const linkToken = result?.code;

  async function copyLink(code: string) {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/ticket#${code}`);
      setPassNotice("Private pass link copied.");
    } catch {
      setPassNotice("Couldn’t copy the link. Download the PDF to keep a copy.");
    }
  }

  function storeCodes(codes: string[]) {
    if (codes.length) localStorage.setItem(SAVED_BOOKINGS_KEY, JSON.stringify(codes));
    else localStorage.removeItem(SAVED_BOOKINGS_KEY);
    localStorage.removeItem(LEGACY_BOOKING_KEY);
    setSavedCodes(codes);
  }

  function saveOnDevice(code: string) {
    try {
      storeCodes([...new Set([...readSavedCodes(), code])]);
      setPassNotice("Booking saved on this device.");
    } catch {
      setPassNotice("This browser couldn’t save your pass. Download the PDF to keep a copy.");
    }
  }

  function closePasses() {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    setSelected(0);
    setPassNotice("");
    setResult({ passes: [] });
    setAttempt({ credentials: null });
  }

  function forgetDevice(code: string) {
    try {
      storeCodes(readSavedCodes().filter((saved) => saved !== code));
      if (linkToken === code) closePasses();
      setPassNotice("Saved booking removed from this device.");
    } catch {
      setPassNotice("This browser could not remove the saved booking.");
    }
  }

  return <div className="success-view">
    <div className="success-heading">
      {confirmation && pass && <span className="success-symbol" aria-hidden="true">✓</span>}
      <h1 className="serif">{confirmation && pass ? "Registration confirmed" : "Find my passes"}</h1>
      {confirmation && pass && <p>{passes.length > 1 ? "Choose each person to view or download their own QR pass." : "Show this QR pass at the entrance or download a copy to bring with you."}</p>}
    </div>
    {!result && <p className="passes-loading" role="status"><LoaderCircle size={20} className="spin" /> Loading passes…</p>}
    {!pass && passNotice && <p className="field-hint" role="status">{passNotice}</p>}
    {result?.error && <div className="form-alert" role="alert">{result.error}</div>}
    {result?.retry && <button type="button" className="btn btn-outline" onClick={() => {
      setResult(null);
      setAttempt({ credentials: attempt ? attempt.credentials : initialCredentials(confirmation) });
    }}>Try again</button>}
    {pass && <>
      {passes.length > 1 && <div className="pass-picker">
        <label className="field-label" htmlFor="pass-attendee">Choose an attendee ({passes.length} passes)</label>
        <select className="field" id="pass-attendee" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
          {passes.map(({ registration }, index) => <option key={registration.registration_number} value={index}>{registration.full_name} · {registration.registration_number}</option>)}
        </select>
      </div>}
      <TicketPass key={pass.token} data={pass}>
        {linkToken && <div className="pass-actions">
          {savedCodes.includes(linkToken)
            ? <button type="button" className="text-link" onClick={() => forgetDevice(linkToken)}>Remove saved booking</button>
            : <button type="button" className="text-link" onClick={() => saveOnDevice(linkToken)}>Save on this device</button>}
          <button type="button" className="text-link" onClick={() => void copyLink(linkToken)}>Copy private link</button>
          <button type="button" className="text-link" onClick={closePasses}>Close passes</button>
          <p role="status">{passNotice || "Only save passes on a personal device."}</p>
        </div>}
      </TicketPass>
    </>}
    {result && !pass && savedCodes.map((code, index) => (
      <section className="pass-recovery card" key={code} aria-label={`Saved booking ${index + 1}`}>
        <p>{savedCodes.length === 1 ? "A booking is saved on this device." : `Saved booking ${index + 1} of ${savedCodes.length}`}</p>
        <button type="button" className="btn btn-outline" onClick={() => openBooking(code)}>Open saved booking</button>
        <button type="button" className="btn btn-outline" onClick={() => forgetDevice(code)}>Remove saved booking</button>
      </section>
    ))}
    {result && !pass && !result.retry && <section className="pass-recovery card">
      <h2>{savedCodes.length ? "Looking for another pass?" : "How to find your pass"}</h2>
      <p>If you entered an email address, open the link or PDF in your confirmation email. Check your spam folder if you can’t find it.</p>
      <p>You can also check your downloads for the PDF or open a private link you saved. If you still need help, contact the parish office.</p>
    </section>}
    {confirmation && pass && <p className="success-recovery"><Link href="/register">Register another person</Link></p>}
    {confirmation && pass && <p className="success-recovery"><Link href="/ticket">Find my passes</Link></p>}
  </div>;
}
