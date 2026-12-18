import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";
import { createQrToken, hashQrToken } from "../src/lib/security/qr";

const url = process.env.SUPABASE_TEST_URL;
const serviceKey = process.env.SUPABASE_TEST_SERVICE_ROLE_KEY;
const enabled = Boolean(url && serviceKey && process.env.OLVC_TEST_DB_CONFIRM === "discardable-event-database");

describe.skipIf(!enabled)("parish registration integration", () => {
  it("enforces capacity, the two-person mobile limit, parish scope, day selection and cancellation", async () => {
    const supabase = createClient(url!, serviceKey!, { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: current, error: readError } = await supabase.from("events").select("id").eq("is_current", true).maybeSingle();
    expect(readError).toBeNull();
    const temporaryEventId = randomUUID();
    const temporaryParishIds = [randomUUID(), randomUUID()];
    const createdIds: string[] = [];
    let adminId = ""; let coordinatorId = ""; let volunteerId = "";
    const nowDigits = String(Date.now()).slice(-7);

    const register = async (mobile: string, options: { name?: string; parishId?: string; actor?: string | null; reason?: string | null; days?: string[] } = {}) => supabase.rpc("register_attendee", {
      p_full_name: options.name ?? "Integration Test Attendee", p_mobile_number: mobile, p_email: null, p_parish_name: null,
      p_age: null, p_qr_token_hash: hashQrToken(createQrToken()), p_admin_actor: options.actor ?? null,
      p_parish_id: options.parishId ?? temporaryParishIds[0], p_event_days: options.days ?? ["2099-12-22"],
      p_assistance: null, p_rules_version: 1, p_duplicate_exception_reason: options.reason ?? null,
    });

    try {
      if (current) {
        const { error } = await supabase.from("events").update({ is_current: false }).eq("id", current.id); expect(error).toBeNull();
      }
      const { error: insertEventError } = await supabase.from("events").insert({
        id: temporaryEventId, church_name: "Test Church", event_name: "Disposable parish registration test",
        start_date: "2099-12-22", end_date: "2099-12-24", timezone: "Asia/Kolkata",
        capacity: 2, registration_open: true, registration_sequence: 0, is_current: true, rules_version: 1,
      });
      expect(insertEventError).toBeNull();
      const { data: parishes, error: parishError } = await supabase.from("parishes").insert(temporaryParishIds.map((id, index) => ({ id, parish_name: `Disposable Test Parish ${index + 1}` }))).select("id, parish_code");
      expect(parishError).toBeNull(); expect(new Set(parishes?.map((row) => row.id)).size).toBe(2); expect(new Set(parishes?.map((row) => row.parish_code)).size).toBe(2); expect(parishes?.every((row) => /^OLVC-PAR-\d{3,}$/.test(row.parish_code))).toBe(true);

      const admin = await supabase.auth.admin.createUser({ email: `olvc-admin-${randomUUID()}@example.invalid`, password: `T-${randomUUID()}-9!`, email_confirm: true });
      expect(admin.error).toBeNull(); adminId = admin.data.user?.id ?? "";
      const coordinator = await supabase.auth.admin.createUser({ email: `olvc-coordinator-${randomUUID()}@example.invalid`, password: `T-${randomUUID()}-9!`, email_confirm: true });
      expect(coordinator.error).toBeNull(); coordinatorId = coordinator.data.user?.id ?? "";
      const volunteer = await supabase.auth.admin.createUser({ email: `olvc-volunteer-${randomUUID()}@example.invalid`, password: `T-${randomUUID()}-9!`, email_confirm: true });
      expect(volunteer.error).toBeNull(); volunteerId = volunteer.data.user?.id ?? "";
      const { error: profileError } = await supabase.from("profiles").insert([
        { id: adminId, full_name: "Temporary Test Admin", email: `olvc-admin-${randomUUID()}@example.invalid`, role: "admin", active: true },
        { id: coordinatorId, full_name: "Temporary Test Coordinator", role: "coordinator", parish_id: temporaryParishIds[0], active: true },
        { id: volunteerId, full_name: "Temporary Test Volunteer", role: "volunteer", active: true },
      ]);
      expect(profileError).toBeNull();

      const requests = await Promise.all(Array.from({ length: 12 }, async (_, index) => {
        const mobile = `+1999${nowDigits}${String(index).padStart(2, "0")}`;
        return register(mobile, { days: ["2099-12-22", "2099-12-24"] });
      }));
      for (const result of requests) {
        expect(result.error).toBeNull(); const value = result.data as { status: string; id?: string };
        if (value.status === "created" && value.id) createdIds.push(value.id); else expect(value.status).toBe("full");
      }
      expect(createdIds).toHaveLength(2);
      const { data: selected } = await supabase.from("registration_days").select("event_date").eq("registration_id", createdIds[0]);
      expect(selected?.map((row) => row.event_date).sort()).toEqual(["2099-12-22", "2099-12-24"]);

      const changeDates = await supabase.from("events").update({ start_date: "2099-12-23", end_date: "2099-12-25" }).eq("id", temporaryEventId);
      expect(changeDates.error).toBeNull();
      const moved = await supabase.from("registration_days").select("event_date").eq("registration_id", createdIds[0]);
      expect(moved.data?.map(row => row.event_date).sort()).toEqual(["2099-12-23", "2099-12-25"]);
      const stale = await supabase.rpc("register_for_schedule", {
        p_start_date: "2099-12-22", p_event_days: ["2099-12-24"], p_rules_version: 1,
        p_mobile_number: `+91987${nowDigits}`, p_mobile_key: hashQrToken(createQrToken()),
        p_full_name: "Stale Guest", p_age: null, p_parish_id: temporaryParishIds[0],
        p_parish_name: null, p_qr_token_hash: hashQrToken(createQrToken()),
      });
      expect(stale.error).toBeNull();
      expect(stale.data.status).toBe("dates_changed");
      const restore = await supabase.from("events").update({ start_date: "2099-12-22", end_date: "2099-12-24" }).eq("id", temporaryEventId);
      expect(restore.error).toBeNull();
      const raiseCapacity = await supabase.from("events").update({ capacity: 3 }).eq("id", temporaryEventId);
      expect(raiseCapacity.error).toBeNull();
      const [lastPlace, reduceCapacity] = await Promise.all([
        register(`+1999${nowDigits}90`),
        supabase.from("events").update({ capacity: 2 }).eq("id", temporaryEventId),
      ]);
      expect(lastPlace.error).toBeNull();
      const lastGuest = lastPlace.data as { status: string; id?: string };
      if (lastGuest.status === "created" && lastGuest.id) {
        createdIds.push(lastGuest.id);
        expect(reduceCapacity.error?.code).toBe("OV001");
      } else {
        expect(lastGuest.status).toBe("full");
        expect(reduceCapacity.error).toBeNull();
      }

      const { error: capacityError } = await supabase.from("events").update({ capacity: 8 }).eq("id", temporaryEventId); expect(capacityError).toBeNull();
      const { data: cancelledCandidate } = await supabase.from("registrations").select("mobile_number").eq("id", createdIds[0]).single();
      const duplicateMobile = cancelledCandidate!.mobile_number;
      // Changing capitalization, spacing or days must not create a second pass for one person.
      for (const actor of [null, adminId, coordinatorId]) {
        const duplicate = await register(duplicateMobile, { actor, name: " integration  TEST attendee " });
        expect(duplicate.error).toBeNull();
        expect(duplicate.data?.status).toBe("duplicate");
      }
      // Only one concurrent submission can take the second place on this number.
      const shared = await Promise.all(Array.from({ length: 5 }, (_, index) => register(duplicateMobile, { name: `Second Guest ${index}` })));
      for (const attempt of shared) {
        expect(attempt.error).toBeNull();
        if (attempt.data?.id) createdIds.push(attempt.data.id);
      }
      expect(shared.map(({ data }) => data.status).sort()).toEqual([
        "created", "mobile_limit", "mobile_limit", "mobile_limit", "mobile_limit",
      ]);

      const cancelledId = createdIds[0];
      const { error: checkinError } = await supabase.from("check_ins").insert({ registration_id: cancelledId, event_date: "2099-12-22", volunteer_id: volunteerId, scanner_station: "integration" });
      expect(checkinError).toBeNull();
      const locked = await supabase.from("events").update({ start_date: "2099-12-23", end_date: "2099-12-25" }).eq("id", temporaryEventId);
      expect(locked.error?.code).toBe("OV002");
      const duplicateCheckin = await supabase.from("check_ins").insert({ registration_id: cancelledId, event_date: "2099-12-22", volunteer_id: volunteerId, scanner_station: "integration" });
      expect(duplicateCheckin.error).not.toBeNull();
      const needsConfirmation = await supabase.rpc("cancel_registration", { p_registration_id: cancelledId, p_actor_id: adminId, p_reason: "Disposable integration test", p_confirm_checked_in: false });
      expect(needsConfirmation.error).toBeNull(); expect(needsConfirmation.data).toMatchObject({ status: "checkins_require_confirmation", checkins: 1 });
      const cancelled = await supabase.rpc("cancel_registration", { p_registration_id: cancelledId, p_actor_id: adminId, p_reason: "Disposable integration test", p_confirm_checked_in: true });
      expect(cancelled.error).toBeNull(); expect((cancelled.data as { status: string }).status).toBe("cancelled");
      const { data: cancelledRow } = await supabase.from("registrations").select("status, qr_revoked_at, cancellation_reason").eq("id", cancelledId).single();
      expect(cancelledRow?.status).toBe("cancelled"); expect(cancelledRow?.qr_revoked_at).toBeTruthy(); expect(cancelledRow?.cancellation_reason).toBe("Disposable integration test");
      const reregistered = await register(duplicateMobile, { days: ["2099-12-23"] });
      const reregisteredValue = reregistered.data as { status: string; id?: string };
      expect(reregistered.error).toBeNull(); expect(reregisteredValue.status).toBe("created"); expect(reregisteredValue.id).not.toBe(cancelledId);
      if (reregisteredValue.id) createdIds.push(reregisteredValue.id);
      const third = await register(duplicateMobile, { actor: adminId, name: "Third Guest", reason: "Legacy exception" });
      if (third.data?.id) createdIds.push(third.data.id);
      expect(third.error).toBeNull();
      expect(third.data?.status).toBe("mobile_limit");

      // A client may lose its response while the original transaction commits.
      // Concurrent requests with the same key must resolve to one saved pass.
      const hash = hashQrToken(createQrToken());
      const retryInput = {
        p_mobile_number: `+91987${nowDigits}`, p_mobile_key: hashQrToken(createQrToken()),
        p_full_name: "Retry Guest", p_age: null, p_parish_id: temporaryParishIds[0],
        p_parish_name: "Must not replace the directory name", p_event_days: ["2099-12-24", "2099-12-22"],
        p_rules_version: 1, p_qr_token_hash: hash,
      };
      const retries = await Promise.all(Array.from({ length: 4 }, () => supabase.rpc("register_for_schedule", { ...retryInput, p_start_date: "2099-12-22" })));
      const saved = new Set<string>();
      for (const retry of retries) {
        expect(retry.error).toBeNull();
        expect(retry.data.status).toBe("created");
        saved.add(retry.data.id);
      }
      createdIds.push(...saved);
      expect(saved.size).toBe(1);
      const lookup = await supabase.rpc("get_pass_details", { p_hashes: [hash] });
      expect(lookup.error).toBeNull();
      expect(lookup.data.registrations).toMatchObject([{
        id: retries[0].data.id, parish_name: "Disposable Test Parish 1", event_days: ["2099-12-22", "2099-12-24"],
      }]);

      const wrongParishMobile = `+1999${nowDigits}99`;
      const wrongParish = await register(wrongParishMobile, { actor: coordinatorId, parishId: temporaryParishIds[1] });
      expect(wrongParish.error).toBeNull(); expect((wrongParish.data as { status: string }).status).toBe("unauthorized");
    } finally {
      if (createdIds.length) { await supabase.from("check_ins").delete().in("registration_id", createdIds); await supabase.from("registrations").delete().in("id", createdIds); }
      await supabase.from("audit_logs").delete().in("target_id", createdIds);
      await supabase.from("parishes").delete().in("id", temporaryParishIds);
      if (adminId) await supabase.auth.admin.deleteUser(adminId);
      if (coordinatorId) await supabase.auth.admin.deleteUser(coordinatorId);
      if (volunteerId) await supabase.auth.admin.deleteUser(volunteerId);
      await supabase.from("events").delete().eq("id", temporaryEventId);
      if (current) await supabase.from("events").update({ is_current: true }).eq("id", current.id);
    }
  }, 45000);
});
