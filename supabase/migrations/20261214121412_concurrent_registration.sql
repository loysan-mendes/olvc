-- Reserve a different free row per registration instead of counting all
-- registrations and updating the same event row on every request.
lock table public.events, public.registrations in share row exclusive mode;

create sequence public.registration_numbers;
select setval('public.registration_numbers',
  greatest(coalesce((select max(registration_sequence) from public.events), 0),
           coalesce((select max(substring(registration_number from '^OLVC-[0-9]{4}-([0-9]+)$')::bigint)
                     from public.registrations), 0)) + 1, false);
revoke all on sequence public.registration_numbers from public, anon, authenticated;
grant usage on sequence public.registration_numbers to service_role;

create table public.free_registration_places (id bigint generated always as identity primary key);
alter table public.free_registration_places enable row level security;
revoke all on public.free_registration_places from public, anon, authenticated;
grant select, insert, update, delete on public.free_registration_places to service_role;

-- Admin capacity changes already lock the event exclusively. Registrations
-- take a shared lock, so this rebuild cannot race a claim or cancellation.
create function public.reset_registration_places() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  remaining integer;
begin
  if not new.is_current then return new; end if;
  if tg_op = 'UPDATE' and old.is_current and old.capacity = new.capacity then return new; end if;
  select new.capacity - count(*) into remaining from public.registrations where status = 'confirmed';
  if remaining < 0 then raise exception 'Capacity below confirmed registrations' using errcode = 'OV001'; end if;
  delete from public.free_registration_places;
  insert into public.free_registration_places select from generate_series(1, remaining) n;
  return new;
end;
$$;
revoke all on function public.reset_registration_places() from public, anon, authenticated;
create trigger reset_registration_places after insert or update of capacity, is_current on public.events
  for each row execute function public.reset_registration_places();

insert into public.free_registration_places
  select from public.events e
  cross join lateral generate_series(1, e.capacity - (select count(*) from public.registrations where status = 'confirmed')) n
  where e.is_current;

create function public.adjust_registration_places() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  place bigint;
begin
  if tg_op = 'UPDATE' and new.status = old.status then return null; end if;
  perform 1 from public.events where is_current for share;
  if not found then raise exception 'No current event'; end if;
  if tg_op <> 'DELETE' and new.status = 'confirmed' then
    select id into place from public.free_registration_places limit 1 for update skip locked;
    if not found then
      -- Wait for any last in-flight claims that might roll back.
      select id into place from public.free_registration_places limit 1 for update;
      if not found then raise exception 'Event full' using errcode = 'OV004'; end if;
    end if;
    delete from public.free_registration_places where id = place;
  elsif tg_op <> 'INSERT' and old.status = 'confirmed' then
    insert into public.free_registration_places default values;
  end if;
  return null;
end;
$$;
revoke all on function public.adjust_registration_places() from public, anon, authenticated;
create trigger adjust_registration_places after insert or update of status or delete on public.registrations
  for each row execute function public.adjust_registration_places();

create or replace function public.enforce_mobile_registration_limit()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'confirmed' and old.mobile_number = new.mobile_number then
    return new;
  end if;

  perform pg_advisory_xact_lock(hashtextextended(new.mobile_number, 0));
  if (select count(*) from public.registrations
      where mobile_number = new.mobile_number and status = 'confirmed') >= 2 then
    raise exception 'Two active registrations already use this mobile number' using errcode = 'OV003';
  end if;
  return new;
end;
$$;

revoke all on function public.enforce_mobile_registration_limit() from public, anon, authenticated;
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
  v_sequence bigint;
  v_reg_id uuid;
  v_reg_number text;
  v_days date[];
begin
  select * into v_event from public.events where is_current = true for share;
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
  -- Same-phone requests must see the first commit before looking for a retry.
  perform pg_advisory_xact_lock(hashtextextended(p_mobile_number, 0));
  if p_admin_actor is null then
    select id, registration_number into v_reg_id, v_reg_number
    from public.registrations
    where qr_token_hash = p_qr_token_hash and mobile_number = p_mobile_number
      and status = 'confirmed' and qr_revoked_at is null;
    if found then
      return jsonb_build_object('status', 'created', 'id', v_reg_id, 'registration_number', v_reg_number);
    end if;
  end if;

  v_sequence := nextval('public.registration_numbers');
  v_reg_number := 'OLVC-' || extract(year from v_event.start_date)::integer::text || '-' || lpad(v_sequence::text, greatest(length(v_sequence::text), 6), '0');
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
  when sqlstate 'OV004' then return jsonb_build_object('status', 'full');
  when sqlstate 'OV003' then return jsonb_build_object('status', 'mobile_limit');
  when unique_violation then return jsonb_build_object('status', 'duplicate');
end;
$$;

revoke all on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) from public, anon, authenticated;
grant execute on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) to service_role;

-- One database round trip after Turnstile. Resolve the official parish,
-- current rules and optional age here, inside the registration transaction.
create function public.register_public_attendee(
  p_mobile_number text, p_mobile_key text, p_full_name text, p_age integer,
  p_parish_id uuid, p_parish_name text, p_event_days date[], p_rules_version integer, p_qr_token_hash text
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  v_event public.events%rowtype;
  v_parish_name text;
begin
  if p_mobile_number !~ '^\+91[0-9]{10}$' or p_mobile_key is null then
    return jsonb_build_object('status', 'invalid');
  end if;
  if not public.consume_rate_limit(p_mobile_key, 8, 900) then
    return jsonb_build_object('status', 'rate_limit');
  end if;
  select * into v_event from public.events where is_current for share;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if p_rules_version is distinct from v_event.rules_version then
    return jsonb_build_object('status', 'rules_changed');
  end if;
  select parish_name into v_parish_name from public.parishes where id = p_parish_id and active;
  if not found then return jsonb_build_object('status', 'inactive_parish'); end if;
  if p_parish_id = '247d9931-7c98-49b2-9a27-fab6ee42289f' then
    v_parish_name := btrim(p_parish_name);
    if v_parish_name is null or length(v_parish_name) not between 2 and 120 or lower(v_parish_name) = 'other' then
      return jsonb_build_object('status', 'invalid');
    end if;
  end if;
  return public.register_attendee(
    p_full_name, p_mobile_number, null, v_parish_name,
    case when v_event.optional_fields ->> 'age' = 'true' then p_age end,
    p_qr_token_hash, null, p_parish_id, p_event_days, null, p_rules_version
  );
end;
$$;
revoke all on function public.register_public_attendee(text,text,text,integer,uuid,text,date[],integer,text) from public, anon, authenticated;
grant execute on function public.register_public_attendee(text,text,text,integer,uuid,text,date[],integer,text) to service_role;

-- A pass only needs the event details, selected dates and accepted guidelines.
-- Avoid recounting all registrations and separate lookups for each browser.
create function public.get_pass_details(p_hashes text[])
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'event', (select jsonb_build_object(
      'church_name', church_name, 'event_name', event_name, 'venue', venue,
      'start_date', start_date, 'end_date', end_date
    ) from public.events where is_current),
    'registrations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'full_name', r.full_name, 'registration_number', r.registration_number,
        'status', r.status, 'qr_revoked_at', r.qr_revoked_at, 'registered_at', r.registered_at,
        'parish_name', r.parish_name, 'accepted_rules_version', r.accepted_rules_version,
        'accepted_rules', v.rules, 'qr_token_hash', r.qr_token_hash,
        'event_days', coalesce((select jsonb_agg(d.event_date order by d.event_date)
          from public.registration_days d where d.registration_id = r.id), '[]'::jsonb)
      )) from public.registrations r
      left join public.event_rule_versions v on v.version = r.accepted_rules_version
      where r.qr_token_hash = any(p_hashes) and r.status = 'confirmed' and r.qr_revoked_at is null
    ), '[]'::jsonb)
  )
$$;
revoke all on function public.get_pass_details(text[]) from public, anon, authenticated;
grant execute on function public.get_pass_details(text[]) to service_role;
