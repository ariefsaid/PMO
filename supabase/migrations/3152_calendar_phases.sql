-- calendar_phases (#2995): the calendar's phases in one read, bounded to the visible days.
-- The calendar read the whole project list first, then sent every project id back to get the phase dates. This read finds the projects
-- itself, so it starts with the page and sends two dates. It also names each phase's project, so a phase does not wait for the project list.
-- Same phases as before, under the caller's own row rules (security invoker): the project list's statuses (on hand and internal,
-- ACTIVE_PROJECT_STATUSES in the app), not archived. `done` comes from get_projects_milestone_dates (3094), so its rule stays in one place.
-- p_to is not included, as in calendar_tasks_compact (3117). Without a date nothing is returned.
-- get_projects_milestone_dates is unchanged: the project list's calendar and browser tabs opened before this release use it.
-- Test: supabase/tests/3152_calendar_phases.test.sql. Rollback: rollback/3152_calendar_phases_down.sql.
create function public.calendar_phases(p_from date, p_to date)
returns json
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  select coalesce(json_agg(json_build_object('id', d.id, 'project_id', d.project_id, 'name', d.name, 'target_date', d.target_date, 'done', d.done,
           'project_name', p.name, 'project_short_name', p.short_name) order by d.target_date, d.id), '[]'::json)
    from public.get_projects_milestone_dates(array(
           select x.id from public.projects x
            where x.org_id = (select public.auth_org_id()) and x.archived_at is null
              and x.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out', 'Internal Project')
              and p_from is not null and p_to is not null), p_from, p_to - 1) d
    join public.projects p on p.id = d.project_id;
$$;

revoke all on function public.calendar_phases(date, date) from public, anon;
grant execute on function public.calendar_phases(date, date) to authenticated;
