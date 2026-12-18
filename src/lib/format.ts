export function formatEventDates(startDate?: string | null, endDate?: string | null): string {
  if (!startDate || !endDate) return "Dates to be announced";
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" };
  const start = new Intl.DateTimeFormat("en-IN", options).format(new Date(`${startDate}T12:00:00Z`));
  const end = new Intl.DateTimeFormat("en-IN", options).format(new Date(`${endDate}T12:00:00Z`));
  return startDate === endDate ? start : `${start} – ${end}`;
}

export function eventEndDate(start: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || start.startsWith("0000")) return "";
  const date = new Date(`${start}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== start) return "";
  date.setUTCDate(date.getUTCDate() + 2);
  return date.getUTCFullYear() <= 9999 ? date.toISOString().slice(0, 10) : "";
}
