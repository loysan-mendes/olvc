import { z } from "zod";
import { RECOVERY_CODE_PATTERN } from "@/lib/booking";
import { registrationMobileDigits } from "./mobile";
import { OTHER_PARISH_ID, PARISH_NAME_LIMIT } from "@/lib/parish";

export const parishSelectionSchema = z.object({
  parish_id: z.string().uuid("Choose your parish.").toLowerCase(),
  parish_name: z.string().trim().max(PARISH_NAME_LIMIT, "Parish name is too long.").optional(),
}).refine(({ parish_id, parish_name }) => {
  if (parish_id !== OTHER_PARISH_ID) return true;
  return !!parish_name && parish_name.length >= 2 && parish_name.toLowerCase() !== "other";
}, { path: ["parish_name"], message: "Enter your parish name." });

export const attendeeEmail = z.string({ error: "Enter your email address." }).trim().max(254).pipe(z.email("Enter a valid email address."));

export const registrationSchema = parishSelectionSchema.safeExtend({
  full_name: z.string().trim().min(2, "Enter your full name.").max(120, "Name is too long."),
  age: z.union([z.coerce.number().int().min(1).max(120), z.literal(""), z.undefined()]).optional(),
  email: attendeeEmail,
  mobile_number: z.string().max(30).refine((value) => /^\d{10}$/.test(registrationMobileDigits(value)), "Enter a 10-digit Indian mobile number."),
  event_start: z.iso.date().optional(),
  event_days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1, "Choose at least one event day.").max(3),
  // Reject stale group submissions instead of silently dropping other attendees.
  family_members: z.array(z.never()).max(0).optional(),
  recovery_code: z.string().regex(RECOVERY_CODE_PATTERN).optional(),
  rules_version: z.coerce.number().int().positive(),
  rules_accepted: z.boolean().refine((accepted) => accepted, "Please accept the attendee guidelines."),
  website: z.string().max(200).optional(),
  turnstile_token: z.string().max(4096).optional(),
});

export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationData = z.output<typeof registrationSchema>;
