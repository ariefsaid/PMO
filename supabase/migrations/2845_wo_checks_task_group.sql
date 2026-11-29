-- 2845_wo_checks_task_group.sql — #3192: the standard checks copied onto a captured work order land in ONE task group.
-- Rollback: supabase/migrations/rollback/2845_wo_checks_task_group_down.sql
-- Replaces copy_work_order_checks (2680): when the organisation keeps live standard checks, a task group named
-- "<work order title>: checks" is created on the work order's project and every copied check goes inside it, so the
-- project's task list shows "this work order got these N checks" with the group's own done/open roll-up (1395/2766).
-- An organisation with no live checks gets no group (and no tasks), as before.
-- The group write is the server's, whoever captured the Draft: guard_task_group_write (1395) lets a task written from
-- inside another trigger (depth 2+) carry a group, as check_task_work_order already does since 2680. A direct write by a
-- non-manager is still refused.
-- drops: copy_work_order_checks() | "insert into public.tasks (org_id, project_id, work_order_id, name, status, end_date, assignee_id)" | the insert now also names the group, task_group_id
-- drops: copy_work_order_checks() | "select new.org_id, new.project_id, new.id, c.label, 'To Do'," | the select now also supplies the group id

create or replace function public.guard_task_group_write()
  returns trigger language plpgsql set search_path = public as $$
begin
  if new.task_group_id is not null
     and (tg_op = 'INSERT' or new.task_group_id is distinct from old.task_group_id)
     and auth.uid() is not null
     and pg_trigger_depth() < 2
     and (select public.auth_role()) not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may assign a task to a task group' using errcode = '42501';
  end if;
  return new;
end; $$;

create or replace function public.copy_work_order_checks() returns trigger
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
         (select (array_agg(p.id))[1] from public.profiles p
           where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'
          having count(*) = 1)
    from public.work_order_checklist_items c
   where c.org_id = new.org_id and c.archived_at is null
   order by c.position;
  return new;
end; $$;
