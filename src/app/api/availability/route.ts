import { NextResponse } from "next/server";
import { defaultEvent, readPublicEvent } from "@/lib/event";

export const dynamic = "force-static";
export const revalidate = 30;

export async function GET() {
  const event = await readPublicEvent();
  return NextResponse.json({ configured: Boolean(event), event: event ?? defaultEvent });
}
