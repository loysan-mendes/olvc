import { NextResponse } from "next/server";
import { defaultEvent, getPublicEvent } from "@/lib/event";

export const dynamic = "force-dynamic";

export async function GET() {
  const event = await getPublicEvent();
  return NextResponse.json({ configured: Boolean(event), event: event ?? defaultEvent }, {
    headers: { "Cache-Control": "no-store" },
  });
}
