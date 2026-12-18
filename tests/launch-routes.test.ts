import { after, NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/registrations/route";
import { PUT } from "../src/app/api/admin/settings/route";
import { bookingQrToken, hashQrToken } from "../src/lib/security/qr";

const { rpc, save, filter, refresh, send } = vi.hoisted(() => ({
  send: vi.fn(), rpc: vi.fn(), save: vi.fn(), filter: vi.fn().mockReturnThis(), refresh: vi.fn(),
}));
vi.mock("next/server", { spy: true });
vi.mock("@/lib/pass-email", () => ({ deliverPassEmail: send }));
vi.mock("@/lib/auth", () => ({ requireApiRole: async () => ({ profile: { id: "admin" } }) }));
vi.mock("@/lib/admin", () => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/env", () => ({ hasServiceConfig: () => true, hasTurnstileConfig: () => true, hasPassEmailConfig: () => true }));
vi.mock("@/lib/event", () => ({ refreshPublicEventPages: refresh }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServiceClient: () => ({
    rpc, from: () => ({
      update: () => ({ eq: filter, select: () => ({ maybeSingle: save }) }),
    }),
  }),
}));

const guest = {
  full_name: "Test Guest", email: "guest@example.org", mobile_number: "9876543210", parish_id: "00000000-0000-4000-8000-000000000001",
  rules_version: 4, rules_accepted: true, event_start: "2027-01-22", event_days: ["2027-01-23"],
  recovery_code: "ab".repeat(32), turnstile_token: "test-only",
};
const settings = {
  church_name: "Test Church", event_name: "Convention", event_description: "", visiting_priest_name: "",
  visiting_priest_details: "", venue: "", timezone: "Asia/Kolkata", capacity: 2000, registration_open: true,
  contact_email: "", contact_phone: "", logo_url: "", optional_fields: { email: false, parish_name: false, age: false },
  start_date: "2027-12-31", end_date: "2028-01-02", updated_at: "2026-12-16T09:08:07.123456+00:00",
};
function request(body: object, method = "POST") {
  return new NextRequest("https://example.org/api/" + (method === "PUT" ? "admin/settings" : "registrations"), {
    method, headers: { origin: "https://example.org", host: "example.org" }, body: JSON.stringify(body),
  });
}

describe("registration during a schedule change", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(after).mockImplementation(task => { if (typeof task === "function") void task(); });
    vi.stubEnv("RATE_LIMIT_SECRET", "test");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "test");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "test");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({
      success: true, action: "olvc-registration", hostname: "example.org",
    })));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("reserves a place for the displayed dates and returns a recoverable pass", async () => {
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: { status: "created", id: "guest-id", registration_number: "PASS1" } });
    const response = await POST(request(guest));
    expect(response.status).toBe(201);
    expect(send).toHaveBeenCalledWith(expect.anything(), "guest-id", { email: guest.email, code: guest.recovery_code });
    const token = bookingQrToken(guest.recovery_code, 0);
    expect(await response.json()).toMatchObject({ token, recovery_code: guest.recovery_code });
    expect(rpc).toHaveBeenLastCalledWith("register_for_schedule", expect.objectContaining({
      p_start_date: guest.event_start, p_event_days: guest.event_days, p_qr_token_hash: hashQrToken(token),
    }));
  });

  it("requires an email before reserving a place", async () => {
    expect((await POST(request({ ...guest, email: undefined }))).status).toBe(422);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("asks for a refresh when the open form predates a schedule change", async () => {
    expect((await POST(request({ ...guest, event_start: undefined }))).status).toBe(409);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: true }).mockResolvedValueOnce({ data: { status: "dates_changed" } });
    const response = await POST(request(guest));
    expect(response.status).toBe(409);
    expect((await response.json()).error).toContain("dates");
  });

  it("requires the anti-spam check before reserving a place", async () => {
    rpc.mockResolvedValueOnce({ data: true });
    vi.mocked(fetch).mockResolvedValueOnce(Response.json({ success: false }));
    expect((await POST(request(guest))).status).toBe(422);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("updates the published schedule across a year boundary", async () => {
    save.mockResolvedValueOnce({ data: settings });
    expect((await PUT(request(settings, "PUT"))).status).toBe(200);
    expect(filter).toHaveBeenCalledWith("updated_at", settings.updated_at);
    expect(refresh).toHaveBeenCalledOnce();
  });

  it("rejects invalid dates, stale edits and changes after check-in", async () => {
    expect((await PUT(request({ ...settings, end_date: "2028-01-03" }, "PUT"))).status).toBe(422);
    expect(save).not.toHaveBeenCalled();
    save.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ error: { code: "OV002" } });
    expect((await PUT(request(settings, "PUT"))).status).toBe(409);
    expect((await PUT(request(settings, "PUT"))).status).toBe(409);
    expect(refresh).not.toHaveBeenCalled();
  });
});
