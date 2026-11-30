-- Rollback of 2878: the owner is the exact-key holder only (2845).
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
