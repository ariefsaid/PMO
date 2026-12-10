-- 2971_move_task_branch.sql — #2996: moving a task branch is one all-or-nothing write.
--
-- The screen wrote the moved task and then each descendant in separate requests, so a failure part way
-- left a half-moved branch. This function does the same writes in one transaction.
-- SECURITY INVOKER on purpose: every write is the same UPDATE the screen sent, so the row-level policies
-- and the task triggers (group-manager rule, same-project rule) judge each row exactly as before. Nothing is widened.
-- A row the caller may not change updates zero rows; that is refused here, so the whole move rolls back.
-- p_patch holds the keys to set on the moved task: parent_task_id, milestone_id, task_group_id (absent = untouched).
-- The descendants get only the place keys (milestone_id, task_group_id), as the screen did.
-- Reverse: rollback/2971_move_task_branch_down.sql.

create or replace function public.move_task_branch(p_task uuid, p_patch jsonb)
  returns integer language plpgsql security invoker set search_path = public as $$
declare
  v_moved integer;
  v_ids uuid[];
  v_n integer;
begin
  update public.tasks t set
    parent_task_id = case when p_patch ? 'parent_task_id' then (p_patch ->> 'parent_task_id')::uuid else t.parent_task_id end,
    milestone_id   = case when p_patch ? 'milestone_id'   then (p_patch ->> 'milestone_id')::uuid   else t.milestone_id end,
    task_group_id  = case when p_patch ? 'task_group_id'  then (p_patch ->> 'task_group_id')::uuid  else t.task_group_id end
  where t.id = p_task and t.org_id = public.auth_org_id();
  get diagnostics v_moved = row_count;
  if v_moved = 0 then
    raise exception 'Task not found or you do not have permission to edit it.' using errcode = '42501';
  end if;

  if not (p_patch ? 'milestone_id' or p_patch ? 'task_group_id') then
    return v_moved;
  end if;

  -- Every descendant, depth-capped so a loop already in the data ends.
  with recursive d(id, depth) as (
    select c.id, 1 from public.tasks c where c.parent_task_id = p_task and c.org_id = public.auth_org_id()
    union
    select c.id, d.depth + 1 from public.tasks c join d on c.parent_task_id = d.id
     where c.org_id = public.auth_org_id() and d.depth < 64
  )
  select coalesce(array_agg(id), '{}') into v_ids from d where id <> p_task;

  update public.tasks t set
    milestone_id  = case when p_patch ? 'milestone_id'  then (p_patch ->> 'milestone_id')::uuid  else t.milestone_id end,
    task_group_id = case when p_patch ? 'task_group_id' then (p_patch ->> 'task_group_id')::uuid else t.task_group_id end
  where t.id = any (v_ids) and t.org_id = public.auth_org_id();
  get diagnostics v_n = row_count;
  if v_n <> coalesce(array_length(v_ids, 1), 0) then
    raise exception 'A task in this branch could not be moved: you do not have permission to edit it.' using errcode = '42501';
  end if;
  return v_moved + v_n;
end; $$;
revoke all on function public.move_task_branch(uuid, jsonb) from public, anon;
grant execute on function public.move_task_branch(uuid, jsonb) to authenticated;
