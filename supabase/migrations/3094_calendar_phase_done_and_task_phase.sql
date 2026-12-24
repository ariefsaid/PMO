-- Calendar: two facts the approved screen needs, from the reads it already makes (no new read).
--  1. get_projects_milestone_dates gains `done`: the phase is finished by the app's own rule, effective % >= 100, where
--     effective % = coalesce(input %, share of leaf tasks Done, 0) exactly as get_project_milestones (3016) computes it.
--     The task counts are one lateral subquery per RETURNED phase over the same two indexed paths as 3016 (direct link and
--     active task group, #2679). The date window is now an argument (p_from, p_to, both ends inclusive, null = no bound) and is
--     applied inside the function BEFORE the count, because a function with a SET clause is not inlined and a filter on its
--     result rows would run the count for every dated phase of every project. A call with p_ids only (the calendar
--     view of the project list, which does not use `done`) returns every dated phase as before, counts nothing and leaves `done` null.
--  2. calendar_tasks gains the additive key `milestone_name`: the phase the task belongs to, direct first, else through its
--     active task group (the milestone progress rule). One left join; no other column or row changes.
-- Both stay security invoker with the same row rules and grants. Rollback: rollback/3094_calendar_phase_done_and_task_phase_down.sql.
-- drops: get_projects_milestone_dates(uuid[]) | "returns table (id uuid, project_id uuid, name text, target_date date)" | gains the `done` column and the window arguments
-- drops: get_projects_milestone_dates(uuid[]) | "select m.id, m.project_id, m.name, m.target_date" | the select list gains `done`
-- drops: calendar_tasks(date,date,uuid) | "where t.org_id = public.auth_org_id()" | written as (select public.auth_org_id()), one evaluation
-- drops: calendar_tasks(date,date,uuid) | "'project', case when p.id is null then null else jsonb_build_object('name', p.name, 'short_name', p.short_name) end" | the same key, now followed by the added milestone_name key

drop function if exists public.get_projects_milestone_dates(uuid[]);
create function public.get_projects_milestone_dates(p_ids uuid[], p_from date default null, p_to date default null)
  returns table (id uuid, project_id uuid, name text, target_date date, done boolean)
  language sql stable security invoker set search_path = public as $$
  select m.id, m.project_id, m.name, m.target_date,
         case when p_from is not null or p_to is not null then coalesce(m.input_pct, c.calculated_pct, 0) >= 100 end as done
    from project_milestones m
    left join lateral (
      select count(x.id) filter (where x.status = 'Done') * 100.0 / nullif(count(x.id), 0) as calculated_pct
        from (
          select t.id, t.status from tasks t
           where (p_from is not null or p_to is not null) and t.milestone_id = m.id and t.archived_at is null
             and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
          union
          select t.id, t.status from task_groups g join tasks t on t.task_group_id = g.id
           where (p_from is not null or p_to is not null) and g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
             and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
        ) x
    ) c on true
   where m.project_id = any(p_ids)
     and m.target_date is not null
     and (p_from is null or m.target_date >= p_from)
     and (p_to is null or m.target_date <= p_to)
   order by m.target_date, m.sort_order;
$$;
revoke all     on function public.get_projects_milestone_dates(uuid[], date, date) from public;
grant  execute on function public.get_projects_milestone_dates(uuid[], date, date) to   authenticated;
revoke execute on function public.get_projects_milestone_dates(uuid[], date, date) from anon;

create or replace function public.calendar_tasks(p_from date, p_to date, p_project_id uuid default null)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id, 'name', t.name, 'status', t.status, 'project_id', t.project_id,
    'start_date', t.start_date, 'end_date', t.end_date, 'assignee_id', t.assignee_id, 'created_by', t.created_by,
    'assignee', case when a.id is null then null else jsonb_build_object('full_name', a.full_name) end,
    'project', case when p.id is null then null else jsonb_build_object('name', p.name, 'short_name', p.short_name) end,
    'milestone_name', ph.name
  ) order by t.end_date, t.id), '[]'::jsonb)
    from public.tasks t
    left join public.profiles a on a.id = t.assignee_id
    left join public.projects p on p.id = t.project_id
    left join lateral (
      select m.name from public.project_milestones m
       where m.id = coalesce(t.milestone_id, (select g.milestone_id from public.task_groups g where g.id = t.task_group_id and g.archived_at is null))
    ) ph on true
   where t.org_id = (select public.auth_org_id())
     and t.end_date >= p_from and t.end_date < p_to
     and t.tombstoned_at is null and t.archived_at is null
     and (p_project_id is null or t.project_id = p_project_id);
$$;

revoke all on function public.calendar_tasks(date, date, uuid) from public, anon;
grant execute on function public.calendar_tasks(date, date, uuid) to authenticated;
