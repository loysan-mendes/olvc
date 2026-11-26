-- Temporarily allow public registration without phone OTP and stop collecting
-- attendee email. Existing registrations and stored attendee data are preserved.

update public.events
set optional_fields = coalesce(optional_fields, '{}'::jsonb) || '{"email": false}'::jsonb
where is_current = true;

create or replace function public.register_attendee(
  p_full_name text, p_mobile_number text, p_email text, p_parish_name text,
  p_age integer, p_qr_token_hash text, p_admin_actor uuid default null,
  p_parish_id uuid default null, p_event_days date[] default null,
  p_assistance text default null, p_rules_version integer default null,
  p_duplicate_exception_reason text default null, p_otp_proof_hash text default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event public.events%rowtype;
  v_actor public.profiles%rowtype;
  v_count integer;
  v_sequence bigint;
  v_reg_id uuid;
  v_reg_number text;
  v_days date[];
  v_has_duplicate boolean;
begin
  select * into v_event from public.events where is_current = true for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if p_admin_actor is not null then
    select * into v_actor from public.profiles where id = p_admin_actor and active = true and role in ('admin', 'coordinator');
    if not found then return jsonb_build_object('status', 'unauthorized'); end if;
    if v_actor.role = 'coordinator' and (v_actor.parish_id is null or v_actor.parish_id <> p_parish_id) then
      return jsonb_build_object('status', 'unauthorized');
    end if;
  end if;
  if (not v_event.registration_open and p_admin_actor is null) or v_event.start_date is null or v_event.end_date is null then
    return jsonb_build_object('status', 'closed');
  end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 120
    or p_mobile_number !~ '^\+[1-9][0-9]{7,14}$'
    or p_qr_token_hash !~ '^[a-f0-9]{64}$'
    or p_parish_id is null
    or p_event_days is null or cardinality(p_event_days) < 1 or cardinality(p_event_days) > 3
    or p_rules_version is null or p_rules_version <> v_event.rules_version
    or not exists (select 1 from public.parishes where id = p_parish_id and active)
    or exists (select 1 from unnest(p_event_days) d where d < v_event.start_date or d > v_event.end_date)
    or exists (select 1 from unnest(p_event_days) d where d not in (v_event.start_date, v_event.start_date + 1, v_event.start_date + 2)) then
    return jsonb_build_object('status', 'invalid');
  end if;
  select exists (select 1 from public.registrations where mobile_number = p_mobile_number and status = 'confirmed') into v_has_duplicate;
  if v_has_duplicate and (p_admin_actor is null or nullif(btrim(p_duplicate_exception_reason), '') is null) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  if v_has_duplicate and v_actor.role not in ('admin', 'coordinator') then return jsonb_build_object('status', 'unauthorized'); end if;
  select count(*) into v_count from public.registrations where status = 'confirmed';
  if v_count >= v_event.capacity then return jsonb_build_object('status', 'full'); end if;
  v_sequence := v_event.registration_sequence + 1;
  update public.events set registration_sequence = v_sequence where id = v_event.id;
  v_reg_number := 'OLVC-' || extract(year from v_event.start_date)::integer::text || '-' || lpad(v_sequence::text, 6, '0');
  insert into public.registrations (
    registration_number, full_name, mobile_number, email, parish_name, parish_id, age,
    qr_token_hash, assistance_required, duplicate_mobile_override, duplicate_override_reason,
    duplicate_override_by, duplicate_override_at, accepted_rules_version, rules_accepted_at
  ) values (
    v_reg_number, btrim(p_full_name), p_mobile_number, null, nullif(p_parish_name, ''), p_parish_id, p_age,
    p_qr_token_hash, nullif(btrim(p_assistance), ''), v_has_duplicate, case when v_has_duplicate then btrim(p_duplicate_exception_reason) end,
    case when v_has_duplicate then p_admin_actor end, case when v_has_duplicate then now() end,
    p_rules_version, now()
  ) returning id into v_reg_id;
  select array_agg(distinct d order by d) into v_days from unnest(p_event_days) d;
  insert into public.registration_days (registration_id, event_date)
  select v_reg_id, d from unnest(v_days) d;
  if v_has_duplicate then
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (p_admin_actor, 'duplicate_mobile_override', 'registration', v_reg_id,
      jsonb_build_object('mobile_number', p_mobile_number, 'reason', btrim(p_duplicate_exception_reason), 'parish_id', p_parish_id));
  end if;
  return jsonb_build_object('status', 'created', 'id', v_reg_id, 'registration_number', v_reg_number);
exception when unique_violation then return jsonb_build_object('status', 'duplicate');
end;
$$;

revoke all on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) from public, anon, authenticated;
grant execute on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) to service_role;
