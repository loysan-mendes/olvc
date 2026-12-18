-- Browser clients use published event data and their own staff session only.
-- Reporting and attendee management already go through authorized server routes.
revoke all on public.registration_days, public.registrations, public.check_ins,
  public.event_rule_versions, public.profiles from public, anon, authenticated;
grant select (version, rules) on public.event_rule_versions to anon, authenticated;
grant select (id, full_name, role, active, parish_id, shared_volunteer) on public.profiles to authenticated;
revoke execute on function public.set_updated_at(), public.guard_event_settings()
  from public, anon, authenticated;

-- The app cancels registrations, never hard-deletes them. Slot allocation and
-- clearing obsolete email delivery records still need their own DELETE grants.
revoke truncate, references, trigger on public.events, public.registrations,
  public.profiles, public.parishes, public.registration_days, public.check_ins,
  public.scan_attempts, public.audit_logs, public.pass_emails, public.event_rules,
  public.event_rule_versions, public.free_registration_places, public.rate_limit_buckets,
  public.recovery_challenges, public.registration_otp_proofs from public, anon, authenticated, service_role;
revoke delete on public.events, public.registrations, public.registration_days,
  public.profiles, public.parishes, public.check_ins, public.scan_attempts,
  public.audit_logs, public.event_rule_versions, public.event_rules from service_role;
revoke update on public.audit_logs, public.event_rule_versions, public.check_ins,
  public.scan_attempts, public.profiles, public.registrations from service_role;
grant update (active) on public.profiles to service_role;
grant update (qr_token_hash, qr_revoked_at) on public.registrations to service_role;

-- Read the caller from a PostgREST-verified JWT. Only return an active, live
-- staff session. This must not accept a user ID or role supplied by a client.
create schema olvc_private;
revoke all on schema olvc_private from public, anon, authenticated;
grant usage on schema olvc_private to authenticated;
create function olvc_private.staff_session() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', p.id, 'full_name', p.full_name, 'role', p.role, 'active', p.active,
    'parish_id', p.parish_id, 'shared_volunteer', p.shared_volunteer,
    'enrolled', m.enrolled,
    'needs_mfa', p.role = 'admin' and (
      not m.enrolled or (auth.jwt() ->> 'aal') is distinct from 'aal2'
    )
  )
  from public.profiles p
  join auth.sessions s on s.user_id = p.id and s.id = (auth.jwt() ->> 'session_id')::uuid
  cross join lateral (
    select exists(select 1 from auth.mfa_factors f where f.user_id = p.id
      and f.factor_type = 'totp' and f.status = 'verified') as enrolled
  ) m
  where p.id = auth.uid() and p.active and (s.not_after is null or s.not_after > now())
    and (p.role = 'admin' or (p.role = 'volunteer' and p.shared_volunteer)
      or (p.role = 'coordinator' and exists (
        select 1 from public.parishes where id = p.parish_id and active
      )));
$$;
revoke all on function olvc_private.staff_session() from public, anon;
grant execute on function olvc_private.staff_session() to authenticated;

create function public.get_staff_session() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select olvc_private.staff_session();
$$;
revoke all on function public.get_staff_session() from public, anon;
grant execute on function public.get_staff_session() to authenticated;

-- Allow the previous release to finish the rollout. After enrollment, even an
-- older deployment cannot read an admin profile using just a password.
drop policy profiles_read_self_or_admin on public.profiles;
create policy profiles_read_own_session on public.profiles for select to authenticated
using (id = (select auth.uid()) and (select
  (ctx ->> 'needs_mfa' = 'false' or ctx ->> 'enrolled' = 'false')
  from (select olvc_private.staff_session() as ctx) as staff));

create or replace function public.is_active_admin() returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(olvc_private.staff_session() @> '{"role":"admin","needs_mfa":false}'::jsonb, false);
$$;

-- Parish metadata is published read-only. Staff edits use admin_save_parish.
drop policy parishes_admin_manage on public.parishes;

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
  if v_actor is null or not coalesce((
    select ctx ->> 'role' = 'volunteer' or
      (ctx ->> 'role' = 'admin' and ctx ->> 'needs_mfa' = 'false')
    from (select olvc_private.staff_session() as ctx) as staff
  ), false) then return jsonb_build_object('status', 'unauthorized'); end if;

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
