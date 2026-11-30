-- 2878_check_owner_lead_engineer.sql: a standard check that names the engineer key reaches the Lead Engineer when the organisation has no engineer.
-- The owner is still never a guess: the exact-key holder wins when there is exactly one; otherwise a line naming 'engineer' falls to the one active
-- Lead Engineer, but only while the organisation has no active Engineer (so an organisation with Engineers is unchanged). With none or several candidates the
-- task is left for the issuer to give an owner. Body is 2845's.
-- Rollback: rollback/2878_check_owner_lead_engineer_down.sql
-- drops: copy_work_order_checks() | "(select (array_agg(p.id))[1] from public.profiles p" | the owner is now the exact-key holder, else the lone Lead Engineer for an engineer line
-- drops: copy_work_order_checks() | "where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'" | the owner is now the exact-key holder, else the lone Lead Engineer for an engineer line
-- drops: copy_work_order_checks() | "having count(*) = 1)" | the owner is now the exact-key holder, else the lone Lead Engineer for an engineer line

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
         coalesce(
           (select (array_agg(p.id))[1] from public.profiles p
             where p.org_id = new.org_id and p.built_in_role = c.owner_job_role and p.status = 'active'
            having count(*) = 1),
           -- a line naming the engineer key with no single engineer reaches the one Lead Engineer, who holds the engineer key too (2837)
           (select (array_agg(p.id))[1] from public.profiles p
             where c.owner_job_role = 'engineer' and p.org_id = new.org_id and p.built_in_role = 'lead_engineer' and p.status = 'active'   -- mut:rr_check_owner_lead
               and not exists (select 1 from public.profiles e where e.org_id = new.org_id and e.built_in_role = 'engineer' and e.status = 'active')
            having count(*) = 1))
    from public.work_order_checklist_items c
   where c.org_id = new.org_id and c.archived_at is null
   order by c.position;
  return new;
end; $$;
