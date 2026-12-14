alter table public.check_ins add column scan_request_id uuid;

create function public.check_in_attendee(p_qr_token_hash text, p_scanner_station text, p_scan_request_id uuid)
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

  select * into v_event from public.events where is_current;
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

revoke all on function public.check_in_attendee(text, text, uuid) from public, anon;
grant execute on function public.check_in_attendee(text, text, uuid) to authenticated;

-- Preserve the original RPC for clients deployed before scan request IDs.
create or replace function public.check_in_attendee(p_qr_token_hash text, p_scanner_station text default null)
returns jsonb language sql security invoker set search_path = '' as $$
  select public.check_in_attendee(p_qr_token_hash, p_scanner_station, null::uuid);
$$;
