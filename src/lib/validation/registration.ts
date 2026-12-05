import { z } from "zod";
import { MAX_BOOKING_ATTENDEES, RECOVERY_CODE_PATTERN } from "@/lib/booking";
import { registrationMobileDigits } from "./mobile";

const attendeeSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name.").max(120, "Name is too long."),
  age: z.union([z.coerce.number().int().min(1).max(120), z.literal(""), z.undefined()]).optional(),
});

export const registrationSchema = attendeeSchema.extend({
  mobile_number: z.string().max(30).refine((value) => /^\d{10}$/.test(registrationMobileDigits(value)), "Enter a 10-digit Indian mobile number."),
  parish_name: z.string().trim().max(120, "Parish name is too long.").optional(),
  parish_id: z.string().uuid("Choose your parish."),
  event_days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1, "Choose at least one event day.").max(3),
  family_members: z.array(attendeeSchema).max(MAX_BOOKING_ATTENDEES - 1, `Include up to ${MAX_BOOKING_ATTENDEES} people per booking.`).optional(),
  recovery_code: z.string().regex(RECOVERY_CODE_PATTERN).optional(),
  rules_version: z.coerce.number().int().positive(),
  rules_accepted: z.boolean().refine((accepted) => accepted, "Please accept the event rules."),
  website: z.string().max(200).optional(),
  turnstile_token: z.string().max(4096).optional(),
});

export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationData = z.output<typeof registrationSchema>;
