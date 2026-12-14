import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/ticket/route";
import { bookingQrToken, hashQrToken } from "../src/lib/security/qr";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: () => ({ from, rpc }) }));
vi.mock("@/lib/env", () => ({ hasServiceConfig: () => true }));
vi.mock("@/lib/security/request", { spy: true });
import { hashRateKey } from "../src/lib/security/request";

function ticketRequest(credentials: { token: string } | { recovery_code: string } = { token: "a".repeat(43) }) {
  return new NextRequest("https://example.org/api/ticket", {
    method: "POST",
    headers: { origin: "https://example.org", host: "example.org" },
    body: JSON.stringify(credentials),
  });
}

function registrationLookup(data: unknown, error: unknown) {
  const query = { in: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockResolvedValue({ data, error }) };
  from.mockReturnValueOnce({ select: () => query });
  return query;
}

describe("ticket retrieval", () => {
  it("lets a guest retry a failed registration lookup", async () => {
    registrationLookup(null, { message: "Database unavailable" });
    expect((await POST(ticketRequest())).status).toBe(503);
  });

  it("returns 404 after a successful lookup finds no valid ticket", async () => {
    registrationLookup(null, null);
    const response = await POST(ticketRequest());
    expect(response.status).toBe(404);
    expect((await response.json()).error).toContain("latest pass link");
  });

  it("lets a guest retry when accepted rules could not be loaded", async () => {
    registrationLookup([{ id: "registration", status: "confirmed", accepted_rules_version: 1 }], null);
    rpc.mockReturnValueOnce({ maybeSingle: async () => ({ data: { id: "event" }, error: null }) });
    from.mockReturnValueOnce({ select: () => ({ in: async () => ({ data: null, error: { message: "Unavailable" } }) }) });
    expect((await POST(ticketRequest())).status).toBe(503);
  });

  it("recovers active family passes in booking order, including passes from larger existing bookings", async () => {
    vi.mocked(hashRateKey).mockReturnValueOnce("test-rate-limit");
    const code = "a1".repeat(32);
    const tokens = [0, 1, 9].map((index) => bookingQrToken(code, index));
    const row = (index: number, name: string) => ({
      qr_token_hash: hashQrToken(tokens[index]), full_name: name, status: "confirmed",
      registration_days: [{ event_date: "2027-01-24" }, { event_date: "2027-01-22" }],
    });
    const query = registrationLookup([row(2, "Grandparent"), row(0, "Parent")], null);
    rpc.mockResolvedValueOnce({ data: true, error: null })
      .mockReturnValueOnce({ maybeSingle: async () => ({ data: { id: "event" }, error: null }) });
    const response = await POST(ticketRequest({ recovery_code: code }));
    expect(response.status).toBe(200);
    expect(query.in).toHaveBeenCalledWith("qr_token_hash", expect.arrayContaining(tokens.map(hashQrToken)));
    expect(query.eq).toHaveBeenCalledWith("status", "confirmed");
    expect(query.is).toHaveBeenCalledWith("qr_revoked_at", null);
    const { passes } = await response.json();
    expect(passes.map(({ token, registration }: { token: string; registration: { full_name: string } }) => [token, registration.full_name])).toEqual([[tokens[0], "Parent"], [tokens[2], "Grandparent"]]);
    expect(passes[0].registration.event_days).toEqual(["2027-01-22", "2027-01-24"]);
    expect(passes[0].registration).not.toHaveProperty("qr_token_hash");
  });

  it("still opens an individually issued pass by QR token", async () => {
    const token = "a".repeat(43);
    registrationLookup([{ qr_token_hash: hashQrToken(token), full_name: "Legacy Guest", status: "confirmed", registration_days: [] }], null);
    rpc.mockReturnValueOnce({ maybeSingle: async () => ({ data: { id: "event" }, error: null }) });
    const response = await POST(ticketRequest({ token }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ registration: { full_name: "Legacy Guest" } });
  });
});
