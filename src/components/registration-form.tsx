"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { ArrowRight, LoaderCircle, Plus } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { registrationSchema, type RegistrationData, type RegistrationInput } from "@/lib/validation/registration";
import type { EventSettings } from "@/lib/event";
import { MAX_BOOKING_ATTENDEES, SAVED_BOOKING_KEY } from "@/lib/booking";
import { registrationMobileDigits } from "@/lib/validation/mobile";
import { conventionTimes } from "@/lib/convention";

function dayLabel(value: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

export function RegistrationForm({ event }: { event: EventSettings }) {
  const router = useRouter();
  const [serverError, setServerError] = useState("");
  const [retryCode, setRetryCode] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const pendingBooking = useRef<{ details: string; code: string }>(null);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const { register, handleSubmit, setError, setValue, control, formState: { errors, isSubmitting } } = useForm<RegistrationInput, unknown, RegistrationData>({
    resolver: zodResolver(registrationSchema),
    defaultValues: { full_name: "", mobile_number: "", parish_id: "", age: "", event_days: [], family_members: [], rules_version: event.rules_version ?? 1, rules_accepted: false, website: "", turnstile_token: "" },
  });
  const family = useFieldArray({ control, name: "family_members" });
  const mobileInput = register("mobile_number");
  const selectedDays = useWatch({ control, name: "event_days" }) ?? [];
  const turnstileToken = useWatch({ control, name: "turnstile_token" }) ?? "";

  useEffect(() => {
    setValue("rules_version", event.rules_version ?? 1);
    setValue("rules_accepted", false);
  }, [event.rules_version, setValue]);

  async function submit(values: RegistrationData) {
    setServerError("");
    setRetryCode("");
    if (turnstileSiteKey && !values.turnstile_token) {
      setServerError("Please complete the anti-spam check before submitting.");
      return;
    }
    try {
      const details = JSON.stringify({ ...values, turnstile_token: undefined });
      if (pendingBooking.current?.details !== details) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        pendingBooking.current = { details, code: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("") };
      }
      const response = await fetch("/api/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...values, recovery_code: pendingBooking.current.code }) });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.error || "Registration could not be completed.");
        if (response.status >= 500) setRetryCode(pendingBooking.current.code);
        if (response.status === 409 && typeof result.error === "string" && result.error.toLowerCase().includes("rules")) {
          router.refresh();
        }
        if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
        if (result.fields && typeof result.fields === "object") {
          for (const [field, messages] of Object.entries(result.fields as Record<string, string[]>)) {
            if (["full_name", "mobile_number", "parish_id", "age", "event_days", "rules_accepted"].includes(field)) {
              setError(field as keyof RegistrationInput, { message: messages?.[0] });
            }
          }
        }
        return;
      }
      try { localStorage.setItem(SAVED_BOOKING_KEY, result.recovery_code); } catch { /* The link also works with storage disabled. */ }
      router.push(`/registration-success#${result.recovery_code}`);
    } catch {
      setServerError("We could not reach the registration service. Please check your connection and try again.");
      setRetryCode(pendingBooking.current?.code ?? "");
      if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
    }
  }

  function pasteMobile(event: ClipboardEvent<HTMLInputElement>) {
    event.preventDefault();
    const input = event.currentTarget;
    const digits = registrationMobileDigits(event.clipboardData.getData("text"));
    const value = digits.length === 10 ? digits : input.value.slice(0, input.selectionStart ?? input.value.length) + digits + input.value.slice(input.selectionEnd ?? input.value.length);
    if (!/^\d{1,10}$/.test(value)) {
      setError("mobile_number", { message: "Enter a 10-digit Indian mobile number." });
      return;
    }
    setValue("mobile_number", value, { shouldValidate: true, shouldDirty: true });
  }

  function setDay(day: string, checked: boolean) {
    const next = checked ? [...selectedDays, day] : selectedDays.filter((item) => item !== day);
    setValue("event_days", next, { shouldValidate: true, shouldDirty: true });
  }

  return (
    <form className="registration-form" onSubmit={(event) => void handleSubmit(submit)(event)} noValidate>
      <div className="form-field"><label className="field-label" htmlFor="full_name">Full name <span>*</span></label><input id="full_name" className="field" autoComplete="name" placeholder="As you would like it on your pass" {...register("full_name")} />{errors.full_name && <small className="field-error">{errors.full_name.message}</small>}</div>
      <div className="form-field">
        <label className="field-label" htmlFor="mobile_number">Contact mobile number <span>*</span></label>
        <div className="registration-mobile"><span aria-hidden="true">+91</span><input id="mobile_number" className="field" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="9876543210" maxLength={10} aria-describedby="mobile-hint" aria-invalid={Boolean(errors.mobile_number)} {...mobileInput} onPaste={pasteMobile} onChange={(event) => {
          event.target.value = event.target.value.replace(/\D/g, "").slice(0, 10);
          void mobileInput.onChange(event);
        }} /></div>
        <small className="field-hint" id="mobile-hint">Enter the 10-digit Indian mobile number the parish can use to reach your booking.</small>
        {errors.mobile_number && <small className="field-error" role="alert">{errors.mobile_number.message}</small>}
      </div>
      <div className="form-field"><label className="field-label" htmlFor="parish_id">Parish <span>*</span></label><select id="parish_id" className="field" {...register("parish_id")}><option value="">Select your parish</option>{event.parishes?.map((parish) => <option key={parish.id} value={parish.id}>{parish.parish_name}</option>)}</select>{errors.parish_id && <small className="field-error">{errors.parish_id.message}</small>}{!event.parishes?.length && <small className="field-hint">Parish choices will appear after the parish office adds them.</small>}</div>
      <fieldset className="form-field day-choice-field">
        <legend className="field-label">Event days <span>*</span></legend>
        <div className="day-choice-list">
          {event.event_days?.map((day) => <label className="day-choice" key={day}>
            <input type="checkbox" checked={selectedDays.includes(day)} onChange={(event) => setDay(day, event.target.checked)} />
            <span>{dayLabel(day)}{conventionTimes[day] && <> · {conventionTimes[day]}</>}</span>
          </label>)}
        </div>
        {errors.event_days && <small className="field-error">{errors.event_days.message}</small>}
      </fieldset>
      {event.optional_fields?.age && <div className="form-field"><label className="field-label" htmlFor="age">Age</label><input id="age" className="field" type="number" min={1} max={120} inputMode="numeric" placeholder="Optional" {...register("age")} />{errors.age && <small className="field-error">{errors.age.message}</small>}</div>}
      <fieldset className="family-fields">
        <legend className="field-label">Family members (optional)</legend>
        <p className="field-hint">Add up to {MAX_BOOKING_ATTENDEES - 1} family members. Everyone shares your contact number, parish and event days, and each person gets their own QR pass.</p>
        {family.fields.map((member, index) => <div className="family-member" key={member.id}>
          <div><strong>Family member {index + 1}</strong><button type="button" className="text-link" aria-label={`Remove family member ${index + 1}`} onClick={() => family.remove(index)}>Remove</button></div>
          <label className="field-label" htmlFor={`${member.id}-name`}>Full name <span>*</span></label>
          <input id={`${member.id}-name`} className="field" maxLength={120} aria-invalid={Boolean(errors.family_members?.[index]?.full_name)} {...register(`family_members.${index}.full_name`)} />
          {errors.family_members?.[index]?.full_name && <small className="field-error" role="alert">{errors.family_members[index]?.full_name?.message}</small>}
          {event.optional_fields?.age && <>
            <label className="field-label" htmlFor={`${member.id}-age`}>Age <span className="optional-label">Optional</span></label>
            <input id={`${member.id}-age`} className="field" type="number" min={1} max={120} inputMode="numeric" aria-invalid={Boolean(errors.family_members?.[index]?.age)} {...register(`family_members.${index}.age`)} />
            {errors.family_members?.[index]?.age && <small className="field-error" role="alert">Enter an age between 1 and 120.</small>}
          </>}
        </div>)}
        {family.fields.length < MAX_BOOKING_ATTENDEES - 1 && <button className="btn btn-outline" type="button" onClick={() => family.append({ full_name: "", age: "" })}><Plus size={16} /> Add family member</button>}
        {family.fields.length === MAX_BOOKING_ATTENDEES - 1 && <small className="field-hint">This booking has reached the {MAX_BOOKING_ATTENDEES}-person limit.</small>}
      </fieldset>
      <section className="registration-rules"><strong>Event rules</strong><ol>{(event.event_rules ?? []).map((rule, index) => <li key={`${event.rules_version}-${index}`}>{rule}</li>)}</ol><label className="rules-agreement"><input type="checkbox" {...register("rules_accepted")} /><span>I have read and agree to these rules for everyone in this booking. <b>*</b></span></label>{errors.rules_accepted && <small className="field-error">{errors.rules_accepted.message}</small>}</section>
      <div className="honeypot" aria-hidden="true"><label htmlFor="website">Leave this field empty</label><input id="website" tabIndex={-1} autoComplete="off" {...register("website")} /></div>
      {turnstileSiteKey && <div className="turnstile-wrap"><Turnstile key={captchaKey} siteKey={turnstileSiteKey} options={{ theme: "light", action: "olvc-registration" }} onSuccess={(token) => setValue("turnstile_token", token, { shouldValidate: true })} onExpire={() => setValue("turnstile_token", "")} onError={() => { setValue("turnstile_token", ""); setServerError("Please complete the anti-spam check again."); }} /></div>}
      {serverError && <div className="form-alert" role="alert">{serverError}</div>}
      {retryCode && <Link className="text-link" href={`/ticket#${retryCode}`}>Check whether your passes were created</Link>}
      <button className="btn btn-primary submit-button" type="submit" disabled={isSubmitting || Boolean(turnstileSiteKey && !turnstileToken)}>{isSubmitting ? <><LoaderCircle size={17} className="spin" /> Securing your place…</> : <>Complete registration <ArrowRight size={17} /></>}</button>
      <p className="form-consent">By registering, you agree to the event rules and allow the parish to contact you about this event.</p>
    </form>
  );
}
