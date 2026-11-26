create extension if not exists pgcrypto with schema extensions;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  church_name text not null default 'Our Lady of Visitation Church',
  event_name text not null default 'Special Spiritual Gathering',
  event_description text,
  visiting_priest_name text,
  visiting_priest_details text,
  venue text,
  start_date date,
  end_date date,
  timezone text not null default 'Asia/Kolkata',
  capacity integer not null default 2000 check (capacity between 1 and 2000),
  registration_open boolean not null default false,
  contact_email text,
  contact_phone text,
  logo_url text,
  optional_fields jsonb not null default '{"email":false,"parish_name":false,"age":false}'::jsonb,
  registration_sequence bigint not null default 0 check (registration_sequence >= 0),
  is_current boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint events_valid_dates check (
    (start_date is null and end_date is null) or
    (start_date is not null and end_date is not null and end_date - start_date = 2
      and extract(day from start_date) = 22 and extract(day from end_date) = 24
      and extract(month from start_date) = extract(month from end_date)
      and extract(year from start_date) = extract(year from end_date))
  ),
  constraint events_timezone_valid check (timezone <> '')
);
create unique index if not exists events_one_current on public.events (is_current) where is_current;

insert into public.events (id, church_name, event_name, event_description, start_date, end_date, registration_open, capacity)
values ('00000000-0000-4000-8000-000000000001', 'Our Lady of Visitation Church', 'Special Spiritual Gathering',
  'A three-day spiritual gathering with a visiting priest. Further event details will be shared by the parish.', null, null, false, 2000)
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  email text,
  role text not null default 'volunteer' check (role in ('admin', 'volunteer')),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.registrations (
  id uuid primary key default gen_random_uuid(),
  registration_number text not null unique,
  full_name text not null check (char_length(full_name) between 2 and 120),
  mobile_number text not null unique check (mobile_number ~ '^\+[1-9][0-9]{7,14}$'),
  email text,
  parish_name text,
  age integer check (age is null or age between 1 and 120),
  qr_token_hash text unique check (qr_token_hash is null or qr_token_hash ~ '^[a-f0-9]{64}$'),
  qr_revoked_at timestamptz,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  registered_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.check_ins (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete restrict,
  event_date date not null,
  checked_in_at timestamptz not null default now(),
  volunteer_id uuid not null references public.profiles(id) on delete restrict,
  scanner_station text,
  unique (registration_id, event_date)
);

create table if not exists public.scan_attempts (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid references public.registrations(id) on delete set null,
  volunteer_id uuid references public.profiles(id) on delete set null,
  event_date date,
  result text not null check (result in ('approved', 'duplicate', 'invalid', 'cancelled', 'revoked', 'outside_event', 'unauthorized')),
  scanner_station text,
  attempted_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  target_type text not null,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.rate_limit_buckets (
  key_hash text not null,
  bucket_start timestamptz not null,
  request_count integer not null default 0,
  primary key (key_hash, bucket_start)
);

create table if not exists public.recovery_challenges (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  otp_hash text not null check (otp_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  consumed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists recovery_challenges_expiry_idx on public.recovery_challenges (expires_at);

create index if not exists registrations_mobile_idx on public.registrations (mobile_number);
create index if not exists registrations_number_idx on public.registrations (registration_number);
create index if not exists registrations_qr_hash_idx on public.registrations (qr_token_hash);
create index if not exists registrations_status_idx on public.registrations (status);
create index if not exists check_ins_date_idx on public.check_ins (event_date);
create index if not exists check_ins_registration_idx on public.check_ins (registration_id);
create index if not exists scan_attempts_date_idx on public.scan_attempts (event_date, attempted_at desc);
create index if not exists audit_logs_created_idx on public.audit_logs (created_at desc);
create index if not exists rate_limit_buckets_expiry_idx on public.rate_limit_buckets (bucket_start);

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists events_set_updated_at on public.events;
create trigger events_set_updated_at before update on public.events for each row execute function public.set_updated_at();
drop trigger if exists registrations_set_updated_at on public.registrations;
create trigger registrations_set_updated_at before update on public.registrations for each row execute function public.set_updated_at();
drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at before update on public.profiles for each row execute function public.set_updated_at();

create or replace function public.is_active_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and active = true)
$$;

create or replace function public.get_public_event_summary()
returns table (
  id uuid, church_name text, event_name text, event_description text,
  visiting_priest_name text, visiting_priest_details text, venue text,
  start_date date, end_date date, timezone text, capacity integer,
  registration_open boolean, contact_email text, contact_phone text,
  logo_url text, optional_fields jsonb, total_registrations bigint, available_slots integer
)
language sql stable security definer set search_path = public as $$
  select e.id, e.church_name, e.event_name, e.event_description,
    e.visiting_priest_name, e.visiting_priest_details, e.venue,
    e.start_date, e.end_date, e.timezone, e.capacity, e.registration_open,
    e.contact_email, e.contact_phone, e.logo_url, e.optional_fields,
    count(r.id), greatest(e.capacity - count(r.id)::integer, 0)
  from public.events e
  left join public.registrations r on true
  where e.is_current = true
  group by e.id
  limit 1
$$;

create or replace function public.consume_rate_limit(p_key_hash text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_start timestamptz;
  v_count integer;
begin
  if p_key_hash !~ '^[a-f0-9]{64}$' or p_limit < 1 or p_window_seconds < 1 then return false; end if;
  if random() < 0.02 then
    delete from public.rate_limit_buckets where bucket_start < now() - interval '2 days';
    delete from public.recovery_challenges where expires_at < now() - interval '1 day';
  end if;
  v_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.rate_limit_buckets (key_hash, bucket_start, request_count)
  values (p_key_hash, v_start, 1)
  on conflict (key_hash, bucket_start) do update set request_count = public.rate_limit_buckets.request_count + 1
  returning request_count into v_count;
  return v_count <= p_limit;
end;
$$;

create or replace function public.register_attendee(
  p_full_name text, p_mobile_number text, p_email text, p_parish_name text,
  p_age integer, p_qr_token_hash text, p_admin_actor uuid default null
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_event public.events%rowtype;
  v_count integer;
  v_sequence bigint;
  v_reg_id uuid;
  v_reg_number text;
begin
  select * into v_event from public.events where is_current = true for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  if p_admin_actor is not null and not exists (
    select 1 from public.profiles where id = p_admin_actor and role = 'admin' and active = true
  ) then return jsonb_build_object('status', 'unauthorized'); end if;
  if (not v_event.registration_open and p_admin_actor is null) or v_event.start_date is null or v_event.end_date is null then
    return jsonb_build_object('status', 'closed');
  end if;
  if exists (select 1 from public.registrations where mobile_number = p_mobile_number) then
    return jsonb_build_object('status', 'duplicate');
  end if;
  select count(*) into v_count from public.registrations;
  if v_count >= v_event.capacity then return jsonb_build_object('status', 'full'); end if;
  if p_full_name is null or char_length(btrim(p_full_name)) not between 2 and 120
    or p_mobile_number !~ '^\+[1-9][0-9]{7,14}$'
    or p_qr_token_hash !~ '^[a-f0-9]{64}$' then
    return jsonb_build_object('status', 'invalid');
  end if;
  v_sequence := v_event.registration_sequence + 1;
  update public.events set registration_sequence = v_sequence where id = v_event.id;
  v_reg_number := 'OLVC-' || extract(year from v_event.start_date)::integer::text || '-' || lpad(v_sequence::text, 6, '0');
  insert into public.registrations (registration_number, full_name, mobile_number, email, parish_name, age, qr_token_hash)
  values (v_reg_number, btrim(p_full_name), p_mobile_number, nullif(p_email, ''), nullif(p_parish_name, ''), p_age, p_qr_token_hash)
  returning id into v_reg_id;
  return jsonb_build_object('status', 'created', 'id', v_reg_id, 'registration_number', v_reg_number);
exception
  when unique_violation then return jsonb_build_object('status', 'duplicate');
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
  ) then
    return jsonb_build_object('status', 'unauthorized');
  end if;
  select * into v_event from public.events where is_current = true;
  if not found or v_event.start_date is null then return jsonb_build_object('status', 'outside_event'); end if;
  v_today := (now() at time zone v_event.timezone)::date;
  if v_today < v_event.start_date or v_today > v_event.end_date then
    return jsonb_build_object('status', 'outside_event');
  end if;
  if p_qr_token_hash !~ '^[a-f0-9]{64}$' then return jsonb_build_object('status', 'invalid'); end if;
  select * into v_registration from public.registrations where qr_token_hash = p_qr_token_hash for update;
  if not found then
    insert into public.scan_attempts (volunteer_id, event_date, result, scanner_station)
      values (v_actor, v_today, 'invalid', left(p_scanner_station, 120));
    return jsonb_build_object('status', 'invalid');
  end if;
  if v_registration.status = 'cancelled' then v_result := 'cancelled';
  elsif v_registration.qr_revoked_at is not null or v_registration.qr_token_hash is null then v_result := 'revoked';
  else v_result := null;
  end if;
  if v_result is not null then
    insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station)
      values (v_registration.id, v_actor, v_today, v_result, left(p_scanner_station, 120));
    return jsonb_build_object('status', v_result, 'full_name', v_registration.full_name,
      'registration_number', v_registration.registration_number, 'event_date', v_today,
      'event_day', (v_today - v_event.start_date + 1));
  end if;
  select * into v_check from public.check_ins where registration_id = v_registration.id and event_date = v_today;
  if found then
    insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station)
      values (v_registration.id, v_actor, v_today, 'duplicate', left(p_scanner_station, 120));
    return jsonb_build_object('status', 'duplicate', 'full_name', v_registration.full_name,
      'registration_number', v_registration.registration_number, 'event_date', v_today,
      'event_day', (v_today - v_event.start_date + 1), 'checked_in_at', v_check.checked_in_at);
  end if;
  insert into public.check_ins (registration_id, event_date, volunteer_id, scanner_station)
  values (v_registration.id, v_today, v_actor, left(p_scanner_station, 120)) returning * into v_check;
  insert into public.scan_attempts (registration_id, volunteer_id, event_date, result, scanner_station)
    values (v_registration.id, v_actor, v_today, 'approved', left(p_scanner_station, 120));
  return jsonb_build_object('status', 'approved', 'full_name', v_registration.full_name,
    'registration_number', v_registration.registration_number, 'event_date', v_today,
    'event_day', (v_today - v_event.start_date + 1),
    'checked_in_at', v_check.checked_in_at);
exception
  when unique_violation then
    select * into v_check from public.check_ins where registration_id = v_registration.id and event_date = v_today;
    return jsonb_build_object('status', 'duplicate', 'full_name', v_registration.full_name,
      'registration_number', v_registration.registration_number, 'event_date', v_today,
      'event_day', (v_today - v_event.start_date + 1), 'checked_in_at', v_check.checked_in_at);
end;
$$;

create or replace function public.complete_ticket_recovery(p_challenge_id uuid, p_otp_hash text, p_new_token_hash text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_challenge public.recovery_challenges%rowtype;
  v_registration public.registrations%rowtype;
begin
  select * into v_challenge from public.recovery_challenges where id = p_challenge_id for update;
  if not found or v_challenge.consumed_at is not null or v_challenge.expires_at <= now() or v_challenge.attempts >= 5 then
    return jsonb_build_object('status', 'invalid');
  end if;
  if p_otp_hash !~ '^[a-f0-9]{64}$' or p_new_token_hash !~ '^[a-f0-9]{64}$' or v_challenge.otp_hash <> p_otp_hash then
    update public.recovery_challenges set attempts = least(attempts + 1, 5) where id = p_challenge_id;
    return jsonb_build_object('status', 'invalid');
  end if;
  select * into v_registration from public.registrations where id = v_challenge.registration_id for update;
  if not found or v_registration.status <> 'confirmed' or v_registration.qr_revoked_at is not null then
    update public.recovery_challenges set consumed_at = now() where id = p_challenge_id;
    return jsonb_build_object('status', 'invalid');
  end if;
  update public.registrations set qr_token_hash = p_new_token_hash where id = v_registration.id;
  update public.recovery_challenges set consumed_at = now() where id = p_challenge_id;
  return jsonb_build_object('status', 'recovered', 'registration_number', v_registration.registration_number);
exception
  when unique_violation then return jsonb_build_object('status', 'invalid');
end;
$$;

alter table public.events enable row level security;
alter table public.registrations enable row level security;
alter table public.check_ins enable row level security;
alter table public.scan_attempts enable row level security;
alter table public.profiles enable row level security;
alter table public.audit_logs enable row level security;
alter table public.rate_limit_buckets enable row level security;
alter table public.recovery_challenges enable row level security;

drop policy if exists profiles_read_self_or_admin on public.profiles;
create policy profiles_read_self_or_admin on public.profiles for select to authenticated
using (id = auth.uid() or public.is_active_admin());
drop policy if exists registrations_admin_read on public.registrations;
create policy registrations_admin_read on public.registrations for select to authenticated using (public.is_active_admin());
drop policy if exists checkins_admin_read on public.check_ins;
create policy checkins_admin_read on public.check_ins for select to authenticated using (public.is_active_admin());
drop policy if exists attempts_admin_read on public.scan_attempts;
create policy attempts_admin_read on public.scan_attempts for select to authenticated using (public.is_active_admin());
drop policy if exists audit_admin_read on public.audit_logs;
create policy audit_admin_read on public.audit_logs for select to authenticated using (public.is_active_admin());

revoke all on public.events, public.registrations, public.profiles, public.check_ins, public.scan_attempts, public.audit_logs, public.recovery_challenges, public.rate_limit_buckets from anon, authenticated;
revoke all on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
revoke all on function public.register_attendee(text, text, text, text, integer, text, uuid) from public, anon, authenticated;
grant execute on function public.register_attendee(text, text, text, text, integer, text, uuid) to service_role;
revoke all on function public.get_public_event_summary() from public;
grant execute on function public.get_public_event_summary() to anon, authenticated, service_role;
revoke all on function public.check_in_attendee(text, text) from public, anon;
grant execute on function public.check_in_attendee(text, text) to authenticated;
revoke all on function public.complete_ticket_recovery(uuid, text, text) from public, anon, authenticated;
grant execute on function public.complete_ticket_recovery(uuid, text, text) to service_role;

grant select on public.profiles to authenticated;
grant all on public.events, public.registrations, public.profiles, public.check_ins, public.scan_attempts, public.audit_logs, public.recovery_challenges, public.rate_limit_buckets to service_role;

