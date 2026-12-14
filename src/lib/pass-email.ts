import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import QRCode from "qrcode";
import { z } from "zod";
import { RECOVERY_CODE_PATTERN } from "@/lib/booking";
import { conventionTimes } from "@/lib/convention";
import { hasPassEmailConfig, requiredEnv } from "@/lib/env";
import { createPassPdf, type TicketData } from "@/lib/pass-pdf";
import { bookingQrToken, hashQrToken, qrPayload } from "@/lib/security/qr";
import { hashRateKey } from "@/lib/security/request";

const recipientSchema = z.object({ email: z.email().max(254), code: z.string().regex(RECOVERY_CODE_PATTERN) });
type Recipient = z.infer<typeof recipientSchema>;

// Bind each envelope to one registration. No raw bearer credential or email
// address is stored in the registration or exposed to staff by the list API.
function envelopeKey() {
  return createHash("sha256").update("olvc-pass-email-v1\0").update(requiredEnv("SUPABASE_SERVICE_ROLE_KEY")).digest();
}

export function sealRecipient(id: string, recipient: Recipient) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", envelopeKey(), iv);
  cipher.setAAD(Buffer.from(id));
  const body = Buffer.concat([cipher.update(JSON.stringify(recipientSchema.parse(recipient))), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url");
}

function openRecipient(id: string, sealed: string): Recipient {
  const bytes = Buffer.from(sealed, "base64url");
  const cipher = createDecipheriv("aes-256-gcm", envelopeKey(), bytes.subarray(0, 12));
  cipher.setAAD(Buffer.from(id));
  cipher.setAuthTag(bytes.subarray(12, 28));
  return recipientSchema.parse(JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString()));
}

async function sendToBrevo(ticket: TicketData, recipient: Recipient) {
  const { registration, event } = ticket;
  const qr = await QRCode.toDataURL(qrPayload(ticket.token), { width: 420, margin: 2, errorCorrectionLevel: "H" });
  const pdf = await createPassPdf(ticket, qr);
  const origin = new URL(process.env.PASS_SITE_ORIGIN || "https://olvc.vercel.app");
  if (origin.protocol !== "https:") throw new Error("Pass links require HTTPS");
  const dates = (registration.event_days ?? []).map(day => {
    const label = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "UTC" }).format(new Date(day));
    return conventionTimes[day] ? `${label} · ${conventionTimes[day]}` : label;
  });
  const sender = { email: requiredEnv("BREVO_SENDER_EMAIL"), name: requiredEnv("BREVO_SENDER_NAME") };
  const message = [
    `Dear ${registration.full_name.replace(/\s+/g, " ")},`,
    `Your registration for ${event?.event_name} is confirmed. Your QR pass and attendee guidelines are in the attached PDF.`,
    `Registration ID  ${registration.registration_number}`,
    [event?.venue || event?.church_name, ...dates].join("\n"),
    "Show your pass on your phone or bring a printed copy. Keep your QR code and recovery link private.",
    `Open your pass again\n${origin.origin}/ticket#${recipient.code}`,
    "If you did not request this pass, please delete this message.",
    sender.name,
  ].join("\n\n");
  const response = await fetch("https://api.brevo.com/v3/smtp/email", {
    method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(8000),
    headers: { "api-key": requiredEnv("BREVO_API_KEY"), "Content-Type": "application/json", accept: "application/json" },
    body: JSON.stringify({
      sender, replyTo: sender, to: [{ email: recipient.email }],
      subject: `Your QR pass for ${event?.event_name}`, textContent: message,
      attachment: [{ name: `${registration.registration_number}-pass.pdf`, content: Buffer.from(pdf.output("arraybuffer")).toString("base64") }],
    }),
  });
  return response.ok && Boolean((await response.json()).messageId);
}

async function deliver(db: SupabaseClient, id: string, recipient: Recipient) {
  const token = bookingQrToken(recipient.code, 0);
  const { data: row, error } = await db.from("registrations")
    .select("registration_number, full_name, status, parish_name, accepted_rules_version, registration_days(event_date)")
    .eq("id", id).eq("qr_token_hash", hashQrToken(token)).eq("status", "confirmed").is("qr_revoked_at", null).maybeSingle();
  if (error || !row) return false;
  const [rules, event, limit] = await Promise.all([
    db.from("event_rule_versions").select("rules").eq("version", row.accepted_rules_version).single(),
    db.rpc("get_public_event_summary").single(),
    db.rpc("consume_rate_limit", {
      p_key_hash: hashRateKey(`pass-email:${recipient.email.toLowerCase()}`), p_limit: 6, p_window_seconds: 3600,
    }),
  ]);
  if (limit.error || limit.data !== true || event.error || !event.data || rules.error || !rules.data) return false;
  return sendToBrevo({
    token, event: event.data as TicketData["event"],
    registration: {
      ...row, accepted_rules: rules.data.rules,
      event_days: row.registration_days.map(day => day.event_date).sort(),
    },
  }, recipient);
}

// A registration retry can never overwrite the original address or trigger a
// second email. Only the authenticated admin action omits the initial recipient.
export async function deliverPassEmail(db: SupabaseClient, id: string, initial?: Recipient): Promise<boolean> {
  if (!hasPassEmailConfig()) return false;
  let accepted = false;
  try {
    const table = db.from("pass_emails");
    const query = initial
      ? table.insert({ registration_id: id, sealed_recipient: sealRecipient(id, initial) }).select("sealed_recipient")
      : table.select("sealed_recipient").eq("registration_id", id);
    const { data, error } = await query.maybeSingle();
    if (initial && error?.code === "23505") return false;
    if (error || !data) {
      console.warn("Pass email record unavailable");
      return false;
    }
    try {
      accepted = await deliver(db, id, openRecipient(id, data.sealed_recipient));
    } finally {
      const { error: statusError } = await db.from("pass_emails").update({ status: accepted ? "accepted" : "failed" }).eq("registration_id", id);
      if (statusError) console.warn("Could not record pass email status");
    }
  } catch {
    // Avoid logging provider bodies, pass links or attendee details.
    console.warn("Pass email processing failed");
  }
  return accepted;
}
