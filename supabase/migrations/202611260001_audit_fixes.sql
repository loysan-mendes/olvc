-- Fix OTP proof E.164 regex, exclude cancelled registrations from parish day/attendance
-- statistics, and require at least one rule when saving or publishing event rules.

do $$
declare
  v_constraint text;
begin
  for v_constraint in
    select conname
    from pg_constraint
    where conrelid = 'public.registration_otp_proofs'::regclass
      and contype = 'c'
      and pg_get_constraintdef(oid) like '%mobile_number%'
  loop
    execute format('alter table public.registration_otp_proofs drop constraint %I', v_constraint);
  end loop;
end;
$$;

alter table public.registration_otp_proofs
  add constraint registration_otp_proofs_mobile_number_check
  check (mobile_number ~ '^\+[1-9][0-9]{7,14}$');

create or replace function public.get_admin_parish_statistics()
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
  left join (
    select r.parish_id, count(*) selected_days
    from public.registration_days d
    join public.registrations r on r.id = d.registration_id
    where r.status = 'confirmed'
    group by r.parish_id
  ) d on d.parish_id = p.id
  left join (
    select r.parish_id, count(*) checkins
    from public.check_ins c
    join public.registrations r on r.id = c.registration_id
    where r.status = 'confirmed'
    group by r.parish_id
  ) c on c.parish_id = p.id
  left join (
    select x.parish_id, jsonb_agg(jsonb_build_object('date', x.event_date, 'selected', x.selected, 'checked_in', x.checked_in) order by x.event_date) days
    from (
      select coalesce(s.parish_id, a.parish_id) parish_id, coalesce(s.event_date, a.event_date) event_date,
        coalesce(s.selected, 0) selected, coalesce(a.checked_in, 0) checked_in
      from (
        select r.parish_id, d.event_date, count(*) selected
        from public.registration_days d
        join public.registrations r on r.id = d.registration_id
        where r.status = 'confirmed'
        group by r.parish_id, d.event_date
      ) s
      full join (
        select r.parish_id, c.event_date, count(*) checked_in
        from public.check_ins c
        join public.registrations r on r.id = c.registration_id
        where r.status = 'confirmed'
        group by r.parish_id, c.event_date
      ) a
        on a.parish_id = s.parish_id and a.event_date = s.event_date
    ) x group by x.parish_id
  ) ds on ds.parish_id = p.id
  order by p.parish_code
$$;
revoke all on function public.get_admin_parish_statistics() from public, anon, authenticated;
grant execute on function public.get_admin_parish_statistics() to service_role;

create or replace function public.admin_update_event_rules(p_actor_id uuid, p_rules jsonb, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_event public.events%rowtype; v_rule record; v_order integer := 0; v_version integer;
begin
  if not exists (select 1 from public.profiles where id = p_actor_id and role = 'admin' and active) then return jsonb_build_object('status', 'unauthorized'); end if;
  if jsonb_typeof(p_rules) <> 'array' or jsonb_array_length(p_rules) < 1 or jsonb_array_length(p_rules) > 40 then return jsonb_build_object('status', 'invalid'); end if;
  for v_rule in select value from jsonb_array_elements(p_rules) loop
    if char_length(btrim(v_rule.value #>> '{}')) not between 3 and 500 then return jsonb_build_object('status', 'invalid'); end if;
  end loop;
  select * into v_event from public.events where is_current for update;
  if not found then return jsonb_build_object('status', 'unavailable'); end if;
  delete from public.event_rules where true;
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
