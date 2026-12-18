-- Allow the admin to move a three-day event while preserving each attendee's
-- selected day offsets. Historical check-ins remain tied to their real dates,
-- so an event with any recorded check-in cannot be rescheduled.
alter table public.events drop constraint if exists events_valid_dates;
alter table public.events add constraint events_valid_dates check (
  (start_date is null and end_date is null) or
  (start_date is not null and end_date is not null and end_date - start_date = 2)
);

create or replace function public.guard_event_settings()
returns trigger language plpgsql set search_path = '' as $$
declare
  day_index integer;
begin
  if not new.is_current then return new; end if;
  if new.capacity < (select count(*) from public.registrations where status = 'confirmed') then
    raise exception using errcode = 'OV001', message = 'Capacity below confirmed registrations';
  end if;
  if (new.start_date, new.end_date) is distinct from (old.start_date, old.end_date) then
    if exists (select 1 from public.check_ins) then
      raise exception using errcode = 'OV002', message = 'Event dates cannot change after check-ins have been recorded';
    end if;
    if exists (select 1 from public.registration_days) then
      if old.start_date is null or new.start_date is null then
        raise exception using errcode = 'OV002', message = 'Event dates cannot be cleared while registrations have selected days';
      end if;

      if exists (select 1 from public.registration_days where event_date not between old.start_date and old.end_date) then
        raise exception using errcode = 'OV005', message = 'Selected days outside the current event need review';
      end if;

      -- Move the leading edge first, so a shift of one or two days cannot
      -- collide with a selected day. Keep the original row IDs and timestamps.
      for day_index in 0..2 loop
        update public.registration_days
        set event_date = event_date + (new.start_date - old.start_date)
        where event_date = case when new.start_date > old.start_date
          then old.end_date - day_index else old.start_date + day_index end;
      end loop;
    end if;
  end if;
  return new;
end;
$$;

-- A scan must either finish before rescheduling, or see the new dates
-- and day selections together. This matches register_attendee's row lock.
create or replace function public.check_in_attendee(p_qr_token_hash text, p_scanner_station text, p_scan_request_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_actor uuid := auth.uid();
  v_registration public.registrations%rowtype;
  v_event public.events%rowtype;
  v_today date;
  v_check public.check_ins%rowtype;
  v_result text;
  v_replayed boolean := false;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles where id = v_actor and active and (role = 'admin' or shared_volunteer)
  ) then return jsonb_build_object('status', 'unauthorized'); end if;

  select * into v_event from public.events where is_current for share;
  if not found or v_event.start_date is null then return jsonb_build_object('status', 'outside_event'); end if;
  v_today := (now() at time zone v_event.timezone)::date;
  if v_today < v_event.start_date or v_today > v_event.end_date then return jsonb_build_object('status', 'outside_event'); end if;
  if p_qr_token_hash is null or p_qr_token_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status', 'invalid'); end if;

  select * into v_registration from public.registrations where qr_token_hash = p_qr_token_hash for update;
  if not found then
    insert into public.scan_attempts (volunteer_id, event_date, result, scanner_station)
    values (v_actor, v_today, 'invalid', left(p_scanner_station, 120));
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_registration.status = 'cancelled' then v_result := 'cancelled';
  elsif v_registration.qr_revoked_at is not null then v_result := 'revoked';
  elsif not exists (select 1 from public.registration_days where registration_id = v_registration.id and event_date = v_today) then v_result := 'not_selected';
  else v_result := null; end if;

  if v_result is null then
    insert into public.check_ins (registration_id, event_date, volunteer_id, scanner_station, scan_request_id)
    values (v_registration.id, v_today, v_actor, left(p_scanner_station, 120), p_scan_request_id)
    on conflict (registration_id, event_date) do nothing
    returning * into v_check;

    if found then
      v_result := 'approved';
    else
      select * into strict v_check from public.check_ins where registration_id = v_registration.id and event_date = v_today;
      v_replayed := p_scan_request_id is not null and v_check.scan_request_id is not distinct from p_scan_request_id and v_check.volunteer_id = v_actor;
      v_result := case when v_replayed then 'approved' else 'duplicate' end;
    end if;
  end if;

  if not v_replayed then
    insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station)
    values (v_registration.id, v_actor, v_today, v_result, left(p_scanner_station, 120));
  end if;

  return jsonb_build_object('status', v_result, 'full_name', v_registration.full_name,
    'registration_number', v_registration.registration_number, 'event_date', v_today,
    'event_day', (v_today - v_event.start_date + 1))
    || case when v_check.checked_in_at is not null then jsonb_build_object('checked_in_at', v_check.checked_in_at) else '{}'::jsonb end;
end;
$$;

-- Only signed-in staff and service workflows need the admin policy helper.
revoke execute on function public.is_active_admin() from public, anon;
grant execute on function public.is_active_admin() to authenticated, service_role;

-- Compare the displayed schedule under the same lock used to reserve a place.
-- Old pages can still have valid-looking dates when the two ranges overlap.
create function public.register_for_schedule(
  p_start_date date, p_mobile_number text, p_mobile_key text, p_full_name text,
  p_age integer, p_parish_id uuid, p_parish_name text, p_event_days date[],
  p_rules_version integer, p_qr_token_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  current_start date;
begin
  select start_date into current_start from public.events where is_current for share;
  if not found or current_start is null then return jsonb_build_object('status', 'closed'); end if;
  if p_start_date is distinct from current_start then
    return jsonb_build_object('status', 'dates_changed');
  end if;
  return public.register_public_attendee(
    p_mobile_number, p_mobile_key, p_full_name, p_age, p_parish_id, p_parish_name,
    p_event_days, p_rules_version, p_qr_token_hash
  );
end;
$$;
revoke all on function public.register_for_schedule(date,text,text,text,integer,uuid,text,date[],integer,text) from public, anon, authenticated;
grant execute on function public.register_for_schedule(date,text,text,text,integer,uuid,text,date[],integer,text) to service_role;
