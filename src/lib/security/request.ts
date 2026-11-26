import { NextRequest, NextResponse } from "next/server";
import { createHash } from "node:crypto";

export function requireSameOrigin(request: NextRequest): NextResponse | null {
  const origin = request.headers.get("origin");
  if (!origin) return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  try {
    const rawHost = request.headers.get("x-forwarded-host")?.split(",")[0]?.trim() || request.headers.get("host")?.trim();
    const forwardedProtocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
    const protocol = forwardedProtocol ? `${forwardedProtocol.replace(/:$/, "").toLowerCase()}:` : request.nextUrl.protocol;
    const originUrl = new URL(origin);
    if (!rawHost || originUrl.host.toLowerCase() !== rawHost.toLowerCase() || originUrl.protocol !== protocol) {
      return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
    }
    return null;
  } catch {
    return NextResponse.json({ error: "Invalid request origin." }, { status: 403 });
  }
}

export function getClientAddress(request: NextRequest): string {
  const trustedRealIp = request.headers.get("x-real-ip")?.trim();
  const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return trustedRealIp || forwarded || "unknown";
}

export function hashRateKey(value: string): string {
  const secret = process.env.RATE_LIMIT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("Rate limiting is not configured.");
  return createHash("sha256").update(`${secret}:${value}`).digest("hex");
}

export function apiError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
