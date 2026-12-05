alter table public.registrations add column family_member boolean not null default false;
drop index public.registrations_active_mobile_unique;
create unique index registrations_active_mobile_unique on public.registrations (mobile_number)
  where status = 'confirmed' and duplicate_mobile_override = false and family_member = false;

create function public.register_booking(
  p_mobile_number text, p_parish_name text, p_parish_id uuid,
  p_event_days date[], p_rules_version integer, p_attendees jsonb
)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_event public.events%rowtype;
  v_primary jsonb;
  v_result jsonb;
  v_existing text;
  v_size integer;
  v_sequence bigint;
begin
  if p_mobile_number is null or p_mobile_number !~ '^\+91[0-9]{10}$'
    or jsonb_typeof(p_attendees) is distinct from 'array' then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_size := jsonb_array_length(p_attendees);
  if v_size not between 1 and 4 or exists (
    select 1 from jsonb_to_recordset(p_attendees) as a(full_name text, age integer, qr_token_hash text)
    where a.full_name is null or char_length(btrim(a.full_name)) not between 2 and 120
      or a.age not between 1 and 120
      or a.qr_token_hash is null or a.qr_token_hash !~ '^[a-f0-9]{64}$'
  ) then
    return jsonb_build_object('status', 'invalid');
  end if;

  -- Share the lock used by individual registrations and event capacity updates.
  select * into v_event from public.events where is_current for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  v_primary := p_attendees -> 0;

  -- A retry holding the original recovery code supplies the same pass hashes.
  select registration_number into v_existing from public.registrations
  where mobile_number = p_mobile_number and qr_token_hash = v_primary ->> 'qr_token_hash';
  if found and v_size = (
    select count(*) from public.registrations r
    join jsonb_to_recordset(p_attendees) as a(qr_token_hash text) using (qr_token_hash)
    where r.mobile_number = p_mobile_number
  ) then
    return jsonb_build_object('status', 'created', 'registration_number', v_existing);
  end if;

  if v_size > 1 and v_size + (select count(*) from public.registrations where status = 'confirmed') > v_event.capacity then
    return jsonb_build_object('status', 'full');
  end if;

  v_result := public.register_attendee(
    v_primary ->> 'full_name', p_mobile_number, null, p_parish_name,
    (v_primary ->> 'age')::integer, v_primary ->> 'qr_token_hash',
    null, p_parish_id, p_event_days, null, p_rules_version
  );
  if v_result ->> 'status' <> 'created' or v_size = 1 then return v_result; end if;

  v_sequence := v_event.registration_sequence + v_size;
  update public.events set registration_sequence = v_sequence where id = v_event.id;

  with relatives as (
    insert into public.registrations (
      registration_number, full_name, mobile_number, parish_name, parish_id, age,
      qr_token_hash, accepted_rules_version, rules_accepted_at, family_member
    )
    select 'OLVC-' || extract(year from v_event.start_date)::integer::text || '-' ||
        lpad((v_event.registration_sequence + a.position)::text, 6, '0'),
      btrim(a.attendee ->> 'full_name'), p_mobile_number, nullif(p_parish_name, ''), p_parish_id,
      (a.attendee ->> 'age')::integer, a.attendee ->> 'qr_token_hash',
      p_rules_version, now(), true
    from jsonb_array_elements(p_attendees) with ordinality as a(attendee, position)
    where a.position > 1
    returning id
  )
  insert into public.registration_days (registration_id, event_date)
  select relatives.id, days.event_date from relatives
  cross join public.registration_days days
  where days.registration_id = (v_result ->> 'id')::uuid;

  return v_result;
exception when unique_violation then
  return jsonb_build_object('status', 'duplicate');
end;
$$;

revoke all on function public.register_booking(text, text, uuid, date[], integer, jsonb) from public, anon, authenticated;
grant execute on function public.register_booking(text, text, uuid, date[], integer, jsonb) to service_role;

create function public.reissue_registration_pass(p_registration_id uuid, p_actor_id uuid, p_new_token_hash text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_registration_number text;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  if p_new_token_hash is null or p_new_token_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;

  update public.registrations set qr_token_hash = p_new_token_hash
  where id = p_registration_id and status = 'confirmed' and qr_revoked_at is null
  returning registration_number into v_registration_number;
  if not found then return jsonb_build_object('status', 'inactive'); end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, 'reissue_qr', 'registration', p_registration_id,
    jsonb_build_object('registration_number', v_registration_number));
  return jsonb_build_object('status', 'reissued');
end;
$$;

revoke all on function public.reissue_registration_pass(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.reissue_registration_pass(uuid, uuid, text) to service_role;
