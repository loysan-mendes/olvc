import { createHash, createHmac, randomBytes } from "node:crypto";

export function createQrToken(): string {
  return randomBytes(32).toString("base64url");
}

export function createRecoveryCode(): string {
  return randomBytes(32).toString("hex");
}

export function bookingQrToken(recoveryCode: string, index: number): string {
  return createHmac("sha256", Buffer.from(recoveryCode, "hex"))
    .update(`olvc-booking-v1:${index}`)
    .digest("base64url");
}

export function hashQrToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function parseQrPayload(payload: string): string | null {
  const match = /^OLVC1\.([A-Za-z0-9_-]{43})$/.exec(payload.trim());
  return match?.[1] ?? null;
}

export function qrPayload(token: string): string {
  return `OLVC1.${token}`;
}
