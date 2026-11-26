-- Parish registration, selectable event days, versioned rules, coordinator access,
-- duplicate exceptions, and auditable cancellation. Existing registrations stay intact.

create sequence if not exists public.parish_code_sequence start 1;

create table if not exists public.parishes (
  id uuid primary key default gen_random_uuid(),
  parish_code text not null unique default ('OLVC-PAR-' || lpad(nextval('public.parish_code_sequence')::text, 3, '0')),
  parish_name text not null check (char_length(btrim(parish_name)) between 2 and 160),
  coordinator_name text,
  coordinator_mobile text,
  coordinator_user_id uuid references auth.users(id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists parishes_one_coordinator on public.parishes (coordinator_user_id) where coordinator_user_id is not null;

alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check check (role in ('admin', 'volunteer', 'coordinator'));
alter table public.profiles add column if not exists parish_id uuid references public.parishes(id) on delete set null;
alter table public.registrations add column if not exists parish_id uuid references public.parishes(id) on delete set null;
alter table public.registrations add column if not exists assistance_required text;
alter table public.registrations add column if not exists duplicate_mobile_override boolean not null default false;
alter table public.registrations add column if not exists duplicate_override_reason text;
alter table public.registrations add column if not exists duplicate_override_by uuid;
alter table public.registrations add column if not exists duplicate_override_at timestamptz;
alter table public.registrations add column if not exists cancellation_reason text;
alter table public.registrations add column if not exists cancelled_by uuid;
alter table public.registrations add column if not exists cancelled_at timestamptz;
alter table public.registrations add column if not exists accepted_rules_version integer;
alter table public.registrations add column if not exists rules_accepted_at timestamptz;
alter table public.registrations drop constraint if exists registrations_duplicate_override_fields_check;
alter table public.registrations add constraint registrations_duplicate_override_fields_check check (
  (duplicate_mobile_override = false and duplicate_override_reason is null and duplicate_override_by is null and duplicate_override_at is null)
  or (duplicate_mobile_override = true and nullif(btrim(duplicate_override_reason), '') is not null and duplicate_override_by is not null and duplicate_override_at is not null)
);

-- Replace the original unconditional mobile unique constraint with one that
-- releases capacity and mobile numbers on cancellation. Explicitly excepted
-- family registrations are separately marked and audited.
alter table public.registrations drop constraint if exists registrations_mobile_number_key;
create unique index if not exists registrations_active_mobile_unique
  on public.registrations (mobile_number)
  where status = 'confirmed' and duplicate_mobile_override = false;
create index if not exists registrations_parish_idx on public.registrations (parish_id, status);
create index if not exists registrations_assistance_idx on public.registrations (status) where assistance_required is not null;
create index if not exists parishes_active_name_idx on public.parishes (active, parish_name);
create index if not exists profiles_parish_idx on public.profiles (parish_id) where role = 'coordinator';

create table if not exists public.registration_days (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  event_date date not null,
  created_at timestamptz not null default now(),
  unique (registration_id, event_date)
);
create index if not exists registration_days_date_idx on public.registration_days (event_date, registration_id);
create table if not exists public.registration_otp_proofs (
  proof_hash text primary key check (proof_hash ~ '^[a-f0-9]{64}$'),
  mobile_number text not null check (mobile_number ~ '^\\+[1-9][0-9]{7,14}$'),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists registration_otp_proofs_expiry_idx on public.registration_otp_proofs (expires_at);

alter table public.events add column if not exists rules_version integer not null default 1;
create table if not exists public.event_rules (
  id uuid primary key default gen_random_uuid(),
  rule_text text not null check (char_length(btrim(rule_text)) between 3 and 500),
  display_order integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.event_rule_versions (
  version integer primary key check (version > 0),
  rules jsonb not null check (jsonb_typeof(rules) = 'array'),
  published_by uuid references public.profiles(id) on delete set null,
  published_at timestamptz not null default now()
);

insert into public.event_rules (rule_text, display_order) values
  ('Attendees must bring their own drinking water.', 1),
  ('Attendees must follow instructions from event volunteers and coordinators.', 2),
  ('Attendees must maintain discipline and cleanliness.', 3),
  ('Attendees must present their QR pass at entry.', 4),
  ('Attendees must follow the official exit and re-entry policy.', 5)
on conflict do nothing;
insert into public.event_rule_versions (version, rules)
select 1, coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', rule_text) order by display_order), '[]'::jsonb)
from public.event_rules where active
on conflict (version) do nothing;

-- Existing guests keep their original records and remain eligible on all three
-- currently configured event days until new day preferences are collected.
insert into public.registration_days (registration_id, event_date)
select r.id, e.start_date + offset_days
from public.registrations r
cross join public.events e
cross join generate_series(0, 2) as offset_days
where e.is_current and e.start_date is not null
on conflict (registration_id, event_date) do nothing;

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin new.updated_at := now(); return new; end;
$$;
drop trigger if exists parishes_set_updated_at on public.parishes;
create trigger parishes_set_updated_at before update on public.parishes for each row execute function public.set_updated_at();
drop trigger if exists event_rules_set_updated_at on public.event_rules;
create trigger event_rules_set_updated_at before update on public.event_rules for each row execute function public.set_updated_at();

drop function if exists public.get_public_event_summary();
create function public.get_public_event_summary()
returns table (
  id uuid, church_name text, event_name text, event_description text,
  visiting_priest_name text, visiting_priest_details text, venue text,
  start_date date, end_date date, timezone text, capacity integer,
  registration_open boolean, contact_email text, contact_phone text,
  logo_url text, optional_fields jsonb, total_registrations bigint, available_slots integer,
  rules_version integer
)
language sql stable security definer set search_path = public as $$
  select e.id, e.church_name, e.event_name, e.event_description,
    e.visiting_priest_name, e.visiting_priest_details, e.venue,
    e.start_date, e.end_date, e.timezone, e.capacity, e.registration_open,
    e.contact_email, e.contact_phone, e.logo_url, e.optional_fields,
    count(r.id), greatest(e.capacity - count(r.id)::integer, 0), e.rules_version
  from public.events e
  left join public.registrations r on r.status = 'confirmed'
  where e.is_current = true
  group by e.id
  limit 1
$$;

drop function if exists public.register_attendee(text, text, text, text, integer, text, uuid);
drop function if exists public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, boolean);
create function public.register_attendee(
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
  v_otp public.registration_otp_proofs%rowtype;
begin
  select * into v_event from public.events where is_current = true for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if p_admin_actor is not null then
    select * into v_actor from public.profiles where id = p_admin_actor and active = true and role in ('admin', 'coordinator');
    if not found then return jsonb_build_object('status', 'unauthorized'); end if;
    if v_actor.role = 'coordinator' and (v_actor.parish_id is null or v_actor.parish_id <> p_parish_id) then
      return jsonb_build_object('status', 'unauthorized');
    end if;
  else
    select * into v_otp from public.registration_otp_proofs where proof_hash = p_otp_proof_hash and mobile_number = p_mobile_number
      and consumed_at is null and expires_at > now() for update;
    if not found then return jsonb_build_object('status', 'otp_required'); end if;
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
  if p_admin_actor is null then update public.registration_otp_proofs set consumed_at = now() where proof_hash = v_otp.proof_hash; end if;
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
    v_reg_number, btrim(p_full_name), p_mobile_number, nullif(p_email, ''), nullif(p_parish_name, ''), p_parish_id, p_age,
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
  if exists (select 1 from public.profiles where id = v_actor and role = 'admin')
    and coalesce(auth.jwt() ->> 'aal', 'aal1') <> 'aal2' then return jsonb_build_object('status', 'unauthorized'); end if;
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

alter table public.scan_attempts drop constraint if exists scan_attempts_result_check;
alter table public.scan_attempts add constraint scan_attempts_result_check check (result in ('approved', 'duplicate', 'invalid', 'cancelled', 'revoked', 'outside_event', 'unauthorized', 'not_selected'));

create or replace function public.cancel_registration(p_registration_id uuid, p_actor_id uuid, p_reason text, p_confirm_checked_in boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_registration public.registrations%rowtype; v_checkins integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then return jsonb_build_object('status', 'unauthorized'); end if;
  select * into v_registration from public.registrations where id = p_registration_id for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if v_registration.status = 'cancelled' then return jsonb_build_object('status', 'cancelled'); end if;
  select count(*) into v_checkins from public.check_ins where registration_id = p_registration_id;
  if v_checkins > 0 and not p_confirm_checked_in then return jsonb_build_object('status', 'checkins_require_confirmation'); end if;
  if nullif(btrim(p_reason), '') is null then return jsonb_build_object('status', 'reason_required'); end if;
  update public.registrations set status = 'cancelled', qr_revoked_at = coalesce(qr_revoked_at, now()), cancellation_reason = btrim(p_reason),
    cancelled_by = p_actor_id, cancelled_at = now() where id = p_registration_id;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, 'cancel_registration', 'registration', p_registration_id,
    jsonb_build_object('reason', btrim(p_reason), 'checkins', v_checkins));
  return jsonb_build_object('status', 'cancelled', 'checkins', v_checkins);
end;
$$;

create or replace function public.is_active_coordinator()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p join public.parishes parish on parish.id = p.parish_id
    where p.id = auth.uid() and p.role = 'coordinator' and p.active and parish.active)
$$;

alter table public.parishes enable row level security;
alter table public.registration_days enable row level security;
alter table public.event_rules enable row level security;
alter table public.event_rule_versions enable row level security;
alter table public.registration_otp_proofs enable row level security;
drop policy if exists parishes_public_active_read on public.parishes;
create policy parishes_public_active_read on public.parishes for select to anon, authenticated using (active);
drop policy if exists parishes_admin_manage on public.parishes;
create policy parishes_admin_manage on public.parishes for all to authenticated using (public.is_active_admin()) with check (public.is_active_admin());
drop policy if exists registrations_coordinator_read on public.registrations;
create policy registrations_coordinator_read on public.registrations for select to authenticated
using (public.is_active_coordinator() and parish_id = (select parish_id from public.profiles where id = auth.uid()));
drop policy if exists registrations_admin_read on public.registrations;
create policy registrations_admin_read on public.registrations for select to authenticated using (public.is_active_admin());
drop policy if exists checkins_coordinator_read on public.check_ins;
create policy checkins_coordinator_read on public.check_ins for select to authenticated using (
  public.is_active_coordinator() and exists (select 1 from public.registrations r join public.profiles p on p.parish_id = r.parish_id
    where r.id = registration_id and p.id = auth.uid()));
drop policy if exists registration_days_coordinator_read on public.registration_days;
create policy registration_days_coordinator_read on public.registration_days for select to authenticated using (
  public.is_active_coordinator() and exists (select 1 from public.registrations r join public.profiles p on p.parish_id = r.parish_id
    where r.id = registration_id and p.id = auth.uid() and p.role = 'coordinator' and p.active));
drop policy if exists registration_days_admin_read on public.registration_days;
create policy registration_days_admin_read on public.registration_days for select to authenticated using (public.is_active_admin());
drop policy if exists event_rules_public_read on public.event_rule_versions;
create policy event_rules_public_read on public.event_rule_versions for select to anon, authenticated using (true);

grant select on public.parishes to anon, authenticated;
grant select on public.registrations, public.check_ins, public.registration_days to authenticated;
revoke all on public.registration_otp_proofs from anon, authenticated;
grant select on public.event_rule_versions to anon, authenticated;
revoke all on public.event_rules from anon, authenticated;
revoke all on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) from public, anon, authenticated;
grant execute on function public.register_attendee(text, text, text, text, integer, text, uuid, uuid, date[], text, integer, text, text) to service_role;
revoke all on function public.cancel_registration(uuid, uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.cancel_registration(uuid, uuid, text, boolean) to service_role;
revoke all on function public.get_public_event_summary() from public;
grant execute on function public.get_public_event_summary() to anon, authenticated, service_role;
revoke all on function public.is_active_coordinator() from public, anon;
grant execute on function public.is_active_coordinator() to authenticated, service_role;

create unique index if not exists profiles_one_coordinator_parish on public.profiles (parish_id)
  where role = 'coordinator' and parish_id is not null;

create or replace function public.admin_save_parish(
  p_actor_id uuid, p_parish_id uuid, p_parish_name text,
  p_coordinator_user_id uuid, p_coordinator_name text, p_coordinator_mobile text, p_active boolean
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_parish public.parishes%rowtype; v_old_coordinator uuid;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then return jsonb_build_object('status', 'unauthorized'); end if;
  if p_parish_name is null or char_length(btrim(p_parish_name)) not between 2 and 160 then return jsonb_build_object('status', 'invalid'); end if;
  if p_parish_id is null then
    insert into public.parishes (parish_name, coordinator_name, coordinator_mobile, coordinator_user_id, active)
    values (btrim(p_parish_name), nullif(btrim(p_coordinator_name), ''), nullif(btrim(p_coordinator_mobile), ''), p_coordinator_user_id, p_active)
    returning * into v_parish;
  else
    select * into v_parish from public.parishes where id = p_parish_id for update;
    if not found then return jsonb_build_object('status', 'not_found'); end if;
    v_old_coordinator := v_parish.coordinator_user_id;
    update public.parishes set parish_name = btrim(p_parish_name), coordinator_name = nullif(btrim(p_coordinator_name), ''),
      coordinator_mobile = nullif(btrim(p_coordinator_mobile), ''), coordinator_user_id = p_coordinator_user_id, active = p_active
      where id = p_parish_id returning * into v_parish;
  end if;
  if v_old_coordinator is not null and v_old_coordinator is distinct from p_coordinator_user_id then
    update public.profiles set role = 'volunteer', parish_id = null where id = v_old_coordinator and role = 'coordinator';
  end if;
  if p_coordinator_user_id is not null then
    if not exists (select 1 from public.profiles where id = p_coordinator_user_id and active and role in ('volunteer', 'coordinator')) then
      raise exception 'Coordinator must have an active volunteer profile';
    end if;
    update public.profiles set role = 'volunteer', parish_id = null
      where parish_id = v_parish.id and role = 'coordinator' and id <> p_coordinator_user_id;
    update public.profiles set role = 'coordinator', parish_id = v_parish.id where id = p_coordinator_user_id;
  end if;
  update public.registrations set parish_id = v_parish.id
    where parish_id is null and lower(btrim(coalesce(parish_name, ''))) = lower(v_parish.parish_name);
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, case when p_parish_id is null then 'create_parish' else 'update_parish' end, 'parish', v_parish.id,
    jsonb_build_object('parish_code', v_parish.parish_code, 'parish_name', v_parish.parish_name, 'coordinator_user_id', p_coordinator_user_id, 'active', p_active));
  return jsonb_build_object('status', 'saved', 'parish', to_jsonb(v_parish));
exception when unique_violation then return jsonb_build_object('status', 'coordinator_already_assigned');
end;
$$;
revoke all on function public.admin_save_parish(uuid, uuid, text, uuid, text, text, boolean) from public, anon, authenticated;
grant execute on function public.admin_save_parish(uuid, uuid, text, uuid, text, text, boolean) to service_role;

create or replace function public.admin_update_event_rules(p_actor_id uuid, p_rules jsonb, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_event public.events%rowtype; v_rule record; v_order integer := 0; v_version integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then return jsonb_build_object('status', 'unauthorized'); end if;
  if jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) > 40 then return jsonb_build_object('status', 'invalid'); end if;
  for v_rule in select value from jsonb_array_elements(p_rules) loop
    if char_length(btrim(v_rule.value #>> '{}')) not between 3 and 500 then return jsonb_build_object('status', 'invalid'); end if;
  end loop;
  select * into v_event from public.events where is_current for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  delete from public.event_rules;
  for v_rule in select value from jsonb_array_elements_text(p_rules) with ordinality as item(value, ord) order by ord loop
    v_order := v_order + 1;
    insert into public.event_rules (rule_text, display_order) values (btrim(v_rule.value), v_order);
  end loop;
  v_version := v_event.rules_version;
  if p_publish then
    v_version := v_version + 1;
    update public.events set rules_version = v_version where id = v_event.id;
    insert into public.event_rule_versions (version, rules, published_by)
    select v_version, coalesce(jsonb_agg(jsonb_build_object('id', id, 'text', rule_text) order by display_order), '[]'::jsonb), p_actor_id
    from public.event_rules where active;
  end if;
  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (p_actor_id, case when p_publish then 'publish_event_rules' else 'update_event_rules_draft' end, 'event', v_event.id,
    jsonb_build_object('rules_version', v_version, 'rule_count', v_order));
  return jsonb_build_object('status', 'saved', 'rules_version', v_version, 'published', p_publish);
end;
$$;
revoke all on function public.admin_update_event_rules(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.admin_update_event_rules(uuid, jsonb, boolean) to service_role;

drop function if exists public.get_admin_parish_statistics();
create function public.get_admin_parish_statistics()
returns table (
  parish_id uuid, parish_code text, parish_name text, active boolean,
  total_registrations bigint, confirmed_registrations bigint, cancelled_registrations bigint,
  selected_days bigint, checkins bigint, duplicate_exceptions bigint, assistance_requests bigint, daily_statistics jsonb
)
language sql stable security definer set search_path = public as $$
  select p.id, p.parish_code, p.parish_name, p.active,
    coalesce(r.total_registrations, 0), coalesce(r.confirmed_registrations, 0), coalesce(r.cancelled_registrations, 0),
    coalesce(d.selected_days, 0), coalesce(c.checkins, 0), coalesce(r.duplicate_exceptions, 0), coalesce(r.assistance_requests, 0), coalesce(ds.days, '[]'::jsonb)
  from public.parishes p
  left join (
    select parish_id, count(*) total_registrations, count(*) filter (where status = 'confirmed') confirmed_registrations,
      count(*) filter (where status = 'cancelled') cancelled_registrations,
      count(*) filter (where duplicate_mobile_override) duplicate_exceptions,
      count(*) filter (where assistance_required is not null) assistance_requests
    from public.registrations group by parish_id
  ) r on r.parish_id = p.id
  left join (select r.parish_id, count(*) selected_days from public.registration_days d join public.registrations r on r.id = d.registration_id group by r.parish_id) d on d.parish_id = p.id
  left join (select r.parish_id, count(*) checkins from public.check_ins c join public.registrations r on r.id = c.registration_id group by r.parish_id) c on c.parish_id = p.id
  left join (
    select x.parish_id, jsonb_agg(jsonb_build_object('date', x.event_date, 'selected', x.selected, 'checked_in', x.checked_in) order by x.event_date) days
    from (
      select coalesce(s.parish_id, a.parish_id) parish_id, coalesce(s.event_date, a.event_date) event_date,
        coalesce(s.selected, 0) selected, coalesce(a.checked_in, 0) checked_in
      from (select r.parish_id, d.event_date, count(*) selected from public.registration_days d join public.registrations r on r.id = d.registration_id group by r.parish_id, d.event_date) s
      full join (select r.parish_id, c.event_date, count(*) checked_in from public.check_ins c join public.registrations r on r.id = c.registration_id group by r.parish_id, c.event_date) a
        on a.parish_id = s.parish_id and a.event_date = s.event_date
    ) x group by x.parish_id
  ) ds on ds.parish_id = p.id
  order by p.parish_code
$$;
revoke all on function public.get_admin_parish_statistics() from public, anon, authenticated;
grant execute on function public.get_admin_parish_statistics() to service_role;
grant all on public.parishes, public.registration_days, public.event_rules, public.event_rule_versions, public.registration_otp_proofs to service_role;
grant usage, select on sequence public.parish_code_sequence to service_role;
