import { createClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list, POST as manage } from "../src/app/api/admin/registrations/route";
import { GET as exportRegistrations } from "../src/app/api/admin/registrations/export/route";
import { GET as exportAttendance } from "../src/app/api/admin/attendance/export/route";
import { OTHER_PARISH_ID } from "../src/lib/parish";

vi.mock("@/lib/auth", () => ({ requireApiRole: async () => ({ profile: { id: "test-admin" } }) }));
vi.mock("@/lib/env", () => ({ hasServiceConfig: () => true, hasPassEmailConfig: () => false }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServiceClient: () => db }));

const requests: URL[] = [];
let checkins: number | undefined;
const db = createClient("https://database.example.org", "test-key", {
  auth: { persistSession: false, autoRefreshToken: false },
  global: { fetch: async (url) => {
    const request = new URL(String(url));
    requests.push(request);
    if (request.pathname.endsWith("/registrations") && request.searchParams.has("id")) {
      return Response.json([{ registration_number: "OLVC-2027-000002", status: "confirmed" }]);
    }
    if (request.pathname.endsWith("/rpc/cancel_registration")) {
      return Response.json({ status: "checkins_require_confirmation", checkins });
    }
    return Response.json([], { headers: { "content-range": "*/0" } });
  } },
});

describe("admin reports and cancellation", () => {
  beforeEach(() => { requests.length = 0; });

  it("exports all matching registrations with the same filters as the list", async () => {
    const url = `https://example.org/api/admin/registrations?q=Ann+Marie&status=confirmed&parish_id=${OTHER_PARISH_ID}&assistance_only=1&page=3`;
    for (const route of [list, exportRegistrations]) {
      expect((await route(new NextRequest(url))).status).toBe(200);
    }
    expect(requests).toHaveLength(2);
    for (const { searchParams } of requests) {
      expect(searchParams.get("or")).toContain("full_name.ilike.%Ann Marie%");
      expect(searchParams.get("status")).toBe("eq.confirmed");
      expect(searchParams.get("parish_id")).toBe("eq." + OTHER_PARISH_ID);
      expect(searchParams.get("assistance_required")).toBe("not.is.null");
    }
    expect(requests[0].searchParams.get("offset")).toBe("300");
    expect(requests[1].searchParams.get("offset")).toBe("0");
  });

  it("limits attendance exports to the chosen day and matching attendee", async () => {
    const response = await exportAttendance(new NextRequest("https://example.org/api/admin/attendance/export?date=2027-01-23&q=Ann"));
    expect(response.status).toBe(200);
    const params = requests[0].searchParams;
    expect(params.get("event_date")).toBe("eq.2027-01-23");
    expect(params.get("select")).toContain("registration:registrations!inner");
    expect(params.get("registration.or")).toContain("full_name.ilike.%Ann%");
  });

  it.each([1, 2, undefined])("reports check-ins without inventing zero when the count is %s", async count => {
    checkins = count;
    const response = await manage(new NextRequest("https://example.org/api/admin/registrations", {
      method: "POST", headers: { origin: "https://example.org", host: "example.org" },
      body: JSON.stringify({ action: "cancel", id: "00000000-0000-4000-8000-000000000002", reason: "Test cancellation" }),
    }));
    const body = await response.json();
    expect(response.status).toBe(409);
    expect(body.confirmation_required).toBe(true);
    expect(body.error).toContain(count ? `${count} recorded check-in` : "has recorded check-ins");
    expect(body.error).not.toContain("0 recorded");
  });
});
