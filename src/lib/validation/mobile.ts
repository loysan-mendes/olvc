import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export function normalizeMobileNumber(input: string): string | null {
  const compact = input.replace(/[().\s-]/g, "");
  const phone = parsePhoneNumberFromString(compact, compact.startsWith("+") ? undefined : "IN");
  if (!phone?.isValid()) return null;
  return phone.number;
}
