import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recoverRegistration } from "../src/lib/registration-recovery";

describe("automatic pass lookup after an uncertain registration", () => {
  const code = "ab".repeat(32);
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("waits for the original commit without posting the registration again", async () => {
    vi.mocked(fetch)
      .mockResolvedValueOnce(Response.json({}, { status: 404 }))
      .mockRejectedValueOnce(new Error("connection dropped"))
      .mockResolvedValueOnce(Response.json({ passes: [{ registration: { registration_number: "test" } }] }));
    const result = recoverRegistration(code, new AbortController().signal);
    await vi.runAllTimersAsync();
    expect(await result).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(3);
    for (const [url, init] of vi.mocked(fetch).mock.calls) {
      expect(url).toBe("/api/ticket");
      expect(JSON.parse(String(init?.body))).toEqual({ recovery_code: code });
    }
  });

  it.each([[503, 3], [404, 3], [429, 1], [403, 1]])("bounds retries for status %s", async (status, checks) => {
    vi.mocked(fetch).mockImplementation(async () => Response.json({}, { status }));
    const result = recoverRegistration(code, new AbortController().signal);
    await vi.runAllTimersAsync();
    expect(await result).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(checks);
  });

  it("stops checking when the form is closed", async () => {
    const controller = new AbortController();
    const result = recoverRegistration(code, controller.signal);
    controller.abort();
    await vi.runAllTimersAsync();
    expect(await result).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
