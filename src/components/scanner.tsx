"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Html5Qrcode } from "html5-qrcode";
import { Camera, CameraOff, Flashlight, RefreshCw, Wifi, WifiOff } from "lucide-react";

type ScanOutcome = {
  status: "approved" | "duplicate" | "invalid" | "cancelled" | "revoked" | "outside_event" | "unauthorized" | "not_selected" | "offline";
  full_name?: string;
  registration_number?: string;
  event_day?: number;
  event_date?: string;
  checked_in_at?: string;
};

type ScanRequest = { qr: string; station: string; scan_request_id: string };
const CHECK_IN_TIMEOUT_MS = 8000;

function displayTime(value?: string) {
  if (!value) return "";
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(value));
}

function signal(status: string) {
  if (status === "approved") { navigator.vibrate?.(80); return; }
  if (status === "duplicate" || status === "invalid" || status === "cancelled" || status === "revoked") navigator.vibrate?.([80, 40, 80]);
}

export function VolunteerScanner({ name }: { name: string }) {
  const [cameras, setCameras] = useState<Array<{ id: string; label: string }>>([]);
  const [cameraId, setCameraId] = useState("");
  const [running, setRunning] = useState(false);
  const [cameraSupported, setCameraSupported] = useState(true);
  const [online, setOnline] = useState(true);
  const [torch, setTorch] = useState(false);
  const [station, setStation] = useState("");
  const [outcome, setOutcome] = useState<ScanOutcome | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [recent, setRecent] = useState<ScanOutcome[]>([]);
  const [message, setMessage] = useState("");
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const startingRef = useRef(false);
  const stationRef = useRef(station);
  const pendingScanRef = useRef<ScanRequest | null>(null);
  const verificationRef = useRef<AbortController | null>(null);

  const refreshCameraList = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const videoInputs = devices
        .filter((device) => device.kind === "videoinput" && device.deviceId)
        .map((device, index) => ({ id: device.deviceId, label: device.label || `Camera ${index + 1}` }));
      setCameras(videoInputs);
      if (videoInputs.length > 0) {
        setCameraId((current) => (current && videoInputs.some((cam) => cam.id === current) ? current : ""));
      }
    } catch { /* Device labels remain unavailable until permission is granted. */ }
  }, []);

  const stopScanner = useCallback(async () => {
    const scanner = scannerRef.current;
    scannerRef.current = null;
    if (scanner) {
      try {
        const state = scanner.getState();
        if (scanner.isScanning || state === 2 || state === 3) await scanner.stop();
      } catch { /* Camera may already have stopped. */ }
      try {
        scanner.clear();
      } catch { /* Container may already be cleared. */ }
    }
    setRunning(false);
    setTorch(false);
  }, []);

  useEffect(() => {
    const onlineEvent = () => setOnline(true);
    const offlineEvent = () => setOnline(false);
    const setup = window.setTimeout(() => {
      setOnline(navigator.onLine);
      if (!navigator.mediaDevices?.getUserMedia) {
        setCameraSupported(false);
        setMessage("Camera access requires HTTPS. Open this page over HTTPS.");
      } else {
        void refreshCameraList();
      }
    }, 0);
    window.addEventListener("online", onlineEvent);
    window.addEventListener("offline", offlineEvent);
    return () => {
      window.clearTimeout(setup);
      window.removeEventListener("online", onlineEvent);
      window.removeEventListener("offline", offlineEvent);
      verificationRef.current?.abort();
      verificationRef.current = null;
      void stopScanner();
    };
  }, [refreshCameraList, stopScanner]);

  const verify = useCallback(async (scan: ScanRequest) => {
    if (verificationRef.current) return;
    const controller = new AbortController();
    verificationRef.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), CHECK_IN_TIMEOUT_MS);
    setVerifying(true);
    setMessage("");
    setOutcome(null);
    try {
      if (!navigator.onLine) throw new Error("Reconnect to verify this scan.");
      const response = await fetch("/api/checkin", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(scan), signal: controller.signal,
      });
      const payload = await response.json().catch(() => null) as (ScanOutcome & { error?: string }) | null;
      if (verificationRef.current !== controller) return;
      if (response.status === 401 || response.status === 403) {
        pendingScanRef.current = null;
        const denied: ScanOutcome = { status: "unauthorized" };
        setOutcome(denied); setRecent((items) => [denied, ...items].slice(0, 5));
        setMessage(payload?.error || "Your session expired or access was revoked. Please sign in again.");
        return;
      }
      if (response.status === 422) {
        pendingScanRef.current = null;
        const invalid: ScanOutcome = { status: "invalid" };
        setOutcome(invalid); setRecent((items) => [invalid, ...items].slice(0, 5));
        if (payload?.error) setMessage(payload.error);
        return;
      }
      if (!response.ok || !payload) throw new Error(payload?.error || "Entry could not be verified. Check your connection and try again.");
      pendingScanRef.current = null;
      setOutcome(payload); setRecent((items) => [payload, ...items].slice(0, 5)); signal(payload.status);
    } catch (error) {
      if (verificationRef.current !== controller) return;
      const failed: ScanOutcome = { status: "offline" }; setOutcome(failed); setRecent((items) => [failed, ...items].slice(0, 5)); setMessage(error instanceof Error ? error.message : "Entry could not be verified.");
      if (controller.signal.aborted) setMessage("Verification timed out. Retry this scan to check the original result.");
    } finally {
      window.clearTimeout(timeout);
      if (verificationRef.current === controller) {
        verificationRef.current = null;
        setVerifying(false);
      }
    }
  }, []);

  async function startScanner(): Promise<boolean> {
    if (!online || !cameraSupported || startingRef.current || verificationRef.current) return false;
    startingRef.current = true;
    pendingScanRef.current = null;
    setMessage(""); setOutcome(null); handledRef.current = false;
    try {
      await stopScanner();
      const { Html5Qrcode } = await import("html5-qrcode");
      const scanner = new Html5Qrcode("volunteer-reader", { verbose: false });
      scannerRef.current = scanner;
      const cameraConstraint = cameraId ? { deviceId: cameraId } : { facingMode: "environment" };
      await scanner.start(
        cameraConstraint,
        {
          fps: 10,
          qrbox: (viewfinderWidth, viewfinderHeight) => {
            const minEdge = Math.min(viewfinderWidth, viewfinderHeight);
            const edge = Math.max(50, Math.min(minEdge, Math.min(250, Math.floor(minEdge * 0.72))));
            return { width: edge, height: edge };
          },
        },
        async (decoded) => {
          if (handledRef.current || scannerRef.current !== scanner) return;
          handledRef.current = true;
          const scan = { qr: decoded, station: stationRef.current, scan_request_id: crypto.randomUUID() };
          pendingScanRef.current = scan;
          try { await scanner.pause(true); } catch { /* Continue with verification if pause is unsupported. */ }
          if (scannerRef.current === scanner) await verify(scan);
        },
        () => undefined,
      );
      setRunning(true);
      void refreshCameraList();
      return true;
    } catch (error) {
      const raw = typeof error === "string" ? error : error instanceof Error ? error.message : "";
      const denied = /NotAllowedError|Permission|denied/i.test(raw);
      setMessage(denied
        ? "Camera permission was denied. Allow camera access in your browser settings and tap Start scanning again."
        : raw || "Could not start the camera. Check browser camera permissions and try again.");
      await stopScanner();
      return false;
    } finally {
      startingRef.current = false;
    }
  }

  async function scanNext() {
    if (verificationRef.current) return;
    pendingScanRef.current = null;
    setOutcome(null); handledRef.current = false;
    try {
      const state = scannerRef.current?.getState();
      if (state === 3) {
        await scannerRef.current!.resume();
        setRunning(true);
      } else if (state === 2 || scannerRef.current?.isScanning) {
        setRunning(true);
      } else {
        await startScanner();
      }
    } catch {
      setMessage("Could not restart the camera. Please stop and start scanning again.");
      setRunning(false);
    }
  }

  function retryScan() {
    if (pendingScanRef.current) void verify(pendingScanRef.current);
  }

  async function toggleTorch() {
    if (!scannerRef.current) return;
    try { const next = !torch; await scannerRef.current.applyVideoConstraints({ advanced: [{ torch: next }] } as unknown as MediaTrackConstraints); setTorch(next); }
    catch { setMessage("Torch control is not available on this camera."); }
  }

  const statusLabel = outcome?.status === "approved" ? "ENTRY APPROVED" : outcome?.status === "duplicate" ? "ALREADY CHECKED IN" : outcome?.status === "cancelled" ? "REGISTRATION CANCELLED" : outcome?.status === "revoked" ? "QR PASS REVOKED" : outcome?.status === "outside_event" ? "OUTSIDE EVENT DATES" : outcome?.status === "not_selected" ? "DAY NOT SELECTED" : outcome?.status === "unauthorized" ? "ACCESS DENIED" : outcome?.status === "offline" ? "CONNECTION ERROR" : outcome ? "INVALID QR CODE" : verifying ? "Verifying pass…" : "Ready to scan";
  const outcomeTone = outcome?.status === "approved" ? "scan-success" : outcome?.status === "offline" ? "scan-offline" : outcome ? "scan-denied" : "scan-idle";

  return <div className="scanner-layout"><div className="scanner-welcome"><div><span className="eyebrow">Event entry</span><h1 className="serif">Good day, {name.split(" ")[0] || "Volunteer"}.</h1><p>Scan the guest’s QR pass to verify today’s entry.</p></div><div className={`connection-pill ${online ? "connected" : "disconnected"}`}>{online ? <Wifi size={15} /> : <WifiOff size={15} />}{online ? "Connected" : "No internet"}</div></div>
    <div className="scanner-columns"><section className="scanner-main-card card"><div className="scanner-card-head"><div><span className="eyebrow">QR scanner</span><h2>Verify an event pass</h2></div><span className="camera-state">{running ? <><span className="live-dot" /> LIVE</> : "CAMERA OFF"}</span></div>
      <div className="reader-wrap"><div id="volunteer-reader" className="reader-surface" />{!running && <div className="camera-placeholder"><span className="camera-placeholder-icon"><Camera size={30} /></span><strong>Camera ready</strong><span>Point the camera steadily at the guest’s QR pass.</span></div>}<div className="reader-overlay" aria-hidden="true"><i /><i /><i /><i /></div></div>
      {cameras.length > 1 && <label className="camera-select-label">Camera<select className="field" value={cameraId} onChange={(e) => setCameraId(e.target.value)} disabled={running}><option value="">Back camera (automatic)</option>{cameras.map((camera, index) => <option key={camera.id} value={camera.id}>{camera.label || `Camera ${index + 1}`}</option>)}</select></label>}
      <label className="camera-select-label station-label">Scanner station <input className="field" value={station} onChange={(e) => { stationRef.current = e.target.value; setStation(e.target.value); }} maxLength={120} placeholder="Optional, e.g. Main entrance" /></label>
      <div className="scanner-actions">
        {running ? <button className="btn btn-outline" onClick={() => void stopScanner()} disabled={verifying}><CameraOff size={17} /> Stop scanning</button>
          : <button className="btn btn-primary" onClick={() => void startScanner()} disabled={!cameraSupported || !online || verifying}><Camera size={17} /> Start scanning</button>}
        {running && <button className={`btn btn-outline torch-button ${torch ? "torch-active" : ""}`} onClick={() => void toggleTorch()}><Flashlight size={17} /> Torch</button>}
        {outcome?.status === "offline" && <button className="btn btn-primary" onClick={retryScan} disabled={!online}><RefreshCw size={16} /> Retry this scan</button>}
        {outcome && running && <button className="btn btn-outline" onClick={() => void scanNext()}><RefreshCw size={16} /> Scan next</button>}
      </div>
      {message && <p className="scanner-message" role="status">{message}</p>}
      <div className="offline-note"><WifiOff size={15} /><span>Entry is never approved offline. A connection error must be resolved before a guest enters.</span></div>
    </section>
    <aside className="scanner-side"><section className={`scan-result ${outcomeTone}`} aria-live="polite"><div className="result-symbol">{outcome?.status === "approved" ? "✓" : outcome ? "!" : <Camera size={20} />}</div><span className="result-kicker">SCAN RESULT</span><h2>{statusLabel}</h2>
      {outcome?.status === "approved" && <div className="result-person"><strong>{outcome.full_name}</strong><span>{outcome.registration_number}</span><small>Day {outcome.event_day ?? "—"} · {displayTime(outcome.checked_in_at)}</small></div>}
      {outcome?.status === "duplicate" && <div className="result-person"><strong>{outcome.full_name}</strong><span>{outcome.registration_number}</span><small>Already checked in on Day {outcome.event_day ?? "—"} at {displayTime(outcome.checked_in_at)}</small></div>}
      {outcome && !["approved", "duplicate"].includes(outcome.status) && <p className="result-hint">{outcome.status === "offline" ? "The server could not verify this pass. Restore the connection and retry." : outcome.status === "cancelled" ? "This registration is cancelled. Please direct the guest to event staff." : outcome.status === "revoked" ? "This QR pass has been revoked. Please direct the guest to event staff." : outcome.status === "outside_event" ? "Check-in is only available on the configured event dates." : outcome.status === "not_selected" ? "This attendee did not select today's event date." : "This QR code could not be verified. Please try again or ask the guest to contact event staff."}</p>}
      {!outcome && <p className="result-hint">The result will appear here as soon as the server verifies a QR code.</p>}
    </section>
    <section className="recent-scans card"><div className="recent-head"><span className="eyebrow">This session</span><h3>Recent scans</h3></div>{recent.length === 0 ? <div className="recent-empty">Scans made during this shift will appear here.</div> : <ul>{recent.map((scan, i) => <li key={`${scan.status}-${scan.checked_in_at ?? i}-${i}`}><span className={`recent-dot ${scan.status === "approved" ? "approved" : "denied"}`} /><span><strong>{scan.full_name || (scan.status === "offline" ? "Could not verify" : "Unrecognized pass")}</strong><small>{scan.registration_number || statusLabelFor(scan.status)}</small></span><time>{displayTime(scan.checked_in_at) || "—"}</time></li>)}</ul>}</section></aside></div>
  </div>;
}

function statusLabelFor(status: string) {
  return status === "approved" ? "Entry approved" : status === "duplicate" ? "Already checked in" : status === "offline" ? "Connection error" : "Entry denied";
}
