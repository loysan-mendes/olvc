const fridayAndSaturdayTime = "5:00–10:00 pm";
const sundayTime = "4:00–10:00 pm";

export const conventionTimes: Readonly<Partial<Record<string, string>>> = {
  "2027-01-22": fridayAndSaturdayTime,
  "2027-01-23": fridayAndSaturdayTime,
  "2027-01-24": sundayTime,
};
