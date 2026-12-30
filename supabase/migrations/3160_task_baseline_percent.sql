-- drops: enforce_assignee_status_only() | "array['milestone_id','completed_at','tombstoned_at','source_updated_at'];" | the same list, with the four baseline columns added
-- drops: enforce_assignee_status_only() | "k_assignee_allowed constant text[] := array['status','completed_at'];" | the same list, with percent_complete added
-- drops: tasks_light_status_only() | "and (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then" | the same rule, with percent_complete beside the status
-- 3160_task_baseline_percent.sql — #1574: a task keeps its planned dates (the baseline) and a percent complete.
-- Rollback: supabase/migrations/rollback/3160_task_baseline_percent_down.sql.
-- Proven by supabase/tests/3160_task_baseline_percent.test.sql.
-- No policy or grant on a table changes.
--   §1 the columns.   §2 who may change the baseline.   §3 save and clear for a whole project.
--   §4 the percent follows Done, and a task with subtasks stores none.   §5 whoever may set the status may set the percent.

-- ── §1 the columns ───────────────────────────────────────────────────────────────────────────────────────
alter table public.tasks
  add column baseline_start date,
  add column baseline_end date,
  add column baseline_set_at timestamptz,
  add column baseline_set_by uuid references public.profiles (id) on delete set null,
  add column percent_complete smallint,
  add constraint tasks_baseline_pair check (num_nonnulls(baseline_start, baseline_end, baseline_set_at) in (0, 3)),
  add constraint tasks_baseline_end_on_or_after_start check (baseline_end >= baseline_start),
  add constraint tasks_baseline_author check (baseline_set_by is null or baseline_set_at is not null),
  add constraint tasks_percent_complete_range check (percent_complete between 0 and 100);
create index tasks_baseline_set_by_idx on public.tasks (baseline_set_by) where baseline_set_by is not null;
comment on column public.tasks.baseline_start is 'The planned start, saved by set_project_baseline. A change of start_date never moves it.';
comment on column public.tasks.baseline_end is 'The planned end, saved by set_project_baseline. A change of end_date never moves it.';
comment on column public.tasks.baseline_set_at is 'When the baseline was saved. The database stamps it.';
comment on column public.tasks.baseline_set_by is 'Who saved the baseline. The database stamps it.';
comment on column public.tasks.percent_complete is
  'Whole number from 0 to 100, typed by a person. Null = none typed: the task counts 100 when Done and 0 otherwise. A task with subtasks stores none.';
-- Change-history registry (record_changes_catalog_gate): the plan and the percent are captured row history.
update public.record_history_config
   set captured = captured || '{"baseline_start":"date","baseline_end":"date","percent_complete":"number"}'::jsonb,
       omit_cols = omit_cols || array['baseline_set_at', 'baseline_set_by']
 where entity_type = 'task' and not (captured ? 'percent_complete');

-- ── §2 who may change the baseline ───────────────────────────────────────────────────────────────────────
-- The milestone write rule (policy project_milestones_write), as one test for the trigger and for both functions.
create or replace function public.may_write_project_baseline(p_org uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(p_org = (select public.auth_org_id())                                       -- mut:tb_org
     and (select public.auth_role()) in ('Admin', 'Project Manager')                          -- mut:tb_role
     and public.is_active_member()
     and public.actor_is_light() is not true, false);
$$;
revoke all on function public.may_write_project_baseline(uuid) from public, anon;
grant execute on function public.may_write_project_baseline(uuid) to authenticated, service_role;

-- Every path meets this trigger: a direct write, a function and a server key.
create or replace function public.guard_task_baseline() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'INSERT' then
    if num_nonnulls(new.baseline_start, new.baseline_end, new.baseline_set_at, new.baseline_set_by) = 0 then return new; end if;
  else
    if (new.baseline_start, new.baseline_end, new.baseline_set_at, new.baseline_set_by)
       is not distinct from (old.baseline_start, old.baseline_end, old.baseline_set_at, old.baseline_set_by) then
      return new;
    end if;
    -- The deletion of the author's profile empties the name through the foreign key. No person writes that change directly.
    if pg_trigger_depth() > 1 and new.baseline_set_by is null
       and (new.baseline_start, new.baseline_end, new.baseline_set_at)
           is not distinct from (old.baseline_start, old.baseline_end, old.baseline_set_at) then
      return new;
    end if;
  end if;
  if not public.may_write_project_baseline(new.org_id) then
    raise exception 'only an Admin or a Project Manager can set a baseline' using errcode = '42501';
  end if;
  new.baseline_set_at := case when num_nonnulls(new.baseline_start, new.baseline_end) > 0 then now() end;
  new.baseline_set_by := case when num_nonnulls(new.baseline_start, new.baseline_end) > 0 then auth.uid() end;
  return new;
end $$;
revoke all on function public.guard_task_baseline() from public, anon, authenticated;
create trigger tasks_zz_guard_baseline before insert or update on public.tasks
  for each row execute function public.guard_task_baseline();

-- ── §3 save and clear for a whole project ────────────────────────────────────────────────────────────────
-- Both run as the caller. They return the number of tasks that got, or lost, a baseline.
-- A task takes part when it is live, has no live subtask and has a date. One date alone is a one-day plan.
-- One statement also empties the old baseline of every other task, so no part of an older plan stays.
create or replace function public.set_project_baseline(p_project uuid) returns integer
  language plpgsql set search_path = public, pg_temp as $$
declare v_saved integer;
begin
  if not exists (select 1 from public.projects p where p.id = p_project and public.may_write_project_baseline(p.org_id)) then
    raise exception 'only an Admin or a Project Manager can set a baseline' using errcode = '42501';
  end if;
  with plan as (
    select t.id, t.archived_at is null and t.tombstoned_at is null and coalesce(t.start_date, t.end_date) is not null
             and not exists (select 1 from public.tasks c
                              where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null) as counts
      from public.tasks t where t.project_id = p_project
  ), saved as (
    update public.tasks t set
      baseline_start  = case when plan.counts then coalesce(t.start_date, t.end_date) end,
      baseline_end    = case when plan.counts then coalesce(t.end_date, t.start_date) end,
      baseline_set_at = case when plan.counts then clock_timestamp() end,
      baseline_set_by = case when plan.counts then auth.uid() end
      from plan where plan.id = t.id and (plan.counts or t.baseline_start is not null)
    returning plan.counts
  )
  select count(*) filter (where counts)::integer into v_saved from saved;
  return v_saved;
end $$;
revoke all on function public.set_project_baseline(uuid) from public, anon;
grant execute on function public.set_project_baseline(uuid) to authenticated;

create or replace function public.clear_project_baseline(p_project uuid) returns integer
  language plpgsql set search_path = public, pg_temp as $$
declare v_cleared integer;
begin
  if not exists (select 1 from public.projects p where p.id = p_project and public.may_write_project_baseline(p.org_id)) then
    raise exception 'only an Admin or a Project Manager can set a baseline' using errcode = '42501';
  end if;
  update public.tasks set baseline_start = null, baseline_end = null, baseline_set_at = null, baseline_set_by = null
   where project_id = p_project and baseline_start is not null;
  get diagnostics v_cleared = row_count;
  return v_cleared;
end $$;
revoke all on function public.clear_project_baseline(uuid) from public, anon;
grant execute on function public.clear_project_baseline(uuid) to authenticated;

-- ── §4 the percent follows Done, and a task with subtasks stores none ────────────────────────────────────
-- Definer: the actor may not see every subtask, and the rule must count them all.
create or replace function public.stamp_task_percent_complete() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_typed boolean;
begin
  v_typed := new.percent_complete is not null
             and (tg_op = 'INSERT' or new.percent_complete is distinct from old.percent_complete);
  if new.status = 'Done' then
    -- No typed percent already counts as 100 when Done, so only a typed one is changed (and lands in the history).
    if new.percent_complete is not null then new.percent_complete := 100; end if;
  elsif tg_op = 'UPDATE' and old.status = 'Done' and not v_typed then
    new.percent_complete := null;   -- the 100 came from Done, so it leaves with Done
  end if;
  if new.percent_complete is not null
     and exists (select 1 from public.tasks c
                  where c.parent_task_id = new.id and c.archived_at is null and c.tombstoned_at is null) then
    if v_typed then                                                                                        -- mut:tp_parent
      raise exception 'a task with subtasks takes its percent from them' using errcode = '23514';
    end if;
    new.percent_complete := null;
  end if;
  return new;
end $$;
revoke all on function public.stamp_task_percent_complete() from public, anon, authenticated;
create trigger tasks_zz_percent_complete before insert or update of status, percent_complete on public.tasks
  for each row execute function public.stamp_task_percent_complete();

-- The first live subtask takes the typed percent away from its parent.
create or replace function public.clear_parent_percent_complete() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  update public.tasks set percent_complete = null
   where id = new.parent_task_id and org_id = new.org_id and percent_complete is not null;
  return null;
end $$;
revoke all on function public.clear_parent_percent_complete() from public, anon, authenticated;
create trigger tasks_zz_parent_percent after insert or update of parent_task_id, archived_at, tombstoned_at on public.tasks
  for each row when (new.parent_task_id is not null and new.archived_at is null and new.tombstoned_at is null)
  execute function public.clear_parent_percent_complete();

-- ── §5 whoever may set the status may set the percent ────────────────────────────────────────────────────
-- Both functions are copied from the running database. Every other line is kept.
CREATE OR REPLACE FUNCTION public.enforce_assignee_status_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $$
declare
  k_external_allowed constant text[] :=
    array['milestone_id','completed_at','tombstoned_at','source_updated_at',
          -- 3160: the baseline is the plan of the phases, kept here as milestone_id is; tasks_zz_guard_baseline judges it.
          'baseline_start','baseline_end','baseline_set_at','baseline_set_by'];
  k_assignee_allowed constant text[] := array['status','completed_at','percent_complete'];   -- 3160: mut:tp_assignee
  k_creator_allowed constant text[] :=
    array['name','description','priority','status','assignee_id','milestone_id','parent_task_id',
          'work_order_check',   -- 3120: whoever may edit the task may mark it. mut:woc_creator_mark
          'percent_complete',   -- 3160: whoever may set the status may set the percent.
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

CREATE OR REPLACE FUNCTION public.tasks_light_status_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
begin
  if public.actor_is_light()
     and (to_jsonb(new) - 'status' - 'percent_complete' - 'updated_at')
         is distinct from (to_jsonb(old) - 'status' - 'percent_complete' - 'updated_at') then
    raise exception 'LIGHT_ACCOUNT: a light account may change only the status of its own task' using errcode = '42501';
  end if;
  return new;
end $$;
