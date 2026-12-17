-- Publish the requested essentials update as a new guideline version.
-- Previously accepted attendee guideline versions remain unchanged.
do $$
declare
  v_event public.events%rowtype;
  v_current_rules jsonb;
  v_current_texts text[];
  v_draft_texts text[];
  v_new_rules jsonb;
  v_version integer;
  v_essentials text := 'Please bring your own water, snacks, medicines, a wheelchair (if needed), a Bible, a notebook, and other essentials.';
begin
  select * into v_event from public.events where is_current for update;
  if not found then raise exception 'No current event'; end if;

  select rules into v_current_rules
  from public.event_rule_versions
  where version = v_event.rules_version;
  if v_current_rules is null or jsonb_typeof(v_current_rules) <> 'array'
     or jsonb_array_length(v_current_rules) < 5 then
    raise exception 'The published attendee guidelines are unavailable or incomplete';
  end if;

  select array_agg(item ->> 'text' order by position)
    into v_current_texts
  from jsonb_array_elements(v_current_rules) with ordinality as t(item, position);

  v_new_rules := jsonb_set(v_current_rules, '{4,text}', to_jsonb(v_essentials));
  if v_new_rules = v_current_rules then return; end if;

  select array_agg(rule_text order by display_order)
    into v_draft_texts
  from public.event_rules where active;
  if v_draft_texts is distinct from v_current_texts then
    raise exception 'Review unpublished attendee guideline edits before publishing this update';
  end if;

  update public.event_rules set active = false where active;
  insert into public.event_rules (rule_text, display_order)
    select item ->> 'text', position
    from jsonb_array_elements(v_new_rules) with ordinality as t(item, position);

  select coalesce(max(version), 0) + 1 into v_version
  from public.event_rule_versions;
  insert into public.event_rule_versions (version, rules)
    select v_version,
      jsonb_agg(jsonb_build_object('id', id, 'text', rule_text) order by display_order)
    from public.event_rules where active;

  update public.events set rules_version = v_version where id = v_event.id;
  insert into public.audit_logs (action, target_type, target_id, metadata)
    values ('publish_event_rules', 'event', v_event.id,
      jsonb_build_object('rules_version', v_version, 'rule_count', cardinality(v_current_texts), 'source', 'migration'));
end;
$$;
