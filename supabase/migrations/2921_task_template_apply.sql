-- 2921_task_template_apply.sql — #3194: apply a task template to a record (project, work order, purchase, claim).
-- Spec docs/specs/task-templates.spec.md (FR-TTPL-010..021), plan docs/plans/2026-11-29-task-templates.md (slice 2).
-- Rollback: supabase/migrations/rollback/2921_task_template_apply_down.sql. Proven by supabase/tests/2921_task_template_apply.test.sql.
-- (1) task_groups learns where a template group came from: the template (and its name at that moment, FR-TTPL-017) and
--     the record it was applied to. A purchase or claim link sits on the GROUP, never on its tasks: tasks keep the
--     one-open-task-per-record rule of 1152 (FR-TTPL-011).
-- (2) guard_task_group_write gains one exception: a write made from inside a security-definer function (current_user is
--     then the function owner, never 'authenticated'). A client's direct write is still refused (AC-TTPL-008).
-- (3) task_template_apply_core does the work and checks no caller (server authority; revoked from clients);
--     apply_task_template is the client entry: Admin, Executive, Project Manager or the planner job role (FR-TTPL-020).

alter table public.task_groups
  add column source_template_id uuid references public.task_templates(id) on delete set null,
  add column source_template_name text,
  add column source_record_id uuid,
  add column work_order_id uuid references public.work_orders(id) on delete set null,
  add column procurement_id uuid references public.procurements(id) on delete set null,
  add column progress_claim_id uuid references public.progress_claims(id) on delete set null,
  add constraint task_groups_one_record check (num_nonnulls(work_order_id, procurement_id, progress_claim_id) <= 1);
-- One live group per template per record (FR-TTPL-015). source_record_id carries no FK: it is the key the template was
-- applied to (a project, work order, purchase or claim id), kept even if that record later goes.
create unique index task_groups_template_record_uniq on public.task_groups (source_template_id, source_record_id)
  where source_template_id is not null and archived_at is null;
create index task_groups_work_order_idx on public.task_groups (work_order_id) where work_order_id is not null;
create index task_groups_procurement_idx on public.task_groups (procurement_id) where procurement_id is not null;
create index task_groups_progress_claim_idx on public.task_groups (progress_claim_id) where progress_claim_id is not null;

-- Restated from 2845, every line kept; one term added.
create or replace function public.guard_task_group_write()
  returns trigger language plpgsql set search_path = public as $$
begin
  if new.task_group_id is not null
     and (tg_op = 'INSERT' or new.task_group_id is distinct from old.task_group_id)
     and auth.uid() is not null
     and pg_trigger_depth() < 2
     and current_user = 'authenticated'   -- 2921: the apply path (definer) passes; a client write never does. mut:ttpl_definer_path
     and (select public.auth_role()) not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may assign a task to a task group' using errcode = '42501';
  end if;
  return new;
end; $$;

create function public.task_template_apply_core(p_template uuid, p_record uuid, p_today date) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  t public.task_templates%rowtype;
  v_org uuid; v_project uuid; v_label text; v_people jsonb; v_dates jsonb;
  v_group uuid; v_group_name text; v_existing text;
  it record; v_map jsonb := '{}'::jsonb; v_task uuid; v_owner uuid; v_anchor date; v_start date; v_end date;
  v_tasks integer := 0; v_needs_owner integer := 0; v_no_dates integer := 0;
begin
  select * into t from public.task_templates where id = p_template and archived_at is null;
  if not found then
    raise exception 'TTPL_TEMPLATE: this template does not exist or is archived' using errcode = '22023';
  end if;

  -- The record, by the template's record type: its organisation, project, label, person fields and date fields.
  if t.record_type = 'project' then
    select p.org_id, p.id, p.name,
           jsonb_build_object('project_manager', p.project_manager_id, 'deputy_project_manager', p.deputy_manager_id),
           jsonb_build_object('start', p.start_date, 'end', p.end_date, 'contract_date', p.contract_date)
      into v_org, v_project, v_label, v_people, v_dates
      from public.projects p where p.id = p_record;
  elsif t.record_type = 'work_order' then
    select w.org_id, w.project_id, coalesce(nullif(btrim(w.wo_number), ''), w.title),
           jsonb_build_object('responsible_person', w.responsible_person_id, 'project_manager', p.project_manager_id),
           jsonb_build_object('order_date', w.order_date, 'start', w.start_date, 'end', w.end_date)
      into v_org, v_project, v_label, v_people, v_dates
      from public.work_orders w left join public.projects p on p.id = w.project_id where w.id = p_record;
  elsif t.record_type = 'purchase' then
    select r.org_id, r.project_id, coalesce(nullif(btrim(r.code), ''), r.title),
           jsonb_build_object('requester', r.requested_by_id, 'project_manager', p.project_manager_id), '{}'::jsonb
      into v_org, v_project, v_label, v_people, v_dates
      from public.procurements r left join public.projects p on p.id = r.project_id where r.id = p_record;
  else
    select c.org_id, c.project_id, 'Claim ' || to_char(c.created_at, 'YYYY-MM-DD'),
           jsonb_build_object('creator', c.created_by, 'project_manager', p.project_manager_id), '{}'::jsonb
      into v_org, v_project, v_label, v_people, v_dates
      from public.progress_claims c left join public.projects p on p.id = c.project_id where c.id = p_record;
  end if;
  -- One refusal for a missing record, another organisation's, one of another type or one without a project (FR-TTPL-016).
  if v_org is distinct from t.org_id or v_project is null                                                -- mut:ttpl_record_org
     or public.task_domain_externally_owned(v_project) then
    raise exception 'TTPL_RECORD: this template cannot be applied to this record' using errcode = '22023';
  end if;
  v_dates := v_dates || jsonb_build_object('applied', p_today);

  select g.name into v_existing from public.task_groups g
   where g.source_template_id = t.id and g.source_record_id = p_record and g.archived_at is null;
  if found then
    raise exception 'TTPL_APPLIED: this template was already applied as "%"', v_existing using errcode = '23505';
  end if;

  -- The name fits task_groups.name (1 to 120 characters): the label is cut, never the template's name.
  v_group_name := left(left(v_label, greatest(1, 118 - char_length(t.name))) || ': ' || t.name, 120);
  insert into public.task_groups (org_id, project_id, name, source_template_id, source_template_name, source_record_id,
                                  work_order_id, procurement_id, progress_claim_id)
  values (t.org_id, v_project, v_group_name, t.id, t.name, p_record,
          case when t.record_type = 'work_order' then p_record end,
          case when t.record_type = 'purchase' then p_record end,
          case when t.record_type = 'claim' then p_record end)
  returning id into v_group;

  -- Parents first, then subtasks, each in position order.
  for it in select * from public.task_template_items i where i.template_id = t.id
             order by (i.parent_item_id is not null), i.position loop
    v_owner := null;
    if it.owner_kind = 'field' then
      select p.id into v_owner from public.profiles p
       where p.id = (v_people ->> it.owner_field)::uuid and p.org_id = t.org_id and p.status = 'active'
         and not public.is_light_role_key(p.built_in_role);
    elsif it.owner_kind = 'job_role' then
      -- The one active holder of the job role; none or several -> unassigned (as the standard checks, 2680).
      select (array_agg(p.id))[1] into v_owner from public.profiles p
       where p.org_id = t.org_id and p.built_in_role = it.owner_job_role and p.status = 'active'
      having count(*) = 1;
      -- 2913: a line naming the engineer key, in an organisation with no active engineer, reaches the one Lead Engineer
      -- (who holds the engineer key too, 2837); none or several -> unassigned.
      if v_owner is null and it.owner_job_role = 'engineer'
         and not exists (select 1 from public.profiles e where e.org_id = t.org_id and e.built_in_role = 'engineer' and e.status = 'active') then
        select (array_agg(p.id))[1] into v_owner from public.profiles p
         where p.org_id = t.org_id and p.built_in_role = 'lead_engineer' and p.status = 'active'   -- mut:rr_check_owner_lead
        having count(*) = 1;
      end if;
    end if;
    v_anchor := case when it.anchor is not null then (v_dates ->> it.anchor)::date end;
    v_start := v_anchor + it.start_offset_days;
    v_end := v_start + it.duration_days;
    insert into public.tasks (org_id, project_id, name, description, status, task_group_id, parent_task_id, work_order_id,
                              assignee_id, start_date, end_date)
    values (t.org_id, v_project, it.name, it.description, 'To Do', v_group,
            (v_map ->> it.parent_item_id::text)::uuid,
            case when t.record_type = 'work_order' then p_record end,
            v_owner, v_start, v_end)
    returning id into v_task;
    v_map := v_map || jsonb_build_object(it.id::text, v_task);
    v_tasks := v_tasks + 1;
    if v_owner is null then v_needs_owner := v_needs_owner + 1; end if;
    if v_start is null then v_no_dates := v_no_dates + 1; end if;
  end loop;

  insert into public.task_dependencies (task_id, depends_on_id, org_id)
  select (v_map ->> d.item_id::text)::uuid, (v_map ->> d.depends_on_item_id::text)::uuid, t.org_id
    from public.task_template_item_dependencies d join public.task_template_items i on i.id = d.item_id
   where i.template_id = t.id;

  return jsonb_build_object('group_id', v_group, 'group_name', v_group_name, 'tasks', v_tasks,
                            'needs_owner', v_needs_owner, 'no_dates', v_no_dates);
end $$;
revoke all on function public.task_template_apply_core(uuid, uuid, date) from public, anon, authenticated;

create function public.apply_task_template(p_template uuid, p_record uuid) returns jsonb
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id();
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if v_org is null or auth.uid() is null
     or not (coalesce(public.auth_role() in ('Admin','Executive','Project Manager'), false)
             or public.actor_holds_job_role('planner')) then                                            -- mut:ttpl_apply_roles
    raise exception 'only a manager or the planner may apply a task template' using errcode = '42501';
  end if;
  if not exists (select 1 from public.task_templates t where t.id = p_template and t.org_id = v_org and t.archived_at is null) then
    raise exception 'TTPL_TEMPLATE: this template does not exist or is archived' using errcode = '22023';
  end if;
  return public.task_template_apply_core(p_template, p_record, public.native_org_today(v_org));
end $$;
revoke all on function public.apply_task_template(uuid, uuid) from public, anon;
grant execute on function public.apply_task_template(uuid, uuid) to authenticated, service_role;
