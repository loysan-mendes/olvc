-- Temporarily remove the administrator AAL2 requirement from app access and RLS.
-- Keeps the existing role and active-account checks in place.

create or replace function public.is_active_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid() and role = 'admin' and active = true
  )
$$;

-- Keep parish-day eligibility and scan auditing while allowing active admins
-- to check in attendees without an AAL2 session.
create or replace function public.check_in_attendee(p_qr_token_hash text, p_scanner_station text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_actor uuid := auth.uid();
  v_registration public.registrations%rowtype;
  v_event public.events%rowtype;
  v_today date;
  v_check public.check_ins%rowtype;
  v_result text;
begin
  if v_actor is null or not exists (
    select 1 from public.profiles where id = v_actor and active = true and role in ('admin', 'volunteer')
  ) then return jsonb_build_object('status', 'unauthorized'); end if;
  select * into v_event from public.events where is_current = true;
  if not found or v_event.start_date is null then return jsonb_build_object('status', 'outside_event'); end if;
  v_today := (now() at time zone v_event.timezone)::date;
  if v_today < v_event.start_date or v_today > v_event.end_date then return jsonb_build_object('status', 'outside_event'); end if;
  if p_qr_token_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_registration from public.registrations where qr_token_hash = p_qr_token_hash for update;
  if not found then
    insert into public.scan_attempts (volunteer_id, event_date, result, scanner_station) values (v_actor, v_today, 'invalid', left(p_scanner_station, 120));
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_registration.status = 'cancelled' then v_result := 'cancelled';
  elsif v_registration.qr_revoked_at is not null or v_registration.qr_token_hash is null then v_result := 'revoked';
  elsif not exists (select 1 from public.registration_days where registration_id = v_registration.id and event_date = v_today) then v_result := 'not_selected';
  else v_result := null; end if;
  if v_result is not null then
    insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station) values (v_registration.id, v_actor, v_today, v_result, left(p_scanner_station, 120));
    return jsonb_build_object('status', v_result, 'full_name', v_registration.full_name, 'registration_number', v_registration.registration_number, 'event_date', v_today,
      'event_day', (v_today - v_event.start_date + 1));
  end if;
  select * into v_check from public.check_ins where registration_id = v_registration.id and event_date = v_today;
  if found then
    insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station) values (v_registration.id, v_actor, v_today, 'duplicate', left(p_scanner_station, 120));
    return jsonb_build_object('status', 'duplicate', 'full_name', v_registration.full_name, 'registration_number', v_registration.registration_number,
      'event_date', v_today, 'event_day', (v_today - v_event.start_date + 1), 'checked_in_at', v_check.checked_in_at);
  end if;
  insert into public.check_ins (registration_id, event_date, volunteer_id, scanner_station) values (v_registration.id, v_today, v_actor, left(p_scanner_station, 120)) returning * into v_check;
  insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station) values (v_registration.id, v_actor, v_today, 'approved', left(p_scanner_station, 120));
  return jsonb_build_object('status', 'approved', 'full_name', v_registration.full_name, 'registration_number', v_registration.registration_number,
    'event_date', v_today, 'event_day', (v_today - v_event.start_date + 1), 'checked_in_at', v_check.checked_in_at);
exception when unique_violation then
  select * into v_check from public.check_ins where registration_id = v_registration.id and event_date = v_today;
  return jsonb_build_object('status', 'duplicate', 'full_name', v_registration.full_name, 'registration_number', v_registration.registration_number,
    'event_date', v_today, 'event_day', (v_today - v_event.start_date + 1), 'checked_in_at', v_check.checked_in_at);
end;
$$;

revoke all on function public.check_in_attendee(text, text) from public, anon;
grant execute on function public.check_in_attendee(text, text) to authenticated;
