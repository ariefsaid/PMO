-- 3173_my_tasks_page.sql (#2970): My Tasks, one page at a time. The page read every task ever assigned to the person, in windows of
-- 1,000, to show 50 rows. The filters, the search, the order and the counts now run here, by the rules the page used.
-- Only the caller's own tasks (auth.uid()), under the caller's own row rules (security invoker), exactly as the full read.
--   total: tasks that match. all, open, done: every task, whatever the filters. late: overdue tasks that match.
--   projects, work_orders: the filter choices, from every task. project_order: this page's projects, most overdue task first.
-- p_project and p_work_order are text because they come from the address: a project none of the tasks belong to gives every
-- project, and an unknown work order matches nothing. p_work_order 'none' is the tasks without one.
-- Test: supabase/tests/3173_my_tasks_page.test.sql. Rollback: rollback/3173_my_tasks_page_down.sql.
create function public.my_tasks_page(
  p_queue text default 'open', p_status text default null, p_priority text default null, p_work_order text default null,
  p_project text default null, p_due_by date default null, p_search text default null, p_today date default null,
  p_page integer default 1, p_size integer default 50)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  with mine as materialized (
    select t.id, t.name, t.status, t.priority, t.project_id, t.work_order_id, t.end_date,
           p.name as project_name, p.short_name as project_short_name, w.wo_number, w.title as wo_title,
           row_number() over (order by t.created_at, t.id) as n,
           coalesce(t.status <> 'Done' and t.end_date < coalesce(p_today, (select public.org_today((select public.auth_org_id())))), false) as late
      from public.tasks t
      left join public.projects p on p.id = t.project_id
      left join public.work_orders w on w.id = t.work_order_id
     where t.assignee_id = (select auth.uid()) and t.tombstoned_at is null
  ), asked as materialized (
    select lower(btrim(coalesce(p_search, ''))) as needle,
           (select p_project where exists (select 1 from mine m where m.project_id::text = p_project)) as project,
           least(greatest(coalesce(p_size, 50), 1), 100) as size
  ), kept as materialized (
    select m.* from mine m cross join asked a
     where (m.status = 'Done') = (p_queue is not distinct from 'completed')
       and (p_queue is distinct from 'overdue' or m.late)
       and (p_status is null or m.status::text = p_status)
       and (p_priority is null or m.priority::text = p_priority)
       and (p_work_order is null or coalesce(m.work_order_id::text, 'none') = p_work_order)
       and (a.project is null or m.project_id::text = a.project)
       and (p_due_by is null or m.status = 'Done' or m.end_date <= p_due_by)
       and (a.needle = ''
            or strpos(lower(m.name), a.needle) > 0
            or strpos(lower(coalesce(m.project_name, '')), a.needle) > 0
            or strpos(lower(coalesce(m.project_short_name, '')), a.needle) > 0
            or strpos(lower(coalesce(nullif(m.wo_number, '') || ' · ', '') || coalesce(m.wo_title, '')), a.needle) > 0)
  ), page as materialized (
    select k.id, k.project_id, row_number() over (order by k.late desc, k.end_date nulls last, k.n) as place
      from kept k
     order by place
    offset (greatest(coalesce(p_page, 1), 1)::bigint - 1) * (select size from asked) limit (select size from asked)
  )
  select jsonb_build_object(
    'total', (select count(*) from kept),
    'late', (select count(*) from kept where late),
    'all', (select count(*) from mine),
    'open', (select count(*) from mine where status <> 'Done'),
    'done', (select count(*) from mine where status = 'Done'),
    'projects', (select coalesce(jsonb_agg(jsonb_build_object('id', x.project_id, 'name', x.project_name, 'short_name', x.project_short_name) order by x.first_n), '[]'::jsonb)
                   from (select m.project_id, m.project_name, m.project_short_name, min(m.n) as first_n
                           from mine m where m.project_name is not null group by 1, 2, 3) x),
    'work_orders', (select coalesce(jsonb_agg(jsonb_build_object('id', x.work_order_id, 'wo_number', x.wo_number, 'title', x.wo_title) order by x.first_n), '[]'::jsonb)
                      from (select m.work_order_id, m.wo_number, m.wo_title, min(m.n) as first_n
                              from mine m where m.wo_title is not null group by 1, 2, 3) x),
    'project_order', (select coalesce(jsonb_agg(x.project_id order by x.worst nulls last, x.soonest nulls last, x.first_n), '[]'::jsonb)
                        from (select k.project_id, min(k.end_date) filter (where k.late) as worst, min(k.end_date) as soonest, min(k.n) as first_n
                                from kept k group by k.project_id) x
                       where exists (select 1 from page g where g.project_id is not distinct from x.project_id)),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object(
               'id', t.id, 'name', t.name, 'status', t.status, 'proof_required', t.proof_required, 'assignee_id', t.assignee_id,
               'project_id', t.project_id, 'meeting_id', t.meeting_id, 'work_order_id', t.work_order_id,
               'start_date', t.start_date, 'end_date', t.end_date, 'priority', t.priority, 'archived_at', t.archived_at,
               'procurement_id', t.procurement_id, 'expense_claim_id', t.expense_claim_id, 'material_request_id', t.material_request_id,
               'expiry_document_id', t.expiry_document_id, 'closed_by_record_type', t.closed_by_record_type,
               'closed_by_record_status', t.closed_by_record_status,
               'work_order', case when m.wo_title is not null then jsonb_build_object('wo_number', m.wo_number, 'title', m.wo_title) end,
               'project', case when m.project_name is not null then jsonb_build_object('name', m.project_name, 'short_name', m.project_short_name) end)
               order by g.place), '[]'::jsonb)
               from page g join mine m on m.id = g.id join public.tasks t on t.id = g.id))
$$;
revoke all on function public.my_tasks_page(text, text, text, text, text, date, text, date, integer, integer) from public, anon;
grant execute on function public.my_tasks_page(text, text, text, text, text, date, text, date, integer, integer) to authenticated;
