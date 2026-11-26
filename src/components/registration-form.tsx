"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { ArrowRight, LoaderCircle } from "lucide-react";
import { Turnstile } from "@marsidev/react-turnstile";
import { registrationSchema, type RegistrationData, type RegistrationInput } from "@/lib/validation/registration";
import type { EventSettings } from "@/lib/event";

function dayLabel(value: string) {
  return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${value}T12:00:00Z`));
}

export function RegistrationForm({ event }: { event: EventSettings }) {
  const router = useRouter();
  const [serverError, setServerError] = useState("");
  const [captchaKey, setCaptchaKey] = useState(0);
  const turnstileSiteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  const { register, handleSubmit, setError, setValue, control, formState: { errors, isSubmitting } } = useForm<RegistrationInput, unknown, RegistrationData>({
    resolver: zodResolver(registrationSchema),
    defaultValues: { full_name: "", mobile_number: "", parish_id: "", age: "", event_days: [], assistance_required: "", rules_version: event.rules_version ?? 1, rules_accepted: false, website: "", turnstile_token: "" },
  });
  const selectedDays = useWatch({ control, name: "event_days" }) ?? [];
  const turnstileToken = useWatch({ control, name: "turnstile_token" }) ?? "";

  useEffect(() => {
    setValue("rules_version", event.rules_version ?? 1);
    setValue("rules_accepted", false);
  }, [event.rules_version, setValue]);

  async function submit(values: RegistrationData) {
    setServerError("");
    if (turnstileSiteKey && !values.turnstile_token) {
      setServerError("Please complete the anti-spam check before submitting.");
      return;
    }
    try {
      const response = await fetch("/api/registrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
      const result = await response.json();
      if (!response.ok) {
        setServerError(result.error || "Registration could not be completed.");
        if (response.status === 409 && typeof result.error === "string" && result.error.toLowerCase().includes("rules")) {
          router.refresh();
        }
        if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
        if (result.fields && typeof result.fields === "object") {
          for (const [field, messages] of Object.entries(result.fields as Record<string, string[]>)) {
            if (["full_name", "mobile_number", "parish_id", "age", "event_days", "assistance_required", "rules_accepted"].includes(field)) {
              setError(field as keyof RegistrationInput, { message: messages?.[0] });
            }
          }
        }
        return;
      }
      sessionStorage.setItem("olvc-ticket", JSON.stringify({ token: result.token, registration_number: result.registration_number, full_name: result.full_name }));
      router.push("/registration-success");
    } catch {
      setServerError("We could not reach the registration service. Please check your connection and try again.");
      if (turnstileSiteKey) { setValue("turnstile_token", ""); setCaptchaKey((key) => key + 1); }
    }
  }

  function setDay(day: string, checked: boolean) {
    const next = checked ? [...selectedDays, day] : selectedDays.filter((item) => item !== day);
    setValue("event_days", next, { shouldValidate: true, shouldDirty: true });
  }

  return (
    <form className="registration-form" onSubmit={handleSubmit(submit)} noValidate>
      <div className="form-field"><label className="field-label" htmlFor="full_name">Full name <span>*</span></label><input id="full_name" className="field" autoComplete="name" placeholder="As you would like it on your pass" {...register("full_name")} />{errors.full_name && <small className="field-error">{errors.full_name.message}</small>}</div>
      <div className="form-field"><label className="field-label" htmlFor="mobile_number">Mobile number <span>*</span></label><input id="mobile_number" className="field" type="tel" inputMode="tel" autoComplete="tel" placeholder="+91 98765 43210" {...register("mobile_number")} /><small className="field-hint">Enter a mobile number where the parish can reach you if needed.</small>{errors.mobile_number && <small className="field-error">{errors.mobile_number.message}</small>}</div>
      <div className="form-field"><label className="field-label" htmlFor="parish_id">Parish <span>*</span></label><select id="parish_id" className="field" {...register("parish_id")}><option value="">Select your parish</option>{event.parishes?.map((parish) => <option key={parish.id} value={parish.id}>{parish.parish_name}</option>)}</select>{errors.parish_id && <small className="field-error">{errors.parish_id.message}</small>}{!event.parishes?.length && <small className="field-hint">Parish choices will appear after the parish office adds them.</small>}</div>
      <fieldset className="form-field day-choice-field"><legend className="field-label">Event days <span>*</span></legend><div className="day-choice-list">{event.event_days?.map((day) => <label className="day-choice" key={day}><input type="checkbox" checked={selectedDays.includes(day)} onChange={(e) => setDay(day, e.target.checked)} /><span>{dayLabel(day)}</span></label>)}</div>{errors.event_days && <small className="field-error">{errors.event_days.message}</small>}</fieldset>
      {event.optional_fields?.age && <div className="form-field"><label className="field-label" htmlFor="age">Age</label><input id="age" className="field" type="number" min={1} max={120} inputMode="numeric" placeholder="Optional" {...register("age")} />{errors.age && <small className="field-error">{errors.age.message}</small>}</div>}
      <div className="form-field"><label className="field-label" htmlFor="assistance_required">Assistance required <span className="optional-label">Optional</span></label><textarea id="assistance_required" className="field textarea" rows={3} maxLength={2000} placeholder="Accessibility or mobility support you may need" {...register("assistance_required")} />{errors.assistance_required && <small className="field-error">{errors.assistance_required.message}</small>}</div>
      <section className="registration-rules"><strong>Event rules</strong><ol>{(event.event_rules ?? []).map((rule, index) => <li key={`${event.rules_version}-${index}`}>{rule}</li>)}</ol><label className="rules-agreement"><input type="checkbox" {...register("rules_accepted")} /><span>I have read and agree to follow these rules. <b>*</b></span></label>{errors.rules_accepted && <small className="field-error">{errors.rules_accepted.message}</small>}</section>
      <div className="honeypot" aria-hidden="true"><label htmlFor="website">Leave this field empty</label><input id="website" tabIndex={-1} autoComplete="off" {...register("website")} /></div>
      {turnstileSiteKey && <div className="turnstile-wrap"><Turnstile key={captchaKey} siteKey={turnstileSiteKey} options={{ theme: "light", action: "olvc-registration" }} onSuccess={(token) => setValue("turnstile_token", token, { shouldValidate: true })} onExpire={() => setValue("turnstile_token", "")} onError={() => { setValue("turnstile_token", ""); setServerError("Please complete the anti-spam check again."); }} /></div>}
      {serverError && <div className="form-alert" role="alert">{serverError}</div>}
      <button className="btn btn-primary submit-button" type="submit" disabled={isSubmitting || Boolean(turnstileSiteKey && !turnstileToken)}>{isSubmitting ? <><LoaderCircle size={17} className="spin" /> Securing your place…</> : <>Complete registration <ArrowRight size={17} /></>}</button>
      <p className="form-consent">By registering, you agree to the event rules and allow the parish to contact you about this event.</p>
    </form>
  );
}
