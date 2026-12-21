-- Conditional edits and archives compare the editor's original detail under the same lock as the write.
create function public.task_template_assert_unchanged(p_before jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id(); v_id uuid; v_current jsonb; v_expected jsonb;
begin
  perform public.assert_not_light();
  if v_org is null or auth.uid() is null or not public.is_active_member()
     or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an administrator can edit task templates' using errcode = '42501';
  end if;
  begin v_id := (p_before->>'id')::uuid;
  exception when others then raise exception 'TTPL_CONFLICT: invalid original template' using errcode = '40001'; end;
  perform 1 from public.task_templates t where t.id = v_id and t.org_id = v_org for update;
  if not found then raise exception 'TTPL_TEMPLATE: this template does not exist' using errcode = '22023'; end if;
  -- The parent lock serializes the existing whole-template writer and prevents concurrent FK inserts.
  perform 1 from public.task_template_items i where i.template_id = v_id order by i.id for update;
  perform 1 from public.task_template_item_dependencies d join public.task_template_items i on i.id = d.item_id
    where i.template_id = v_id order by d.item_id, d.depends_on_item_id for update of d;
  select jsonb_build_object('id', t.id, 'name', t.name, 'recordType', t.record_type,
    'autoEvent', t.auto_event, 'archivedAt', t.archived_at, 'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('key', i.id, 'parentKey', i.parent_item_id, 'name', i.name,
        'description', i.description,
        'owner', case i.owner_kind when 'field' then jsonb_build_object('kind','field','field',i.owner_field)
          when 'job_role' then jsonb_build_object('kind','job_role','jobRole',i.owner_job_role) else '{"kind":"none"}'::jsonb end,
        'timing', case when i.anchor is null then 'null'::jsonb else jsonb_build_object('anchor',i.anchor,'startOffsetDays',i.start_offset_days,'durationDays',i.duration_days) end,
        'dependsOn', (select coalesce(jsonb_agg(d.depends_on_item_id order by d.depends_on_item_id), '[]'::jsonb)
          from public.task_template_item_dependencies d where d.item_id = i.id)) order by i.position, i.id)
      from public.task_template_items i where i.template_id = t.id), '[]'::jsonb))
    into v_current from public.task_templates t where t.id = v_id and t.org_id = v_org;
  begin
    select jsonb_set(jsonb_set(p_before, '{archivedAt}', coalesce(to_jsonb((p_before->>'archivedAt')::timestamptz), 'null'::jsonb)), '{tasks}',
      coalesce((select jsonb_agg(jsonb_set(e.task, '{dependsOn}',
        coalesce((select jsonb_agg(dep order by dep) from jsonb_array_elements(e.task->'dependsOn') dep), '[]'::jsonb)) order by e.ord)
        from jsonb_array_elements(p_before->'tasks') with ordinality e(task, ord)), '[]'::jsonb)) into v_expected;
  exception when others then raise exception 'TTPL_CONFLICT: invalid original template' using errcode = '40001'; end;
  if v_current is distinct from v_expected then
    raise exception 'TTPL_CONFLICT: the template has changed' using errcode = '40001';
  end if;
  return v_id;
end $$;
revoke all on function public.task_template_assert_unchanged(jsonb) from public, anon, authenticated, service_role;

create function public.set_task_template_if_unchanged(p_before jsonb, p_payload jsonb) returns uuid
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  perform public.assert_not_light();
  v_id := public.task_template_assert_unchanged(p_before);
  return public.set_task_template(v_id, p_payload);
end $$;
revoke all on function public.set_task_template_if_unchanged(jsonb, jsonb) from public, anon;
grant execute on function public.set_task_template_if_unchanged(jsonb, jsonb) to authenticated, service_role;

create function public.archive_task_template_if_unchanged(p_before jsonb) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare v_id uuid;
begin
  perform public.assert_not_light();
  v_id := public.task_template_assert_unchanged(p_before);
  perform public.archive_task_template(v_id);
end $$;
revoke all on function public.archive_task_template_if_unchanged(jsonb) from public, anon;
grant execute on function public.archive_task_template_if_unchanged(jsonb) to authenticated, service_role;
