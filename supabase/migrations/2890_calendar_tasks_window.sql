-- Speed (map #3014, read budget): the calendar reads its window's tasks in ONE request instead of one page of 1,000 rows
-- per request (a month of a large organisation was 14 requests). Same rows, same columns, same order as the paged table
-- read it replaces: security invoker, so the tasks, profiles and projects row rules decide what each caller sees exactly
-- as they did for the table read and its two embeds. The organisation filter is explicit as well.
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
