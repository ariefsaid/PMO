-- calendar_tasks_compact (#3785): the calendar's window read, smaller and faster.
-- calendar_tasks builds one object per task and repeats the project, person and phase names in every one. A month of 11,664 tasks was
-- 4.8 MB and 470 ms. This read lists each name once and each task as a short array: 2.3 MB and 50 ms. The app puts the names back.
-- Same tasks and same names as calendar_tasks, under the caller's own row rules (security invoker). The app sorts the tasks.
-- calendar_tasks stays for browser tabs that were opened before this release.
-- Rollback: rollback/3117_calendar_tasks_compact_down.sql.
create function public.calendar_tasks_compact(p_from date, p_to date, p_project_id uuid default null)
returns json
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
-- The list is read four times below. With the small server's 2 MB it went to the disk each time (2.2 MB written per opening).
set work_mem = '8MB'
as $$
  with t as materialized (
    select t.id, t.name, t.status, t.project_id, t.start_date, t.end_date, t.assignee_id, t.created_by,
           -- The phase a task belongs to: direct first, else through its active task group (3094).
           coalesce(t.milestone_id, (select g.milestone_id from public.task_groups g where g.id = t.task_group_id and g.archived_at is null)) as phase_id
      from public.tasks t
     where t.org_id = (select public.auth_org_id())
       and t.end_date >= p_from and t.end_date < p_to
       and t.tombstoned_at is null and t.archived_at is null
       and (p_project_id is null or t.project_id = p_project_id)
  )
  select json_build_object(
    'tasks', (select coalesce(json_agg(json_build_array(id, name, status, project_id, start_date, end_date, assignee_id, created_by, phase_id)), '[]'::json) from t),
    'projects', (select coalesce(json_agg(json_build_array(p.id, p.name, p.short_name)), '[]'::json) from public.projects p where p.id in (select project_id from t)),
    'people', (select coalesce(json_agg(json_build_array(a.id, a.full_name)), '[]'::json) from public.profiles a where a.id in (select assignee_id from t)),
    'phases', (select coalesce(json_agg(json_build_array(m.id, m.name)), '[]'::json) from public.project_milestones m where m.id in (select phase_id from t))
  );
$$;

revoke all on function public.calendar_tasks_compact(date, date, uuid) from public, anon;
grant execute on function public.calendar_tasks_compact(date, date, uuid) to authenticated;
