-- 2879_project_administrator_task_proof.sql: the Project Administrator job role links a task to a work order and requires proof on it.
-- Held-only (actor_holds_job_role): an Engineer with no job role, and a field account, stay refused. Everything after the creator test (same project,
-- no cancelled work order, the move rule) applies to the Project Administrator exactly as to a manager. Body is 2822's with one added condition.
-- Rollback: rollback/2879_project_administrator_task_proof_down.sql

create or replace function public.check_task_work_order() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_project uuid; v_status public.work_order_status;
begin
  -- Structure columns on INSERT: an Engineer/Finance creator (0204) may not set either, except the planner's work-order link. No auth.uid() = server authority.
  -- 2680: so is a task written by another trigger (trigger depth 2+), e.g. the standard checks a new Draft copies.
  if tg_op = 'INSERT' and auth.uid() is not null
     and pg_trigger_depth() < 2
     and ((new.work_order_id is not null and not public.actor_holds_job_role('planner')) or new.proof_required)   -- mut:rr_planner_insert
     and not public.actor_holds_job_role('project_administrator')   -- mut:rr_pa_task_proof
     and auth_role() not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may link a task to a work order or require proof' using errcode = '42501';
  end if;

  if new.work_order_id is null then
    return new;
  end if;

  -- Moving a linked task to another project: name the way out (FR-TWOP-004).
  if tg_op = 'UPDATE' and new.project_id is distinct from old.project_id
     and new.work_order_id is not distinct from old.work_order_id then
    raise exception 'task is linked to a work order of its current project; clear the work order before moving it'
      using errcode = '23514';
  end if;

  if new.project_id is null then
    raise exception 'a task without a project cannot name a work order' using errcode = '23514';
  end if;

  select w.org_id, w.project_id, w.status into v_org, v_project, v_status
    from public.work_orders w where w.id = new.work_order_id;
  if v_org is distinct from new.org_id or v_project is distinct from new.project_id then
    raise exception 'work order must belong to the task''s own project' using errcode = '23514';
  end if;
  if v_status = 'Cancelled'
     and (tg_op = 'INSERT' or new.work_order_id is distinct from old.work_order_id) then
    raise exception 'a cancelled work order takes no new tasks' using errcode = '23514';
  end if;
  return new;
end $$;
