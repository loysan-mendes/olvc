import { createClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { deliverPassEmail } from "../src/lib/pass-email";
import { bookingQrToken, hashQrToken } from "../src/lib/security/qr";
import { defaultConventionGuidelines } from "../src/lib/convention";
import { registrationSchema } from "../src/lib/validation/registration";

const id = "00000000-0000-4000-8000-000000000002";
const recipient = { email: "guest@example.org", code: "ae".repeat(32) };
const hash = hashQrToken(bookingQrToken(recipient.code, 0));

function setup() {
  const state = { sealed: "", status: "", active: true, allowed: true };
  const transport = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    switch (url.pathname) {
      case "/rest/v1/pass_emails":
        if (init?.method === "PATCH") {
          state.status = body.status;
          return new Response(null, { status: 204 });
        }
        if (init?.method === "POST") {
          if (state.sealed) return Response.json({ code: "23505" }, { status: 409 });
          state.sealed = body.sealed_recipient;
        }
        return Response.json([{ sealed_recipient: state.sealed }]);
      case "/rest/v1/registrations":
        if (!state.active || url.searchParams.get("status") !== "eq.confirmed" ||
          url.searchParams.get("qr_revoked_at") !== "is.null" || url.searchParams.get("qr_token_hash") !== "eq." + hash)
          return Response.json([]);
        return Response.json([{
          full_name: "Test Guest", registration_number: "OLVC-2027-000042", status: "confirmed",
          parish_name: "Test Parish", accepted_rules_version: 2, registration_days: [{ event_date: "2027-02-28" }],
        }]);
      case "/rest/v1/rpc/get_public_event_summary":
        return Response.json({ event_name: "Test Convention", venue: "Test Hall", start_date: "2027-02-28", end_date: "2027-03-02" });
      case "/rest/v1/event_rule_versions":
        return Response.json({ rules: defaultConventionGuidelines.map(text => ({ text })) });
      case "/rest/v1/rpc/consume_rate_limit": return Response.json(state.allowed);
      default: throw new Error("Unexpected database call");
    }
  });
  const db = createClient("https://database.example.org", "fake-key", {
    global: { fetch: transport }, auth: { persistSession: false, autoRefreshToken: false },
  });
  return { db, state };
}

describe("optional Brevo pass delivery", () => {
  beforeEach(() => {
    vi.stubEnv("BREVO_API_KEY", "test-only");
    vi.stubEnv("BREVO_SENDER_EMAIL", "organizer@example.org");
    vi.stubEnv("BREVO_SENDER_NAME", "Convention team");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "local-credential");
    vi.stubEnv("PASS_SITE_ORIGIN", "https://event.example.org");
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ messageId: "test-id" }, { status: 201 })));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("accepts omitted or blank email and validates opt-in addresses", () => {
    const field = registrationSchema.shape.email;
    expect(field.parse(undefined)).toBeUndefined();
    expect(field.parse("  ")).toBe("");
    expect(field.parse("  guest@example.org ")).toBe(recipient.email);
    expect(field.safeParse("mistyped@").success).toBe(false);
  });

  it("attaches a two-page PDF and keeps the original recipient and pass on resend", async () => {
    const { db, state } = setup();
    expect(await deliverPassEmail(db, id, recipient)).toBe(true);
    expect(state.status).toBe("accepted");
    expect(state.sealed).not.toContain(recipient.code);
    expect(state.sealed).not.toContain(recipient.email);
    expect(await deliverPassEmail(db, id, { ...recipient, email: "other@example.org" })).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(await deliverPassEmail(db, id)).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    for (const [url, request] of vi.mocked(fetch).mock.calls) {
      expect(url).toBe("https://api.brevo.com/v3/smtp/email");
      const payload = JSON.parse(String(request?.body));
      expect(payload.to).toEqual([{ email: recipient.email }]);
      expect(payload.replyTo.email).toBe("organizer@example.org");
      expect(payload.textContent).toContain("https://event.example.org/ticket#" + recipient.code);
      expect(payload.textContent).toContain("28 February 2027");
      expect(payload.textContent).toContain("4:00–10:00 pm");
      expect(payload.textContent).toContain("Test Hall");
      const pdf = Buffer.from(payload.attachment[0].content, "base64").toString("latin1");
      expect(pdf.startsWith("%PDF-")).toBe(true);
      expect(pdf.match(/\/Type \/Page\b/g)).toHaveLength(2);
      expect(pdf).toContain("OLVC-2027-000042");
      expect(pdf).toContain("Seawoods");
    }
  });

  it("keeps a failed delivery available for staff retry", async () => {
    const { db, state } = setup();
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 429 }));
    expect(await deliverPassEmail(db, id, recipient)).toBe(false);
    expect(state.status).toBe("failed");
    expect(await deliverPassEmail(db, id)).toBe(true);
    expect(state.status).toBe("accepted");
  });

  it("skips inactive passes, exhausted limits and unconfigured providers", async () => {
    const { db, state } = setup();
    state.active = false;
    expect(await deliverPassEmail(db, id, recipient)).toBe(false);
    state.active = true;
    state.allowed = false;
    expect(await deliverPassEmail(db, id)).toBe(false);
    state.allowed = true;
    vi.stubEnv("BREVO_API_KEY", "");
    expect(await deliverPassEmail(db, id)).toBe(false);
    expect(fetch).not.toHaveBeenCalled();
  });
});
