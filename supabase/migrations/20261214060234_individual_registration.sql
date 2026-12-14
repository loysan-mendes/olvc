-- Keep all existing passes, including families already above the new limit.
-- A cancellation releases a place. Historical override flags confer no exemption.
create or replace function public.enforce_mobile_registration_limit()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'confirmed' and old.mobile_number = new.mobile_number then
    return new;
  end if;

  -- Use the same lock as register_attendee, including for direct staff writes.
  perform 1 from public.events where is_current for update;
  if not found then raise exception 'No current event'; end if;
  if (select count(*) from public.registrations
      where mobile_number = new.mobile_number and status = 'confirmed') >= 2 then
    raise exception 'Two active registrations already use this mobile number' using errcode = 'OV003';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_mobile_registration_limit() from public, anon, authenticated;
drop trigger if exists enforce_mobile_registration_limit on public.registrations;
create trigger enforce_mobile_registration_limit
before insert or update of status, mobile_number on public.registrations
for each row when (new.status = 'confirmed') execute function public.enforce_mobile_registration_limit();
drop index if exists public.registrations_active_mobile_unique;

-- Retain the RPC signature for older staff clients. Exception reasons cannot
-- bypass the new limit and both people now register as regular attendees.
create or replace function public.register_attendee(
  p_full_name text, p_mobile_number text, p_email text, p_parish_name text,
  p_age integer, p_qr_token_hash text, p_admin_actor uuid default null,
  p_parish_id uuid default null, p_event_days date[] default null,
  p_assistance text default null, p_rules_version integer default null,
  p_duplicate_exception_reason text default null, p_otp_proof_hash text default null
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_event public.events%rowtype;
  v_actor public.profiles%rowtype;
  v_count integer;
  v_sequence bigint;
  v_reg_id uuid;
  v_reg_number text;
  v_days date[];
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
    or p_mobile_number is null or p_mobile_number !~ '^\+[1-9][0-9]{7,14}$'
    or p_qr_token_hash is null or p_qr_token_hash !~ '^[a-f0-9]{64}$'
    or p_parish_id is null
    or p_event_days is null or cardinality(p_event_days) < 1 or cardinality(p_event_days) > 3
    or p_rules_version is null or p_rules_version <> v_event.rules_version
    or not exists (select 1 from public.parishes where id = p_parish_id and active)
    or exists (select 1 from unnest(p_event_days) d where d is null or d < v_event.start_date or d > v_event.end_date)
    or exists (select 1 from unnest(p_event_days) d where d not in (v_event.start_date, v_event.start_date + 1, v_event.start_date + 2)) then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- The event lock serializes retries, capacity checks and both registration paths.
  if p_admin_actor is null then
    select id, registration_number into v_reg_id, v_reg_number
    from public.registrations
    where qr_token_hash = p_qr_token_hash and mobile_number = p_mobile_number
      and status = 'confirmed' and qr_revoked_at is null;
    if found then
      return jsonb_build_object('status', 'created', 'id', v_reg_id, 'registration_number', v_reg_number);
    end if;
  end if;

  select count(*) into v_count from public.registrations where status = 'confirmed';
  if v_count >= v_event.capacity then return jsonb_build_object('status', 'full'); end if;
  v_sequence := v_event.registration_sequence + 1;
  update public.events set registration_sequence = v_sequence where id = v_event.id;
  v_reg_number := 'OLVC-' || extract(year from v_event.start_date)::integer::text || '-' || lpad(v_sequence::text, 6, '0');
  insert into public.registrations (
    registration_number, full_name, mobile_number, email, parish_name, parish_id, age,
    qr_token_hash, assistance_required, accepted_rules_version, rules_accepted_at
  ) values (
    v_reg_number, btrim(p_full_name), p_mobile_number, null, nullif(p_parish_name, ''), p_parish_id, p_age,
    p_qr_token_hash, nullif(btrim(p_assistance), ''), p_rules_version, now()
  ) returning id into v_reg_id;
  select array_agg(distinct d order by d) into v_days from unnest(p_event_days) d;
  insert into public.registration_days (registration_id, event_date)
  select v_reg_id, d from unnest(v_days) d;
  return jsonb_build_object('status', 'created', 'id', v_reg_id, 'registration_number', v_reg_number);
exception
  when sqlstate 'OV003' then return jsonb_build_object('status', 'mobile_limit');
  when unique_violation then return jsonb_build_object('status', 'duplicate');
end;
$$;

revoke all on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) from public, anon, authenticated;
grant execute on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) to service_role;

-- Reject old multi-person submissions as a unit, without registering just the first name.
create or replace function public.register_booking(
  p_mobile_number text, p_parish_name text, p_parish_id uuid,
  p_event_days date[], p_rules_version integer, p_attendees jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_attendee jsonb;
begin
  if p_mobile_number is null or p_mobile_number !~ '^\+91[0-9]{10}$'
    or jsonb_typeof(p_attendees) is distinct from 'array' then
    return jsonb_build_object('status', 'invalid');
  end if;
  if jsonb_array_length(p_attendees) <> 1 then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_attendee := p_attendees -> 0;
  return public.register_attendee(
    v_attendee ->> 'full_name', p_mobile_number, null, p_parish_name,
    (v_attendee ->> 'age')::integer, v_attendee ->> 'qr_token_hash',
    null, p_parish_id, p_event_days, null, p_rules_version
  );
end;
$$;

revoke all on function public.register_booking(text, text, uuid, date[], integer, jsonb) from public, anon, authenticated;
grant execute on function public.register_booking(text, text, uuid, date[], integer, jsonb) to service_role;
