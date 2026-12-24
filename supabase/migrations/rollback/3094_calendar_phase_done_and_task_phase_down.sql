-- Restores the 0029 phase dates read and the 2890 calendar tasks read.
drop function if exists public.get_projects_milestone_dates(uuid[], date, date);
create function public.get_projects_milestone_dates(p_ids uuid[])
  returns table (id uuid, project_id uuid, name text, target_date date)
  language sql stable security invoker set search_path = public as $$
  select m.id, m.project_id, m.name, m.target_date
    from project_milestones m
   where m.project_id = any(p_ids)
     and m.target_date is not null
   order by m.target_date, m.sort_order;
$$;
revoke all     on function public.get_projects_milestone_dates(uuid[]) from public;
grant  execute on function public.get_projects_milestone_dates(uuid[]) to   authenticated;
revoke execute on function public.get_projects_milestone_dates(uuid[]) from anon;

create or replace function public.calendar_tasks(p_from date, p_to date, p_project_id uuid default null)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'status', t.status, 'project_id', t.project_id,
    'start_date', t.start_date, 'end_date', t.end_date, 'assignee_id', t.assignee_id, 'created_by', t.created_by,
    'assignee', case when a.id is null then null else jsonb_build_object('full_name', a.full_name) end,
    'project', case when p.id is null then null else jsonb_build_object('name', p.name, 'short_name', p.short_name) end
  ) order by t.end_date, t.id), '[]'::jsonb)
    from public.tasks t
    left join public.profiles a on a.id = t.assignee_id
    left join public.projects p on p.id = t.project_id
   where t.org_id = public.auth_org_id()
     and t.end_date >= p_from and t.end_date < p_to
     and t.tombstoned_at is null and t.archived_at is null
     and (p_project_id is null or t.project_id = p_project_id);
$$;

revoke all on function public.calendar_tasks(date, date, uuid) from public, anon;
grant execute on function public.calendar_tasks(date, date, uuid) to authenticated;
