-- Staff sign in with email and password. Retain the live session and role checks.
create or replace function olvc_private.staff_session() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'role', p.role, 'active', p.active,
    'parish_id', p.parish_id, 'shared_volunteer', p.shared_volunteer
  )
  from public.profiles p
  join auth.sessions s on s.user_id = p.id and s.id = (auth.jwt() ->> 'session_id')::uuid
  where p.id = auth.uid() and p.active and (s.not_after is null or s.not_after > now())
    and (p.role = 'admin' or (p.role = 'volunteer' and p.shared_volunteer)
      or (p.role = 'coordinator' and exists (
        select 1 from public.parishes where id = p.parish_id and active
      )));
$$;

alter policy profiles_read_own_session on public.profiles
using (id = (select auth.uid()) and (select olvc_private.staff_session()) is not null);

create or replace function public.is_active_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce((olvc_private.staff_session() ->> 'role') = 'admin', false);
$$;

-- Keep the scanner's day and duplicate checks, with the same session checks as the app.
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
  if v_actor is null or not coalesce(
    (olvc_private.staff_session() ->> 'role') in ('admin', 'volunteer'), false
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
