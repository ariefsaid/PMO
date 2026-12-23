-- 3045_task_manual_order.sql — QA PMO-009: a manager sets the order of a project's tasks by hand.
--
-- tasks.sort_order: null = never placed by hand; the screen then falls back to the due date.
-- reorder_tasks writes the positions of the tasks it is given, in the order given, in one transaction.
-- SECURITY INVOKER on purpose: row-level policies and the task triggers judge each row exactly as a direct UPDATE.
-- sort_order is not on the assignee allow-list (2822), so only the managers who may restructure tasks can write it.
-- A row the caller may not change updates zero rows; that is refused here, so the whole reorder rolls back.
-- Reverse: rollback/3045_task_manual_order_down.sql.

alter table public.tasks add column if not exists sort_order integer;
comment on column public.tasks.sort_order is 'Manual position inside the project; null = not placed by hand.';

-- A position is not a fact about the work: one move renumbers many rows and would flood the change history.
update public.record_history_config
   set omit_cols = array_append(omit_cols, 'sort_order')
 where entity_type = 'task' and not ('sort_order' = any (omit_cols));

create or replace function public.reorder_tasks(p_ids uuid[])
  returns integer language plpgsql security invoker set search_path = public as $$
declare
  v_want integer;
  v_n integer;
begin
  select count(distinct u) into v_want from unnest(p_ids) u;
  if v_want = 0 or v_want <> cardinality(p_ids) then
    raise exception 'The task order must name each task once.' using errcode = '22023';
  end if;
  update public.tasks t set sort_order = o.pos::integer
    from unnest(p_ids) with ordinality as o(id, pos)
   where t.id = o.id and t.org_id = public.auth_org_id();
  get diagnostics v_n = row_count;
  if v_n <> v_want then
    raise exception 'A task in this list was not found or you do not have permission to edit it.' using errcode = '42501';
  end if;
  return v_n;
end; $$;
revoke all on function public.reorder_tasks(uuid[]) from public, anon;
grant execute on function public.reorder_tasks(uuid[]) to authenticated;
