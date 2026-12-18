import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { createQrToken, hashQrToken, parseQrPayload, qrPayload } from "../src/lib/security/qr";
import { getClientAddress, requireSameOrigin } from "../src/lib/security/request";
import { normalizeMobileNumber } from "../src/lib/validation/mobile";
import { OTHER_PARISH_ID, registrationParishName } from "../src/lib/parish";
import { registrationSchema } from "../src/lib/validation/registration";
import { eventEndDate, formatEventDates } from "../src/lib/format";
import { conventionTime, defaultConventionGuidelines } from "../src/lib/convention";

describe("mobile number normalization", () => {
  it("normalizes a valid Indian mobile to E.164", () => {
    expect(normalizeMobileNumber("98765 43210")).toBe("+919876543210");
  });
  it("preserves a valid international country code", () => {
    expect(normalizeMobileNumber("+1 202 555 0123")).toBe("+12025550123");
  });
  it("rejects malformed and too-short numbers", () => {
    expect(normalizeMobileNumber("12345")).toBeNull();
    expect(normalizeMobileNumber("call me please")).toBeNull();
  });
});

describe("QR pass token", () => {
  it("creates a unique opaque token and persists only its SHA-256 digest", () => {
    const first = createQrToken(); const second = createQrToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(hashQrToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashQrToken(first)).not.toBe(first);
    expect(hashQrToken(first)).toBe(hashQrToken(first));
  });
  it("round-trips only the versioned QR payload format", () => {
    const token = createQrToken();
    expect(parseQrPayload(qrPayload(token))).toBe(token);
    expect(parseQrPayload("OLVC1.OLVC-2026-000001")).toBeNull();
    expect(parseQrPayload("other." + token)).toBeNull();
  });
});

describe("registration validation and event dates", () => {
  it("accepts a valid attendee with an email and no OTP", () => {
    const result = registrationSchema.safeParse({
      full_name: "  John D'Souza ", email: "guest@example.org", mobile_number: "+91 98765 43210", age: "", website: "",
      parish_id: "00000000-0000-4000-8000-000000000001", event_days: ["2026-11-22", "2026-11-24"],
      rules_version: 1, rules_accepted: true,
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.full_name).toBe("John D'Souza");
  });
  it("rejects short names and oversized age values", () => {
    expect(registrationSchema.safeParse({ full_name: "A", email: "guest@example.org", mobile_number: "+919876543210" }).success).toBe(false);
    expect(registrationSchema.safeParse({ full_name: "A Person", email: "guest@example.org", mobile_number: "+919876543210", age: 140 }).success).toBe(false);
  });
  it("accepts one attendee and rejects group submissions or oversized mobile input", () => {
    const booking = {
      full_name: "A Person", email: "guest@example.org", mobile_number: "9876543210", parish_id: "00000000-0000-4000-8000-000000000001",
      event_days: ["2027-01-22"], rules_version: 1, rules_accepted: true,
    };
    expect(registrationSchema.safeParse(booking).success).toBe(true);
    expect(registrationSchema.safeParse({ ...booking, mobile_number: "09876543210" }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...booking, family_members: [] }).success).toBe(true);
    expect(registrationSchema.safeParse({ ...booking, family_members: [{ full_name: "A Relative" }] }).success).toBe(false);
    expect(registrationSchema.parse({ ...booking, assistance_required: "Old form submission" })).not.toHaveProperty("assistance_required");
  });
  it("keeps the offline homepage aligned with the ten published convention guidelines", () => {
    const migration = readFileSync("supabase/migrations/20261216000001_guidelines_and_schedule.sql", "utf8");
    const guidelines = [...migration.matchAll(/^    '(.+)'[,]?\r?$/gm)].map((match) => match[1]);
    expect(guidelines).toHaveLength(10);
    const update = readFileSync("supabase/migrations/20261217121154_update_attendee_guidelines_and_schedule.sql", "utf8");
    const essentials = update.match(/v_essentials text := '(.+)';/);
    expect(essentials?.[1]).toContain("a Bible, a notebook");
    guidelines[4] = essentials![1];
    expect(defaultConventionGuidelines).toEqual(guidelines);
  });
  it("uses one schedule for all three convention days", () => {
    expect(conventionTime).toBe("4:00 pm to 9:30 pm");
  });
  it("requires a parish name for Other and keeps official names for listed parishes", () => {
    const attendee = { full_name: "A Person", email: "guest@example.org", mobile_number: "9876543210", parish_id: OTHER_PARISH_ID, event_days: ["2027-01-22"], rules_version: 2, rules_accepted: true };
    for (const parish_name of [undefined, "", "   ", " Other ", "A".repeat(121)]) {
      const result = registrationSchema.safeParse({ ...attendee, parish_name });
      expect(result.error?.flatten().fieldErrors.parish_name).toBeDefined();
    }
    const parsed = registrationSchema.parse({ ...attendee, parish_name: "  St. Anne’s, Mumbai  " });
    expect(registrationParishName({ id: parsed.parish_id, parish_name: "Other" }, parsed.parish_name)).toBe("St. Anne’s, Mumbai");
    expect(registrationParishName({ id: "00000000-0000-4000-8000-000000000001", parish_name: "Listed Parish" }, parsed.parish_name)).toBe("Listed Parish");
  });
  it("requires an active parish choice, at least one day and rules agreement", () => {
    const valid = { full_name: "A Person", email: "guest@example.org", mobile_number: "+919876543210", parish_id: "00000000-0000-4000-8000-000000000001", event_days: ["2026-11-22"], rules_version: 1, rules_accepted: true };
    expect(registrationSchema.safeParse(valid).success).toBe(true);
    expect(registrationSchema.safeParse({ ...valid, event_days: [] }).success).toBe(false);
    expect(registrationSchema.safeParse({ ...valid, rules_accepted: false }).success).toBe(false);
  });
  it("calculates the end across calendar boundaries and rejects impossible dates", () => {
    expect(eventEndDate("2027-02-28")).toBe("2027-03-02");
    expect(eventEndDate("2028-02-28")).toBe("2028-03-01");
    expect(eventEndDate("2027-12-31")).toBe("2028-01-02");
    expect(eventEndDate("2027-02-29")).toBe("");
    expect(eventEndDate("")).toBe("");
  });
  it("keeps the 22–24 event dates timezone stable", () => {
    expect(formatEventDates("2026-11-22", "2026-11-24")).toBe("22 November 2026 – 24 November 2026");
    expect(formatEventDates(null, null)).toBe("Dates to be announced");
  });
});

describe("request origin and client address helpers", () => {
  it("extracts the originating client IP from x-forwarded-for", () => {
    const req = new NextRequest("https://example.org/api/registrations", {
      headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.5" },
    });
    expect(getClientAddress(req)).toBe("203.0.113.10");
  });

  it("validates same-origin across multi-value forwarded headers", () => {
    const valid = new NextRequest("https://example.org/api/registrations", {
      headers: {
        origin: "https://example.org",
        "x-forwarded-host": "example.org, internal.proxy",
        "x-forwarded-proto": "https, http",
      },
    });
    expect(requireSameOrigin(valid)).toBeNull();

    const invalid = new NextRequest("https://example.org/api/registrations", {
      headers: {
        origin: "https://evil.example",
        "x-forwarded-host": "example.org",
        "x-forwarded-proto": "https",
      },
    });
    expect(requireSameOrigin(invalid)?.status).toBe(403);
  });
});
