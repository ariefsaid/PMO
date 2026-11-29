-- Rollback of 2840: the standard checks are copied as separate tasks with no group again. Groups already created stay
-- (ordinary task groups); the manager-only group guard is back to its 1395 body.
create or replace function public.copy_work_order_checks() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
begin
  insert into public.tasks (org_id, project_id, work_order_id, name, status, end_date, assignee_id)
  select new.org_id, new.project_id, new.id, c.label, 'To Do',
         public.native_org_today(new.org_id) + c.target_days,
         (select (array_agg(p.id))[1] from public.profiles p
           where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'
          having count(*) = 1)
    from public.work_order_checklist_items c
   where c.org_id = new.org_id and c.archived_at is null
   order by c.position;
  return new;
end; $$;

create or replace function public.guard_task_group_write()
  returns trigger language plpgsql set search_path = public as $$
begin
  if new.task_group_id is not null
     and (tg_op = 'INSERT' or new.task_group_id is distinct from old.task_group_id)
     and auth.uid() is not null
     and (select public.auth_role()) not in ('Admin','Executive','Project Manager') then
    raise exception 'only a manager may assign a task to a task group' using errcode = '42501';
  end if;
  return new;
end; $$;
