"use client";

import Image from "next/image";
import { useState } from "react";

type Setup = { factorId: string; qr: string; secret: string };

export function AdminMfaForm({ enrolled }: { enrolled: boolean }) {
  const [setup, setSetup] = useState<Setup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [code, setCode] = useState("");
  const ready = enrolled || !!setup;

  async function signOut() {
    setBusy(true);
    try {
      const result = await fetch("/api/auth/logout", { method: "POST" });
      if (!result.ok) throw new Error();
      window.location.replace("/admin/login");
    } catch { setError("Sign-out failed. Please try again."); setBusy(false); }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/mfa", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(ready ? { action: "verify", code, factorId: setup?.factorId } : { action: "enroll" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Verification failed.");
      if (result.verified) {
        window.location.replace("/admin/dashboard");
        return;
      }
      setSetup(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Try again.");
    } finally {
      setCode("");
      setBusy(false);
    }
  }

  return <>
    {!enrolled && <p className="login-description">Use an authenticator app on your phone to scan the setup QR code. Keep this code private.</p>}
    {setup && <>
      <Image src={setup.qr} alt="Private authenticator setup QR code" width={260} height={260} unoptimized style={{ width: "100%", maxWidth: 260, height: "auto", margin: "0 auto" }} />
      <details className="login-description"><summary>Enter a setup key instead</summary><code style={{ overflowWrap: "anywhere" }}>{setup.secret}</code></details>
    </>}
    <form className="login-form" onSubmit={submit}>
      {ready && <>
        <label className="field-label" htmlFor="mfa-code">Six-digit code from your authenticator</label>
        <input className="field" id="mfa-code" inputMode="numeric" autoComplete="one-time-code"
          value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          pattern="[0-9]{6}" required />
      </>}
      {error && <div className="form-alert" role="alert">{error}</div>}
      <button className="btn btn-primary submit-button" disabled={busy}>{busy ? "Please wait…" : ready ? "Verify and sign in" : "Show setup QR code"}</button>
    </form>
    <p className="login-help"><button className="text-link" type="button" disabled={busy} onClick={signOut}>Sign out</button></p>
  </>;
}
