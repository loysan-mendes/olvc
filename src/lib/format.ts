export function formatEventDates(startDate?: string | null, endDate?: string | null): string {
  if (!startDate || !endDate) return "22–24 · Dates to be announced";
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
  const start = new Intl.DateTimeFormat("en-IN", options).format(new Date(`${startDate}T12:00:00Z`));
  const end = new Intl.DateTimeFormat("en-IN", options).format(new Date(`${endDate}T12:00:00Z`));
  return startDate === endDate ? start : `${start} – ${end}`;
}
