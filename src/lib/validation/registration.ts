import { z } from "zod";

export const registrationSchema = z.object({
  full_name: z.string().trim().min(2, "Enter your full name.").max(120, "Name is too long."),
  mobile_number: z.string().trim().min(7, "Enter a valid mobile number.").max(30, "Enter a valid mobile number."),
  parish_name: z.string().trim().max(120, "Parish name is too long.").optional(),
  parish_id: z.string().uuid("Choose your parish."),
  event_days: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1, "Choose at least one event day.").max(3),
  assistance_required: z.string().trim().max(2000, "Assistance details are too long.").optional(),
  rules_version: z.coerce.number().int().positive(),
  rules_accepted: z.boolean().refine((accepted) => accepted, "Please accept the event rules."),
  age: z.union([z.coerce.number().int().min(1).max(120), z.literal(""), z.undefined()]).optional(),
  website: z.string().max(200).optional(),
  turnstile_token: z.string().max(4096).optional(),
});

export type RegistrationInput = z.input<typeof registrationSchema>;
export type RegistrationData = z.output<typeof registrationSchema>;
