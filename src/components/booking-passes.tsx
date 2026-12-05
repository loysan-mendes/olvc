"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { LoaderCircle } from "lucide-react";
import { RECOVERY_CODE_PATTERN, SAVED_BOOKING_KEY } from "@/lib/booking";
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
    const code = localStorage.getItem(SAVED_BOOKING_KEY);
    if (code && RECOVERY_CODE_PATTERN.test(code)) return { recovery_code: code };
  } catch { /* Recovery links also work without browser storage. */ }
  return null;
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

  useEffect(() => {
    const controller = new AbortController();
    const credentials = attempt ? attempt.credentials : initialCredentials(confirmation);
    void fetchPasses(credentials, controller.signal).then((next) => {
      if (!controller.signal.aborted) setResult(next);
    });
    return () => controller.abort();
  }, [attempt, confirmation]);

  function submitRecovery(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const code = String(new FormData(event.currentTarget).get("recovery-code") ?? "").trim();
    setSelected(0);
    setCopyStatus("");
    setResult(null);
    setAttempt({ credentials: { recovery_code: code } });
  }

  const passes = result?.passes ?? [];
  const pass = passes[selected];
  const recoveryLink = result?.code ? `${window.location.origin}/ticket#${result.code}` : "";

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(recoveryLink);
      setCopyStatus("Recovery link copied.");
    } catch {
      setCopyStatus("Select the recovery code below to copy it.");
    }
  }

  return <div className="success-view">
    <div className="success-heading">
      {confirmation && pass && <span className="success-symbol" aria-hidden="true">✓</span>}
      <h1 className="serif">{confirmation && pass ? "Registration confirmed" : "Find my passes"}</h1>
      {confirmation && pass && <p>{passes.length > 1 ? "Choose each person to view or download their own QR pass." : "Show this QR pass at the entrance or download a copy to bring with you."}</p>}
    </div>
    {!result && <p className="passes-loading" role="status"><LoaderCircle size={20} className="spin" /> Loading passes…</p>}
    {result?.error && <div className="form-alert" role="alert">{result.error}</div>}
    {result?.retry && <button type="button" className="btn btn-outline" onClick={() => {
      setResult(null);
      setAttempt({ credentials: attempt ? attempt.credentials : initialCredentials(confirmation) });
    }}>Try again</button>}
    {pass && <>
      {recoveryLink && <section className="pass-recovery card" aria-labelledby="save-recovery-link">
        <h2 id="save-recovery-link">Save your private recovery link</h2>
        <p>Use this link or code to reopen {passes.length > 1 ? "everyone’s passes" : "your pass"} on any device.</p>
        <button type="button" className="btn btn-outline" onClick={() => void copyLink()}>Copy recovery link</button>
        <div><label className="field-label" htmlFor="saved-recovery-code">Recovery code</label><input className="field" id="saved-recovery-code" readOnly value={result?.code} onFocus={(event) => event.target.select()} /></div>
        <span className="field-hint" role="status">{copyStatus}</span>
      </section>}
      {passes.length > 1 && <div className="pass-picker">
        <label className="field-label" htmlFor="pass-attendee">Choose an attendee ({passes.length} passes)</label>
        <select className="field" id="pass-attendee" value={selected} onChange={(event) => setSelected(Number(event.target.value))}>
          {passes.map(({ registration }, index) => <option key={registration.registration_number} value={index}>{registration.full_name} · {registration.registration_number}</option>)}
        </select>
      </div>}
      <TicketPass key={pass.token} data={pass} />
    </>}
    {result && (!confirmation || !pass) && <form className="pass-recovery card" onSubmit={submitRecovery}>
      <div><label className="field-label" htmlFor="recovery-code">{pass ? "Open another booking with a recovery code" : "Enter your recovery code"}</label><input className="field" id="recovery-code" name="recovery-code" autoComplete="off" autoCapitalize="off" spellCheck={false} required /></div>
      <button type="submit" className="btn btn-primary">Find passes</button>
      <p>Lost the link or never received a code? Contact the parish office for help.</p>
    </form>}
    {confirmation && result && <p className="success-recovery"><Link href="/ticket">Find my passes</Link></p>}
  </div>;
}
