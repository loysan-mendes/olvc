-- A second person can share a phone. Changes in spacing or case alone
-- do not create another attendee. Cancelling releases the name and number.
-- register_attendee maps unique_violation to duplicate, after checking retries.
create unique index registrations_confirmed_mobile_name
  on public.registrations (mobile_number, lower(btrim(regexp_replace(full_name, '[[:space:]]+', ' ', 'g'))))
  where status = 'confirmed';

create or replace function public.cancel_registration(p_registration_id uuid, p_actor_id uuid, p_reason text, p_confirm_checked_in boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_registration public.registrations%rowtype; v_checkins integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then return jsonb_build_object('status', 'unauthorized'); end if;
  select * into v_registration from public.registrations where id = p_registration_id for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_registration.status = 'cancelled' then return jsonb_build_object('status', 'cancelled'); end if;
  select count(*) into v_checkins from public.check_ins where registration_id = p_registration_id;
  if v_checkins > 0 and not p_confirm_checked_in then return jsonb_build_object('status', 'checkins_require_confirmation', 'checkins', v_checkins); end if;
  if nullif(btrim(p_reason), '') is null then return jsonb_build_object('status', 'reason_required'); end if;
  update public.registrations set status = 'cancelled', qr_revoked_at = coalesce(qr_revoked_at, now()), cancellation_reason = btrim(p_reason),
    cancelled_by = p_actor_id, cancelled_at = now() where id = p_registration_id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, 'cancel_registration', 'registration', p_registration_id,
    jsonb_build_object('reason', btrim(p_reason), 'checkins', v_checkins));
  return jsonb_build_object('status', 'cancelled', 'checkins', v_checkins);
end;
$$;
