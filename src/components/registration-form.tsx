"use client";

import { useEffect, useRef, useState, type ClipboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { registrationSchema, type RegistrationData, type RegistrationInput } from "@/lib/validation/registration";
import type { EventSettings } from "@/lib/event";
import { registrationMobileDigits } from "@/lib/validation/mobile";
import { OTHER_PARISH_ID, PARISH_NAME_LIMIT } from "@/lib/parish";
import { postRegistrationJson, recoverRegistration } from "@/lib/registration-recovery";
import { conventionTime } from "@/lib/convention";

function dayLabel(value: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

export function RegistrationForm({ event, emailEnabled }: { event: EventSettings; emailEnabled: boolean }) {
  const router = useRouter();
  const [serverError, setServerError] = useState("");
  const [retryCode, setRetryCode] = useState("");
  const [checking, setChecking] = useState(false);
  const activeSubmission = useRef<AbortController | null>(null);
  useEffect(() => () => activeSubmission.current?.abort(), []);
  const [captchaKey, setCaptchaKey] = useState(0);
  const pendingBooking = useRef<{ details: string; code: string }>(null);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const { register, handleSubmit, setError, setValue, control, formState: { errors, isSubmitting } } = useForm<RegistrationInput, unknown, RegistrationData>({
    resolver: zodResolver(registrationSchema),
    defaultValues: { full_name: "", mobile_number: "", parish_id: "", age: "", event_days: [], rules_version: event.rules_version ?? 1, rules_accepted: false, website: "", turnstile_token: "" },
  });
  const mobileInput = register("mobile_number");
  const parishId = useWatch({ control, name: "parish_id" });
  const selectedDays = useWatch({ control, name: "event_days" }) ?? [];
  const turnstileToken = useWatch({ control, name: "turnstile_token" }) ?? "";

  useEffect(() => {
    setValue("rules_version", event.rules_version ?? 1);
    setValue("rules_accepted", false);
  }, [event.rules_version, event.start_date, setValue]);

  useEffect(() => {
    setValue("event_days", []);
  }, [event.start_date, setValue]);

  async function submit(values: RegistrationData) {
    if (activeSubmission.current) return;
    setServerError("");
    setRetryCode("");
    if (turnstileSiteKey && !values.turnstile_token) {
      setServerError("Please complete the anti-spam check before submitting.");
      return;
    }
    const controller = new AbortController();
    activeSubmission.current = controller;
    try {
      const details = JSON.stringify({ ...values, turnstile_token: undefined });
      if (pendingBooking.current?.details !== details) {
        const bytes = crypto.getRandomValues(new Uint8Array(32));
        pendingBooking.current = { details, code: Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("") };
      }
      const code = pendingBooking.current.code;
      const { response, data: result } = await postRegistrationJson(
        "/api/registrations", { ...values, event_start: event.start_date, recovery_code: code }, controller.signal, 25000,
      );
      if (controller.signal.aborted) return;
      if (response.status >= 500 || response.status === 408) throw new Error("Registration status unknown");
      if (!response.ok) {
        setServerError(result.error || "Registration could not be completed.");
        if (response.status === 409 && typeof result.error === "string" && /rules|dates/i.test(result.error)) {
          router.refresh();
        }
        if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
        if (result.fields && typeof result.fields === "object") {
          for (const [field, messages] of Object.entries(result.fields as Record<string, string[]>)) {
            if (["full_name", "mobile_number", "email", "parish_id", "parish_name", "age", "event_days", "rules_accepted"].includes(field)) {
              setError(field as keyof RegistrationInput, { message: messages?.[0] });
            }
          }
        }
        return;
      }
      if (result.recovery_code !== code) throw new Error("Registration status unknown");
      router.push(`/registration-success#${code}`);
    } catch {
      if (controller.signal.aborted) return;
      const code = pendingBooking.current?.code;
      if (code) {
        setChecking(true);
        const found = await recoverRegistration(code, controller.signal);
        if (controller.signal.aborted) return;
        if (found) {
          router.push(`/registration-success#${code}`);
          return;
        }
        setRetryCode(code);
      }
      setServerError("We couldn’t confirm your registration. Check for your pass or try again with the same details.");
      if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
    } finally {
      activeSubmission.current = null;
      setChecking(false);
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
        <small className="field-hint" id="mobile-hint">Enter 10 digits. Up to two people can use this number by registering separately.</small>
        {errors.mobile_number && <small className="field-error" role="alert">{errors.mobile_number.message}</small>}
      </div>
      {emailEnabled && <div className="form-field">
        <label className="field-label" htmlFor="email">Email address <span className="optional-label">Optional</span></label>
        <input className="field" id="email" type="email" autoComplete="email" maxLength={254} aria-invalid={Boolean(errors.email)} aria-describedby="email-hint" {...register("email")} />
        <small className="field-hint" id="email-hint">Enter your email for a copy of your pass. Download it after registering in case the email is delayed or doesn’t arrive.</small>
        {errors.email && <small className="field-error" role="alert">{errors.email.message}</small>}
      </div>}
      <div className="form-field">
        <label className="field-label" htmlFor="parish_id">Parish <span>*</span></label>
        <select id="parish_id" className="field" {...register("parish_id")}>
          <option value="">Select your parish</option>
          {event.parishes?.map((parish) => <option key={parish.id} value={parish.id}>{parish.parish_name}</option>)}
        </select>
        {errors.parish_id && <small className="field-error">{errors.parish_id.message}</small>}
      </div>
      {parishId === OTHER_PARISH_ID && <div className="form-field">
        <label className="field-label" htmlFor="parish_name">Parish name <span>*</span></label>
        <input id="parish_name" className="field" placeholder="Enter your parish name" required maxLength={PARISH_NAME_LIMIT}
          aria-invalid={Boolean(errors.parish_name)} aria-describedby={errors.parish_name ? "parish-name-error" : undefined}
          {...register("parish_name", { shouldUnregister: true })} />
        {errors.parish_name && <small id="parish-name-error" className="field-error" role="alert">{errors.parish_name.message}</small>}
      </div>}
      <fieldset className="form-field day-choice-field">
        <legend className="field-label">Event dates and times <span>*</span></legend>
        <div className="day-choice-list">
          {event.event_days?.map((day) => <label className="day-choice" key={day}>
            <input type="checkbox" checked={selectedDays.includes(day)} onChange={(event) => setDay(day, event.target.checked)} />
            <span>{dayLabel(day)} · {conventionTime}</span>
          </label>)}
        </div>
        {errors.event_days && <small className="field-error">{errors.event_days.message}</small>}
      </fieldset>
      {event.optional_fields?.age && <div className="form-field"><label className="field-label" htmlFor="age">Age</label><input id="age" className="field" type="number" min={1} max={120} inputMode="numeric" placeholder="Optional" {...register("age")} />{errors.age && <small className="field-error">{errors.age.message}</small>}</div>}
      <section className="registration-rules"><strong>Guidelines for attendees</strong><ol>{(event.event_rules ?? []).map((rule, index) => <li key={`${event.rules_version}-${index}`}>{rule}</li>)}</ol><label className="rules-agreement"><input type="checkbox" {...register("rules_accepted")} /><span>I have read and agree to the attendee guidelines. <b>*</b></span></label>{errors.rules_accepted && <small className="field-error">{errors.rules_accepted.message}</small>}</section>
      <div className="honeypot" aria-hidden="true"><label htmlFor="website">Leave this field empty</label><input id="website" tabIndex={-1} autoComplete="off" {...register("website")} /></div>
      {turnstileSiteKey && <div className="turnstile-wrap"><Turnstile key={captchaKey} siteKey={turnstileSiteKey} options={{ theme: "light", size: "flexible", action: "olvc-registration" }} onSuccess={(token) => setValue("turnstile_token", token, { shouldValidate: true })} onExpire={() => setValue("turnstile_token", "")} onError={() => { setValue("turnstile_token", ""); setServerError("Please complete the anti-spam check again."); }} /></div>}
      {serverError && <div className="form-alert" role="alert">{serverError}</div>}
      {retryCode && <Link className="text-link" href={`/ticket#${retryCode}`}>Check whether your pass was created</Link>}
      <button className="btn btn-primary submit-button" type="submit" disabled={isSubmitting || Boolean(turnstileSiteKey && !turnstileToken)}>{isSubmitting ? <><LoaderCircle size={17} className="spin" /> {checking ? "Checking for your pass…" : "Securing your place…"}</> : <>Complete registration <ArrowRight size={17} /></>}</button>
      <p className="form-consent">By registering, you agree to the attendee guidelines and allow the parish to contact you about this event.</p>
    </form>
  );
}
