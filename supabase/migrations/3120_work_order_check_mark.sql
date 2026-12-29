-- 3120_work_order_check_mark.sql — #3847: a task on a work order says whether it is a check before issue.
-- Before this, every live task on a Draft was listed as a check. A planner's work task was then named as open in the Issue dialog.
-- Rollback: supabase/migrations/rollback/3120_work_order_check_mark_down.sql.
-- Proven by supabase/tests/3120_work_order_check_mark.test.sql.
-- No policy or grant changes. Nothing here decides who may issue a work order, and no task blocks an issue (as before).
--   §1 the mark, false for a new task.   §2 existing tasks.   §3 the capture template sets it.   §4 who may change it.

-- ── §1 the mark ──────────────────────────────────────────────────────────────────────────────────────────
alter table public.tasks add column work_order_check boolean not null default false;
comment on column public.tasks.work_order_check is
  'True = a check before the work order is issued. It never blocks the issue.';
-- Change-history registry (record_changes_catalog_gate): the mark is captured row history.
update public.record_history_config
   set captured = captured || '{"work_order_check":"bool"}'::jsonb
 where entity_type = 'task' and not (captured ? 'work_order_check');

-- ── §2 existing tasks ────────────────────────────────────────────────────────────────────────────────────
-- A check added by hand and a work task were stored the same way, so no stored value tells them apart. Every task on a Draft
-- therefore keeps the place it has today, and a person takes the mark off a work task. Only a Draft lists its checks, and no
-- work order returns to Draft, so tasks on other work orders stay unmarked.
-- The task triggers are off for this one statement: it is not a person's edit, so it writes no history line, and the pin on a
-- project whose tasks belong to a connected system would refuse it. The add above already holds the table lock.
alter table public.tasks disable trigger user;
update public.tasks t set work_order_check = true
  from public.work_orders w
 where w.id = t.work_order_id and w.status = 'Draft';
alter table public.tasks enable trigger user;

-- ── §3 a template that runs when a work order is captured makes checks ───────────────────────────────────
-- Restates 2921, every line kept. Any other work-order template (applied by hand) makes work tasks.
create or replace function public.task_template_apply_core(p_template uuid, p_record uuid, p_today date) returns jsonb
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
                              work_order_check,
                              assignee_id, start_date, end_date)
    values (t.org_id, v_project, it.name, it.description, 'To Do', v_group,
            (v_map ->> it.parent_item_id::text)::uuid,
            case when t.record_type = 'work_order' then p_record end,
            t.auto_event is not distinct from 'work_order_captured',   -- 3120: the standard checks. mut:woc_template_mark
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

-- ── §4 who may change the mark ───────────────────────────────────────────────────────────────────────────
-- Restates 3119, every line kept. Managers may already change every column. The person who made the task may change the
-- mark like its name or dates. An assignee still changes the status only.
CREATE OR REPLACE FUNCTION public.enforce_assignee_status_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
declare
  k_external_allowed constant text[] :=
    array['milestone_id','completed_at','tombstoned_at','source_updated_at'];
  k_assignee_allowed constant text[] := array['status','completed_at'];
  k_creator_allowed constant text[] :=
    array['name','description','priority','status','assignee_id','milestone_id','parent_task_id',
          'work_order_check',   -- 3120: whoever may edit the task may mark it. mut:woc_creator_mark
          'project_id','start_date','end_date','completed_at','last_update','meeting_id',
          'procurement_id','expense_claim_id','material_request_id','expiry_document_id'];
  k_close_allowed constant text[] :=
    array['status','completed_at','closed_by_record_type','closed_by_record_status','closed_by_record_at'];
begin
  if coalesce(auth.jwt() ->> 'role', '') = 'service_role'
     and public.task_domain_externally_owned(new.project_id) then
    return new;
  end if;

  if public.task_domain_externally_owned(new.project_id) then
    if to_jsonb(new) - k_external_allowed is distinct from to_jsonb(old) - k_external_allowed then
      -- Message byte-preserved from 0093/0140/0146/0199 — asserted verbatim elsewhere.
      raise exception 'task native fields are read-only while tasks are externally-owned'
        using errcode = '42501';
    end if;
    return new;
  end if;

  -- FR-RLT-014: a linked task may move to Done while its record is in an end state (status + close columns only).
  if new.status = 'Done' and old.status is distinct from 'Done'
     and num_nonnulls(new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id) = 1
     and (new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
         is not distinct from (old.procurement_id, old.expense_claim_id, old.material_request_id, old.expiry_document_id)
     and to_jsonb(new) - k_close_allowed is not distinct from to_jsonb(old) - k_close_allowed
     and (public.task_link_record_ended(new.procurement_id, new.expense_claim_id, new.material_request_id, new.expiry_document_id)
          -- 3119: a renewal is a date moving later, which no stored status shows. This allows ANY write that runs as the function
          -- owner (current_user is never a client role there), not only the close trigger. It is limited to a write that stamps
          -- the expiry close reason (renewed or archived) on a task that follows a document: the other owner-run writers to
          -- tasks.status (crew tool report close, incident task, ordering and move functions) never stamp that reason.
          or (new.expiry_document_id is not null and new.closed_by_record_type = 'expiry_document'
              and new.closed_by_record_status in ('renewed', 'archived')
              and current_user not in ('authenticated', 'anon', 'service_role'))) then
    return new;
  end if;

  if auth_role() in ('Admin','Executive','Project Manager') then
    return new;
  end if;

  -- The planner's one extra write: the work-order link.
  if public.actor_holds_job_role('planner')
     and to_jsonb(new) - 'work_order_id' is not distinct from to_jsonb(old) - 'work_order_id' then      -- mut:rr_planner_link_only
    return new;
  end if;

  -- 3120: a planner who made the task may link it and mark it in one save; each change alone is already allowed above or below.
  if public.actor_holds_job_role('planner') and old.created_by = (select auth.uid())
     and to_jsonb(new) - array['work_order_id','work_order_check'] is not distinct from to_jsonb(old) - array['work_order_id','work_order_check'] then
    return new;
  end if;

  if old.created_by is not null and old.created_by = (select auth.uid()) then
    if to_jsonb(new) - k_creator_allowed is distinct from to_jsonb(old) - k_creator_allowed then
      raise exception 'creator may edit task fields, not lifecycle or provenance columns'
        using errcode = '42501';
    end if;
    return new;
  end if;

  if auth.uid() is null then
    return new;
  end if;

  if to_jsonb(new) - k_assignee_allowed is distinct from to_jsonb(old) - k_assignee_allowed then
    -- Message byte-preserved from 0016 onward — first_class_tasks.test.sql matches it verbatim.
    raise exception 'only the task status may be changed by its assignee' using errcode = '42501';
  end if;
  return new;
end; $$;
