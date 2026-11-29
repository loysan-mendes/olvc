import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { POST } from "../src/app/api/ticket/route";

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: () => ({ from, rpc }) }));
vi.mock("@/lib/env", () => ({ hasServiceConfig: () => true }));

function ticketRequest() {
  return new NextRequest("https://example.org/api/ticket", {
    method: "POST",
    headers: { origin: "https://example.org", host: "example.org" },
    body: JSON.stringify({ token: "a".repeat(43) }),
  });
}

function registrationLookup(data: unknown, error: unknown) {
  from.mockReturnValueOnce({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data, error }) }) }) });
}

describe("ticket retrieval", () => {
  it("lets a guest retry a failed registration lookup", async () => {
    registrationLookup(null, { message: "Database unavailable" });
    expect((await POST(ticketRequest())).status).toBe(503);
  });

  it("returns 404 after a successful lookup finds no valid ticket", async () => {
    registrationLookup(null, null);
    expect((await POST(ticketRequest())).status).toBe(404);
  });

  it("lets a guest retry when selected event days could not be loaded", async () => {
    registrationLookup({ id: "registration", status: "confirmed" }, null);
    rpc.mockReturnValueOnce({ maybeSingle: async () => ({ data: { id: "event" }, error: null }) });
    from.mockReturnValueOnce({ select: () => ({ eq: () => ({ order: async () => ({ data: null, error: { message: "Unavailable" } }) }) }) });
    expect((await POST(ticketRequest())).status).toBe(503);
  });
});
