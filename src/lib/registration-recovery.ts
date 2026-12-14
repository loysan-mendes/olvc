// Keep the deadline active while reading the body as well as the headers.
// Use AbortController directly for phones without AbortSignal.any.
export async function postRegistrationJson(
  path: "/api/registrations" | "/api/ticket", body: object, signal: AbortSignal, timeoutMs: number,
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal.aborted) abort();
  signal.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    const response = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal,
    });
    return { response, data: await response.json() };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", abort);
  }
}

// Only retry reads. A timed-out write may already have committed, and the
// anti-spam token is single-use. Keep the same private key for every check.
export async function recoverRegistration(code: string, signal: AbortSignal): Promise<boolean> {
  for (const delay of [750, 2000, 5000]) {
    if (signal.aborted) return false;
    await new Promise(resolve => setTimeout(resolve, delay + Math.random() * 300));
    if (signal.aborted) return false;
    try {
      const { response, data } = await postRegistrationJson("/api/ticket", { recovery_code: code }, signal, 8000);
      if (response.ok) {
        return Boolean(data.passes?.[0]?.registration?.registration_number);
      }
      // A 404 may mean the original write is still in flight.
      if (response.status !== 404 && response.status < 500) return false;
    } catch {
      if (signal.aborted) return false;
    }
  }
  return false;
}
