"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { LEGACY_BOOKING_KEY, RECOVERY_CODE_PATTERN, SAVED_BOOKINGS_KEY } from "@/lib/booking";
import { TicketPass, type TicketData } from "@/components/ticket-pass";

type Credentials = { recovery_code: string } | { token: string };
type PassResult = { passes: TicketData[]; code?: string; error?: string; retry?: boolean };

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
    return { passes: [], error: "Enter the recovery code from your confirmation page." };
  }
  try {
    const response = await fetch("/api/ticket", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(credentials), signal,
    });
    const data = await response.json();
    if (!response.ok) return { passes: [], error: data.error || "Could not load your passes.", retry: response.status >= 429 };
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
  const [copyStatus, setCopyStatus] = useState("");
  const [savedCodes, setSavedCodes] = useState<string[]>([]);
  const [deviceStatus, setDeviceStatus] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const credentials = attempt ? attempt.credentials : initialCredentials(confirmation);
    void fetchPasses(credentials, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setSavedCodes(readSavedCodes());
      setResult(next);
    });
    return () => controller.abort();
  }, [attempt, confirmation]);

  function openBooking(code: string) {
    setSelected(0);
    setCopyStatus("");
    setDeviceStatus("");
    setResult(null);
    setAttempt({ credentials: { recovery_code: code } });
  }

  function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    openBooking(String(new FormData(event.currentTarget).get("recovery-code") ?? "").trim());
  }

  const passes = result?.passes ?? [];
  const pass = passes[selected];
  const recoveryCode = result?.code;
  const recoveryLink = recoveryCode ? `${window.location.origin}/ticket#${recoveryCode}` : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(recoveryLink);
      setCopyStatus("Recovery link copied.");
    } catch {
      setCopyStatus("Select the recovery code below to copy it.");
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
      setDeviceStatus("Booking saved on this device.");
    } catch {
      setDeviceStatus("This browser could not save your booking. Copy the private recovery link instead.");
    }
  }

  function closePasses() {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
    setSelected(0);
    setCopyStatus("");
    setResult({ passes: [] });
    setAttempt({ credentials: null });
  }

  function forgetDevice(code: string) {
    try {
      storeCodes(readSavedCodes().filter((saved) => saved !== code));
      if (recoveryCode === code) closePasses();
      setDeviceStatus("Saved booking removed from this device.");
    } catch {
      setDeviceStatus("This browser could not remove the saved booking.");
    }
  }

  return <div className="success-view">
    <div className="success-heading">
      {confirmation && pass && <span className="success-symbol" aria-hidden="true">✓</span>}
      <h1 className="serif">{confirmation && pass ? "Registration confirmed" : "Find my passes"}</h1>
      {confirmation && pass && <p>{passes.length > 1 ? "Choose each person to view or download their own QR pass." : "Show this QR pass at the entrance or download a copy to bring with you."}</p>}
    </div>
    {!result && <p className="passes-loading" role="status"><LoaderCircle size={20} className="spin" /> Loading passes…</p>}
    {deviceStatus && <p className="field-hint" role="status">{deviceStatus}</p>}
    {result?.error && <div className="form-alert" role="alert">{result.error}</div>}
    {result?.retry && <button type="button" className="btn btn-outline" onClick={() => {
      setResult(null);
      setAttempt({ credentials: attempt ? attempt.credentials : initialCredentials(confirmation) });
    }}>Try again</button>}
    {pass && <>
      {recoveryCode && <section className="pass-recovery card" aria-labelledby="save-recovery-link">
        <h2 id="save-recovery-link">Save your private recovery link</h2>
        <p>Use this link or code to reopen {passes.length > 1 ? "everyone’s passes" : "your pass"} on any device.</p>
        <button type="button" className="btn btn-outline" onClick={() => void copyLink()}>Copy recovery link</button>
        <div><label className="field-label" htmlFor="saved-recovery-code">Recovery code</label><input className="field" id="saved-recovery-code" readOnly value={recoveryCode} onFocus={(event) => event.target.select()} /></div>
        <span className="field-hint" role="status">{copyStatus}</span>
        <p>On a personal device, you can save this booking to open it later from Find my passes.</p>
        {savedCodes.includes(recoveryCode)
          ? <button type="button" className="btn btn-outline" onClick={() => forgetDevice(recoveryCode)}>Remove saved booking</button>
          : <button type="button" className="btn btn-outline" onClick={() => saveOnDevice(recoveryCode)}>Save on this device</button>}
        <button type="button" className="text-link pass-close" onClick={closePasses}>Close passes</button>
      </section>}
      {passes.length > 1 && <div className="pass-picker">
        <label className="field-label" htmlFor="pass-attendee">Choose an attendee ({passes.length} passes)</label>
        <select className="field" id="pass-attendee" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
          {passes.map(({ registration }, index) => <option key={registration.registration_number} value={index}>{registration.full_name} · {registration.registration_number}</option>)}
        </select>
      </div>}
      <TicketPass key={pass.token} data={pass} />
    </>}
    {result && !pass && savedCodes.map((code, index) => (
      <section className="pass-recovery card" key={code} aria-label={`Saved booking ${index + 1}`}>
        <p>{savedCodes.length === 1 ? "A booking is saved on this device." : `Saved booking ${index + 1} of ${savedCodes.length}`}</p>
        <button type="button" className="btn btn-outline" onClick={() => openBooking(code)}>Open saved booking</button>
        <button type="button" className="btn btn-outline" onClick={() => forgetDevice(code)}>Remove saved booking</button>
      </section>
    ))}
    {result && (!confirmation || !pass) && <form className="pass-recovery card" onSubmit={submitRecovery}>
      <div><label className="field-label" htmlFor="recovery-code">{pass ? "Open another booking with a recovery code" : "Enter your recovery code"}</label><input className="field" id="recovery-code" name="recovery-code" autoComplete="off" autoCapitalize="off" spellCheck={false} required /></div>
      <button type="submit" className="btn btn-primary">Find passes</button>
      <p>Lost the link or never received a code? Contact the parish office for help.</p>
    </form>}
    {confirmation && pass && <p className="success-recovery"><Link href="/register">Register another person</Link></p>}
    {confirmation && result && <p className="success-recovery"><Link href="/ticket">Find my passes</Link></p>}
  </div>;
}
