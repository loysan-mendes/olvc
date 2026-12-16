-- Publish the updated attendee guidance while preserving previously accepted versions.
do $$
declare
  v_event public.events%rowtype;
  v_version integer;
  v_rules text[] := array[
    'Entry opens at 2:30 pm. The prayer service begins at 4:00 pm.',
    'Please present a valid QR pass at the entrance. Your pass guarantees entry only before 4:00 pm on the days you registered for.',
    'Seating is first come, first served. There are no advance reservations. Please follow the volunteers’ instructions.',
    'Your QR pass allows one entry per registered day. Re-entry is subject to the official policy.',
    'Please bring your own water, snacks, medicines, wheelchair (if needed) and other essentials.',
    'Please check this website for guideline updates and the programme schedule.',
    'The nearest railway station is Seawoods.',
    'Paid parking is available at Nexus Seawoods Mall, subject to availability and at the vehicle owner’s risk.',
    'Please use the designated drop-off point to avoid congestion. Only wheelchair users and people with mobility constraints may be dropped off at the entry gate.',
    'Please maintain discipline and follow the instructions of volunteers, security personnel and coordinators.'
  ];
  v_published text[];
  v_draft text[];
begin
  select * into v_event from public.events where is_current for update;
  if not found then raise exception 'No current event'; end if;

  select array_agg(item ->> 'text' order by position) into v_published
  from public.event_rule_versions v,
    jsonb_array_elements(v.rules) with ordinality as t(item, position)
  where v.version = v_event.rules_version;
  if v_published = v_rules then return; end if;

  select array_agg(rule_text order by display_order) into v_draft
  from public.event_rules where active;
  if v_draft is distinct from v_published and v_draft is distinct from v_rules then
    raise exception 'Review unpublished attendee guideline edits before replacing the draft';
  end if;

  update public.event_rules set active = false where active;
  insert into public.event_rules (rule_text, display_order)
    select rule, position from unnest(v_rules) with ordinality as t(rule, position);

  select coalesce(max(version), 0) + 1 into v_version from public.event_rule_versions;
  insert into public.event_rule_versions (version, rules)
    select v_version, jsonb_agg(jsonb_build_object('id', id, 'text', rule_text) order by display_order)
    from public.event_rules where active;
  update public.events set rules_version = v_version where id = v_event.id;
  insert into public.audit_logs (action, target_type, target_id, metadata)
    values ('publish_event_rules', 'event', v_event.id,
      jsonb_build_object('rules_version', v_version, 'rule_count', cardinality(v_rules), 'source', 'migration'));
end;
$$;
