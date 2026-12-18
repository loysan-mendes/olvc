import { ConventionPoster } from "@/components/convention-poster";
import { readPublicEvent } from "@/lib/event";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function PosterPage() {
  const event = await readPublicEvent();
  if (event && (event.start_date !== "2027-01-22" || event.end_date !== "2027-01-24")) redirect("/");
  return <main className="full-poster"><ConventionPoster /></main>;
}
