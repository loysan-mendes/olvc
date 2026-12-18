import { conventionTime } from "@/lib/convention";

// The original artwork has the old hours printed below the date.
export function ConventionPoster() {
  return (
    <span className="convention-poster" role="img" aria-label={`Grace Anointing Bible Convention, 22–24 January 2027, ${conventionTime} all three days, Our Lady of the Visitation Church, Nerul.`}>
      <span>{conventionTime} · All three days</span>
    </span>
  );
}
