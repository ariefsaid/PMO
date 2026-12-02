-- Rollback of 2922: no automatic templates; the standard checks are copied on capture again, into one group per work
-- order (the 2845 body), and edited with set_work_order_check_template (the 2680 body). The "Checks" templates the
-- migration made are deleted; groups and tasks already created stay as ordinary task groups and tasks.
drop trigger if exists work_orders_zz_apply_task_templates on public.work_orders;
drop trigger if exists projects_zz_apply_task_templates on public.projects;
drop function if exists public.apply_auto_task_templates();
drop function if exists public.task_template_migrate_checks();
delete from public.task_templates where name = 'Checks' and record_type = 'work_order' and auto_event = 'work_order_captured';

create function public.copy_work_order_checks() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_group uuid;
begin
  if not exists (select 1 from public.work_order_checklist_items c where c.org_id = new.org_id and c.archived_at is null) then
    return new;
  end if;
  -- The name fits task_groups.name (1 to 120 characters): the title is cut, never the suffix.
  insert into public.task_groups (org_id, project_id, name)
  values (new.org_id, new.project_id, left(new.title, 112) || ': checks')
  returning id into v_group;
  -- Due = the capture day plus the line's days. Owner = the one active person holding the line's job role; with none or
  -- several holders the task is left for the issuer to give an owner. A line never names a person.
  insert into public.tasks (org_id, project_id, work_order_id, task_group_id, name, status, end_date, assignee_id)
  select new.org_id, new.project_id, new.id, v_group, c.label, 'To Do',
         public.native_org_today(new.org_id) + c.target_days,
         coalesce(
           (select (array_agg(p.id))[1] from public.profiles p
             where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'
            having count(*) = 1),
           -- a line naming the engineer key with no single engineer reaches the one Lead Engineer, who holds the engineer key too (2837)
           (select (array_agg(p.id))[1] from public.profiles p
             where c.owner_job_role = 'engineer' and p.org_id = new.org_id and p.built_in_role = 'lead_engineer' and p.status = 'active'   -- mut:rr_check_owner_lead
               and not exists (select 1 from public.profiles e where e.org_id = new.org_id and e.built_in_role = 'engineer' and e.status = 'active')
            having count(*) = 1))
    from public.work_order_checklist_items c
   where c.org_id = new.org_id and c.archived_at is null
   order by c.position;
  return new;
end; $$;
revoke all on function public.copy_work_order_checks() from public, anon, authenticated;
create trigger work_orders_zz_copy_checks after insert on public.work_orders
  for each row when (new.status = 'Draft') execute function public.copy_work_order_checks();

create function public.set_work_order_check_template(p_items jsonb) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := public.auth_org_id();
  v_el jsonb; v_pos integer := 0; v_id uuid; v_keep uuid[] := '{}';
begin
  perform public.assert_not_light();
  if v_org is null or auth.uid() is null or not public.is_active_member() or public.auth_role() is distinct from 'Admin' then
    raise exception 'only an administrator can edit the standard checks' using errcode = '42501';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 50 then
    raise exception 'WOC_TEMPLATE: the standard checks are a list of at most 50 lines' using errcode = '22023';
  end if;
  -- validate the whole list before writing anything
  for v_el in select * from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_el) <> 'object' or jsonb_typeof(v_el -> 'label') is distinct from 'string'
       or char_length(btrim(v_el ->> 'label')) not between 1 and 200
       or jsonb_typeof(v_el -> 'owner_job_role') is distinct from 'string'
       or public.built_in_role_base(v_el ->> 'owner_job_role') is null
       or public.is_light_role_key(v_el ->> 'owner_job_role')
       or jsonb_typeof(v_el -> 'target_days') is distinct from 'number'
       or (v_el ->> 'target_days') !~ '^[0-9]+$' or (v_el ->> 'target_days')::integer not between 1 and 365
       or (v_el ? 'id' and v_el -> 'id' <> 'null'::jsonb and (jsonb_typeof(v_el -> 'id') <> 'string'
            or (v_el ->> 'id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')) then
      raise exception 'WOC_TEMPLATE: every line needs a check of 1 to 200 characters, a job role and 1 to 365 days' using errcode = '22023';
    end if;
    if v_el ? 'id' and v_el -> 'id' <> 'null'::jsonb then
      v_id := (v_el ->> 'id')::uuid;
      if v_id = any (v_keep) or not exists (select 1 from public.work_order_checklist_items t where t.id = v_id and t.org_id = v_org) then
        raise exception 'WOC_TEMPLATE: a line is repeated or not on this organisation''s list' using errcode = '22023';
      end if;
      v_keep := v_keep || v_id;
    end if;
  end loop;
  v_keep := '{}';
  for v_el in select * from jsonb_array_elements(p_items) loop
    v_pos := v_pos + 1;
    if v_el ? 'id' and v_el -> 'id' <> 'null'::jsonb then
      v_id := (v_el ->> 'id')::uuid;
      update public.work_order_checklist_items
         set label = btrim(v_el ->> 'label'), position = v_pos, owner_job_role = v_el ->> 'owner_job_role',
             target_days = (v_el ->> 'target_days')::integer, archived_at = null
       where id = v_id and org_id = v_org;
    else
      insert into public.work_order_checklist_items (org_id, label, position, required, owner_job_role, target_days)
      values (v_org, btrim(v_el ->> 'label'), v_pos, false, v_el ->> 'owner_job_role', (v_el ->> 'target_days')::integer)
      returning id into v_id;
    end if;
    v_keep := v_keep || v_id;
  end loop;
  update public.work_order_checklist_items set archived_at = now()
   where org_id = v_org and archived_at is null and id <> all (v_keep);
  return v_pos;
end $$;
revoke all on function public.set_work_order_check_template(jsonb) from public, anon;
grant execute on function public.set_work_order_check_template(jsonb) to authenticated, service_role;
