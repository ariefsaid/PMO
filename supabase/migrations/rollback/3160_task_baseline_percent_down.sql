-- 3160_task_baseline_percent_down.sql — reverse of 3160. The baselines and the typed percents are lost; no other task data changes.
-- Order: the two older functions go back to their bodies before 3160 first, because the 3160 bodies name the columns.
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

CREATE OR REPLACE FUNCTION public.tasks_light_status_only()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $$
begin
  if public.actor_is_light()
     and (to_jsonb(new) - 'status' - 'updated_at') is distinct from (to_jsonb(old) - 'status' - 'updated_at') then
    raise exception 'LIGHT_ACCOUNT: a light account may change only the status of its own task' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger tasks_zz_parent_percent on public.tasks;
drop function public.clear_parent_percent_complete();
drop trigger tasks_zz_percent_complete on public.tasks;
drop function public.stamp_task_percent_complete();
drop function public.clear_project_baseline(uuid);
drop function public.set_project_baseline(uuid);
drop trigger tasks_zz_guard_baseline on public.tasks;
drop function public.guard_task_baseline();
drop function public.may_write_project_baseline(uuid);
update public.record_history_config
   set captured = captured - 'baseline_start' - 'baseline_end' - 'percent_complete',
       omit_cols = array_remove(array_remove(omit_cols, 'baseline_set_at'), 'baseline_set_by')
 where entity_type = 'task';
alter table public.tasks
  drop column baseline_start, drop column baseline_end, drop column baseline_set_at, drop column baseline_set_by,
  drop column percent_complete;
