const fridayAndSaturdayTime = "5:00–10:00 pm";
const sundayTime = "4:00–10:00 pm";

export const conventionTimes: Readonly<Partial<Record<string, string>>> = {
  "2027-01-22": fridayAndSaturdayTime,
  "2027-01-23": fridayAndSaturdayTime,
  "2027-01-24": sundayTime,
};

// The event page can render before Supabase is configured. Once connected,
// always use the published version, including later changes by parish staff.
export const defaultConventionGuidelines = [
  "Entry opens at 2:30 pm. The prayer service begins at 4:00 pm.",
  "Present a valid QR pass at the entrance. Your pass guarantees entry only before 4:00 pm on the days you registered for.",
  "Seating is first come, first served. There are no advance reservations. Please follow the volunteers’ instructions.",
  "Your QR pass allows one entry per registered day. Re-entry is subject to the official policy.",
  "Bring your own water, snacks, medicines, wheelchair (if needed) and other essentials.",
  "Check this website for guideline updates and the programme schedule.",
  "The nearest railway station is Seawoods.",
  "Paid parking is available at Nexus Seawoods Mall, subject to availability and at the vehicle owner’s risk.",
  "Use the designated drop-off point to avoid congestion. Only wheelchair users and people with mobility constraints may be dropped off at the entry gate.",
  "Please maintain discipline and follow the instructions of volunteers, security personnel and coordinators.",
];
