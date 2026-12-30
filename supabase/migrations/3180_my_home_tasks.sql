-- 3180_my_home_tasks.sql (#2970): the homes read their task counts and first rows, not every task ever written.
-- task_is_open, task_is_late and task_is_due_by are the one rule for these words. My Tasks (my_tasks_page) and the homes both use them.
-- my_home_tasks is the one task read of a full account's home, under the caller's own row rules (security invoker):
--   today: the day the answer is for (the organisation's day unless one is given). late, due_today: exact counts of the caller's own tasks. rows: the five to draw, late ones by due date, then this week's in list order.
--   next: the five that come next, for a week with nothing due. An undated task comes first, as the home has always shown it.
--   projects: late tasks of each project the caller manages (project id to count; a project without late tasks is left out).
-- my_home (the phone home) and my_home_needs no longer carry finished tasks, which no screen counted or drew. The current app no longer
-- uses the task rows of my_home_needs. They stay, so an app version that is still open during the release keeps its counts.
-- No permission, grant or security setting of an existing function changes.
-- Test: supabase/tests/3180_my_home_tasks.test.sql. Rollback: rollback/3180_my_home_tasks_down.sql.
-- drops: my_tasks_page(text,text,text,text,text,date,text,date,integer,integer) | "coalesce(t.status <> 'Done' and t.end_date < coalesce(p_today, (select public.org_today((select public.auth_org_id())))), false) as late" | the same rule, from task_is_late
-- drops: my_tasks_page(text,text,text,text,text,date,text,date,integer,integer) | "where (m.status = 'Done') = (p_queue is not distinct from 'completed')" | the same rule, from task_is_open
-- drops: my_tasks_page(text,text,text,text,text,date,text,date,integer,integer) | "and (p_due_by is null or m.status = 'Done' or m.end_date <= p_due_by)" | the same rule, from task_is_due_by
-- drops: my_tasks_page(text,text,text,text,text,date,text,date,integer,integer) | "'open', (select count(*) from mine where status <> 'Done')," | the same rule, from task_is_open
-- drops: my_tasks_page(text,text,text,text,text,date,text,date,integer,integer) | "'done', (select count(*) from mine where status = 'Done')," | the same rule, from task_is_open
-- drops: my_home() | "where t.org_id = v_org and t.assignee_id = v_uid and t.archived_at is null" | finished tasks go: the phone home never draws them
-- drops: my_home_needs(user_role,boolean) | "and t.tombstoned_at is null and t.archived_at is null;" | only late tasks are counted from these rows
-- drops: my_home_needs(user_role,boolean) | "where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null;" | only open tasks are counted from these rows

create function public.task_is_open(p_status public.task_status) returns boolean
language sql immutable parallel safe
as $$ select p_status <> 'Done'::public.task_status $$;
create function public.task_is_late(p_status public.task_status, p_end date, p_today date) returns boolean
language sql immutable parallel safe
as $$ select coalesce(p_status <> 'Done'::public.task_status and p_end < p_today, false) $$;
create function public.task_is_due_by(p_status public.task_status, p_end date, p_day date) returns boolean
language sql immutable parallel safe
as $$ select coalesce(p_status <> 'Done'::public.task_status and p_end <= p_day, false) $$;

create function public.my_home_tasks(p_today date default null)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
  with day as materialized (
    select d.today, d.today + 7 - extract(isodow from d.today)::integer as week_end
      from (select coalesce(p_today, (select public.org_today((select public.auth_org_id())))) as today) d
  ), mine as materialized (
    select t.id, t.name, t.project_id, t.end_date, t.created_at, d.today,
           public.task_is_late(t.status, t.end_date, d.today) as late,
           public.task_is_due_by(t.status, t.end_date, d.week_end) as this_week
      from public.tasks t cross join day d
     where t.assignee_id = (select auth.uid()) and t.tombstoned_at is null and public.task_is_open(t.status)
  ), picked as materialized (
    (select 'rows' as list, m.*, row_number() over (order by m.late desc, case when m.late then m.end_date end, m.created_at, m.id) as place
       from mine m where m.this_week order by place limit 5)
    union all
    (select 'next', m.*, row_number() over (order by m.end_date nulls first, m.created_at, m.id) as place
       from mine m order by place limit 5)
  ), drawn as (
    select k.list, jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'end_date', k.end_date, 'project_id', k.project_id,
             'project', case when p.id is not null then jsonb_build_object('name', p.name, 'short_name', p.short_name) end) order by k.place) as items
      from picked k left join public.projects p on p.id = k.project_id
     group by k.list
  )
  select jsonb_build_object(
    'today', (select today from day),
    'late', (select count(*) from mine where late),
    'due_today', (select count(*) from mine where end_date = today),
    'rows', coalesce((select items from drawn where list = 'rows'), '[]'::jsonb),
    'next', coalesce((select items from drawn where list = 'next'), '[]'::jsonb),
    'projects', (select coalesce(jsonb_object_agg(x.project_id, x.n), '{}'::jsonb)
                   from (select t.project_id, count(*) as n
                           from public.projects p join public.tasks t on t.project_id = p.id cross join day d
                          where p.project_manager_id = (select auth.uid()) and t.tombstoned_at is null and t.archived_at is null
                            and public.task_is_late(t.status, t.end_date, d.today)
                          group by t.project_id) x))
$$;

revoke all on function public.task_is_open(public.task_status) from public, anon;
revoke all on function public.task_is_late(public.task_status, date, date) from public, anon;
revoke all on function public.task_is_due_by(public.task_status, date, date) from public, anon;
revoke all on function public.my_home_tasks(date) from public, anon;
grant execute on function public.task_is_open(public.task_status) to authenticated;
grant execute on function public.task_is_late(public.task_status, date, date) to authenticated;
grant execute on function public.task_is_due_by(public.task_status, date, date) to authenticated;
grant execute on function public.my_home_tasks(date) to authenticated;

CREATE OR REPLACE FUNCTION public.my_tasks_page(p_queue text DEFAULT 'open'::text, p_status text DEFAULT NULL::text, p_priority text DEFAULT NULL::text, p_work_order text DEFAULT NULL::text, p_project text DEFAULT NULL::text, p_due_by date DEFAULT NULL::date, p_search text DEFAULT NULL::text, p_today date DEFAULT NULL::date, p_page integer DEFAULT 1, p_size integer DEFAULT 50)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  with mine as materialized (
    select t.id, t.name, t.status, t.priority, t.project_id, t.work_order_id, t.end_date,
           p.name as project_name, p.short_name as project_short_name, w.wo_number, w.title as wo_title,
           row_number() over (order by t.created_at, t.id) as n,
           public.task_is_late(t.status, t.end_date, coalesce(p_today, (select public.org_today((select public.auth_org_id()))))) as late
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
     where public.task_is_open(m.status) = (p_queue is distinct from 'completed')
       and (p_queue is distinct from 'overdue' or m.late)
       and (p_status is null or m.status::text = p_status)
       and (p_priority is null or m.priority::text = p_priority)
       and (p_work_order is null or coalesce(m.work_order_id::text, 'none') = p_work_order)
       and (a.project is null or m.project_id::text = a.project)
       and (p_due_by is null or not public.task_is_open(m.status) or public.task_is_due_by(m.status, m.end_date, p_due_by))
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
    'open', (select count(*) from mine where public.task_is_open(status)),
    'done', (select count(*) from mine where not public.task_is_open(status)),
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
$function$;

CREATE OR REPLACE FUNCTION public.my_home()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_org uuid := public.auth_org_id();
  v_today date;
  v_worker uuid;
begin
  if v_uid is null or v_org is null or not public.is_active_member() then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  v_today := public.equipment_org_today(v_org);
  select pe.id into v_worker from public.people pe where pe.profile_id = v_uid and pe.org_id = v_org limit 1;
  return jsonb_build_object(
    'today', v_today,
    'decider_role', (select o.phone_check_in_supervisor_role from public.organizations o where o.id = v_org),
    'tasks', coalesce((
      select jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'status', x.status, 'end_date', x.end_date,
                                          'project_id', x.project_id, 'project_name', x.project_name)
                       order by x.end_date nulls last, x.id)
        from (select t.id, t.name, t.status::text as status, t.end_date, t.project_id, p.name as project_name
                from public.tasks t join public.projects p on p.id = t.project_id
               where t.org_id = v_org and t.assignee_id = v_uid and t.archived_at is null and public.task_is_open(t.status)
               order by t.end_date nulls last, t.id) x), '[]'::jsonb),
    'work_orders', coalesce((
      select jsonb_agg(jsonb_build_object('work_order_id', y.work_order_id, 'title', y.title, 'project_name', y.project_name,
                                          'crew_id', y.crew_id, 'crew_name', y.crew_name, 'my_worker_id', y.my_worker_id,
                                          'is_controller', y.is_controller, 'has_area', y.has_area, 'area', y.area, 'check_in', y.check_in)
                       order by y.title, y.work_order_id)
        from (select w.id as work_order_id, w.title, p.name as project_name, c.id as crew_id, c.name as crew_name,
                     v_worker as my_worker_id,
                     (c.field_controller_id = v_uid) as is_controller, (w.area_lat is not null) as has_area,
                     -- 3095: the work order's check-in area, so the phone can say inside or outside before it sends (the database still decides)
                     case when w.area_lat is not null then jsonb_build_object('lat', w.area_lat, 'lng', w.area_lng, 'radius_m', w.area_radius_m) end as area,
                     -- 1552: what became of today's clock-in here, so the home can say so (the latest request today, else today's attendance)
                     coalesce(
                       (select case when q.status in ('recorded', 'approved') then jsonb_build_object('state', 'clocked_in', 'at', coalesce(q.decided_at, q.checked_in_at))
                                    when q.status in ('pending', 'approving') then jsonb_build_object('state', 'pending', 'at', q.checked_in_at, 'outcome', q.outcome, 'distance_m', q.distance_m)
                                    else jsonb_build_object('state', 'rejected', 'at', q.decided_at, 'reason', q.decision_reason,
                                                            'by', (select pr.full_name from public.profiles pr where pr.id = q.decided_by and pr.org_id = v_org)) end
                          from public.phone_check_ins q
                         where q.worker_id = v_worker and q.work_order_id = w.id and q.work_date = v_today
                         order by q.checked_in_at desc, q.id limit 1),
                       (select jsonb_build_object('state', 'clocked_in', 'at', a.recorded_at)
                          from public.attendance_days a
                         where a.worker_id = v_worker and a.work_order_id = w.id and a.work_date = v_today
                           and a.status = 'present' and a.phone_hours is not null)) as check_in
                from public.work_order_crews r
                join public.crews c on c.id = r.crew_id
                join public.work_orders w on w.id = r.work_order_id
                join public.projects p on p.id = w.project_id
               where r.org_id = v_org and v_today between r.valid_from and coalesce(r.valid_to, 'infinity'::date)
                 and w.status::text not in ('Closed', 'Cancelled')
                 and c.org_id = v_org
                 and (c.field_controller_id = v_uid
                      or exists (select 1 from public.crew_members m join public.people pw on pw.id = m.worker_id
                                  where m.crew_id = c.id and pw.profile_id = v_uid
                                    and v_today between m.valid_from and coalesce(m.valid_to, 'infinity'::date)))
               limit 100) y), '[]'::jsonb),
    'issues', coalesce((
      select jsonb_agg(jsonb_build_object('id', z.id, 'type', z.type, 'severity', z.severity, 'status', z.status,
                                          'incident_date', z.incident_date, 'description', z.description)
                       order by z.incident_date desc, z.id)
        from (select i.id, i.type, i.severity::text as severity, i.status::text as status, i.incident_date, i.description
                from public.incident_reports i
               where i.org_id = v_org and i.reported_by = v_uid
               order by i.incident_date desc, i.id) z), '[]'::jsonb)
  );
end $function$;

CREATE OR REPLACE FUNCTION public.my_home_needs(p_home_role user_role DEFAULT NULL::user_role, p_waits_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_sources jsonb := '{}'::jsonb;
  v_failed jsonb := '[]'::jsonb;
  v_entries jsonb := '[]'::jsonb;
  v_part jsonb;
  v_counts jsonb;
  v_tier text;
  v_home_role user_role := coalesce(p_home_role, public.auth_role());
  v_day date;
  v_projects uuid[];
  v_routes jsonb;
  v_ids uuid[];
begin
  if not public.is_active_member() or public.actor_is_light() or v_org is null or v_uid is null then
    raise exception 'Home queues require an active full member' using errcode = '42501';
  end if;
  -- Presentation may differ from the real role only for the existing demo Admin view-as control.
  if v_home_role is distinct from v_role and not (v_role = 'Admin' and exists (
    select 1 from public.organizations o where o.id = v_org and o.lifecycle_state = 'demo'
  )) then
    raise exception 'Home role is unavailable' using errcode = '42501';
  end if;

  -- Each source is isolated just as it was when it had its own HTTP request.
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', r.kind || ':' || r.record_id,
      'kind', r.kind, 'createdAt', r.created_at, 'row', jsonb_build_object(
      'kind', r.kind, 'recordId', r.record_id, 'projectId', r.project_id,
      'title', r.title, 'createdAt', r.created_at))), '[]') into v_part
    from public.my_waiting_decisions() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"database"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'material:' || r.request_id,
      'kind', 'material', 'createdAt', r.submitted_at, 'row', jsonb_build_object(
      'requestId', r.request_id, 'stepPosition', r.step_position, 'label', r.label))), '[]') into v_part
    from public.mrq_waiting_for_me() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"material"'::jsonb; end;

  -- Keep 1570's deliberate sole-active-member exception (also used by 2846).
  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'work_order_acceptance:' || r.id,
      'kind', 'work_order_acceptance', 'createdAt', r.prepared_at, 'row', to_jsonb(r))), '[]') into v_part
    from public.acceptances_awaiting_my_confirmation() r;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"work_order_acceptance"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'leave:' || r.id, 'kind', 'leave',
      'createdAt', r.start_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.leave_requests_visible() r where r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"leave"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'medical_release:' || r.id,
      'kind', 'medical_release', 'createdAt', r.release_date, 'row', to_jsonb(r))), '[]') into v_part
    from public.medical_releases_visible() r where r.status = 'Pending' and r.can_decide;
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"medical_release"'::jsonb; end;

  begin
    select coalesce(jsonb_agg(jsonb_build_object('key', 'timesheets:' || t.id,
      'kind', 'timesheets', 'createdAt', t.week_start_date, 'row', jsonb_build_object(
      'id', t.id, 'week_start_date', t.week_start_date, 'owner', jsonb_build_object('full_name', o.full_name)))
      order by t.week_start_date desc, t.id), '[]') into v_part
    from public.timesheets t join public.profiles o on o.id = t.user_id
    where t.org_id = v_org and t.status = 'Submitted' and t.user_id <> v_uid
      and (o.manager_id = v_uid or v_role = 'Admin' or (v_role = 'Executive' and o.manager_id is null));
    v_entries := v_entries || v_part;
  exception when others then v_failed := v_failed || '"timesheets"'::jsonb; end;

  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    begin
      if public.actor_may_see_prices_now() then
        select array_agg(p.id) into v_ids from public.procurements p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      else
        select array_agg(p.id) into v_ids from public.procurements_masked p
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid;
      end if;
      -- Route hints degrade to unrouted rows on their own failure, as attachApprovalRoutes does.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_procurement_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      with wanted as materialized (
        select p.id, p.title, p.total_value, p.currency, p.created_at, p.requested_by_id
        from public.procurements_masked p
        -- Both candidate sources retain the view's caller visibility and these predicates.
        where p.org_id = v_org and p.status = 'Requested' and p.requested_by_id is distinct from v_uid
          and p.id = any(v_ids)
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(procurement_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'procurement:' || w.id,
        'kind', 'procurement', 'createdAt', w.created_at, 'row', to_jsonb(w) ||
        jsonb_build_object('requested_by', jsonb_build_object('full_name', p.full_name))) order by w.id), '[]') into v_part
      from wanted w left join routes r on r.procurement_id = w.id
      left join public.profiles p on p.id = w.requested_by_id
      where r.route is null or r.route = 'flat'
        or (r.route = 'admin' and (v_role = 'Admin' or exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
        or (r.route in ('project', 'org') and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"procurement"'::jsonb; end;

    begin
      select array_agg(w.id) into v_ids from (
        select e.id from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      ) w;
      -- The expense hook likewise treats an unavailable route hint as a null route.
      begin
        v_routes := '[]'::jsonb;
        if cardinality(v_ids) > 0 then
          select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_routes
          from public.get_expense_claim_approval_routes(v_ids) r;
        end if;
      exception when others then v_routes := '[]'::jsonb; end;
      with wanted as materialized (
        select e.* from public.expense_claims e where e.org_id = v_org and e.status = 'Submitted'
        order by e.created_at desc, e.id desc
      ), routes as materialized (
        select r.* from jsonb_to_recordset(v_routes) as r(claim_id uuid, route text, approvers jsonb)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'expense:' || w.id, 'kind', 'expense',
        'createdAt', w.created_at, 'row', jsonb_build_object('claim', jsonb_build_object(
        'id', w.id, 'title', w.title, 'amount', w.amount, 'currency', w.currency,
        'claimant', jsonb_build_object('full_name', p.full_name), 'float', jsonb_build_object('currency', f.currency))))
        order by w.created_at desc, w.id desc), '[]') into v_part
      from wanted w left join routes r on r.claim_id = w.id
      left join public.profiles p on p.id = w.claimant_id
      left join public.imprest_floats f on f.id = w.imprest_float_id
      where w.claimant_id <> v_uid and (r.route is null or r.route = 'flat'
        or (r.route = 'admin' and v_role = 'Admin')
        or (r.route <> 'admin' and exists (
          select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)));
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"expense"'::jsonb; end;

    begin
      with plans as (
        select p.id, p.float_id, p.month, p.submitted_at, p.author_id, f.custodian_id
        from public.imprest_plans p join public.imprest_floats f on f.id = p.float_id
        where p.org_id = v_org and p.status = 'Submitted' order by p.submitted_at
      ), reps as (
        select r.id, r.float_id, r.number, r.requested_at, r.status, r.requested_by, r.approved_by, f.custodian_id
        from public.imprest_replenishments r join public.imprest_floats f on f.id = r.float_id
        where r.org_id = v_org and r.status in ('Requested', 'Approved') order by r.requested_at
      ), eligible as (
        select 'imprest:plan:' || p.id as key, p.submitted_at as created_at,
          jsonb_build_object('id', p.id, 'float_id', p.float_id, 'month', p.month) as row
        from plans p where p.author_id <> v_uid and p.custodian_id is distinct from v_uid
        union all
        select 'imprest:rep:' || r.id, r.requested_at,
          jsonb_build_object('id', r.id, 'float_id', r.float_id, 'number', r.number)
        from reps r where v_role in ('Admin', 'Finance') and r.requested_by <> v_uid
          and r.custodian_id is distinct from v_uid
          and (r.status = 'Requested' or r.approved_by is distinct from v_uid)
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', 'imprest',
        'createdAt', created_at, 'row', row)), '[]') into v_part from eligible;
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"imprest"'::jsonb; end;
  end if;

  if v_role in ('Admin', 'Finance') then
    begin
      select external_tier into v_tier from public.external_domain_ownership where domain = 'revenue' limit 1;
      with authors as materialized (
        select a.sales_invoice_id, bool_or(a.user_id = v_uid) as self_authored
        from public.sales_invoice_authors a group by a.sales_invoice_id
      )
      select coalesce(jsonb_agg(jsonb_build_object('key', 'invoice:' || s.id, 'kind', 'invoice',
        'createdAt', s.created_at, 'row', jsonb_build_object('id', s.id, 'pmo_number', s.pmo_number,
        'customer_name', c.name, 'amount', s.amount, 'tax_amount', s.tax_amount,
        'tax_treatment', s.tax_treatment, 'currency', s.currency)) order by s.invoice_date desc, s.id), '[]') into v_part
      from public.sales_invoices s left join authors a on a.sales_invoice_id = s.id
      left join public.companies c on c.id = s.customer_id
      where s.org_id = v_org and s.status = 'Draft' and s.paired_erp_invoice_id is null
        and ((v_tier is null and s.pmo_native is true) or (v_tier = 'odoo' and s.pmo_native is not true))
        and (s.author_user_id is not null or a.sales_invoice_id is not null)
        and s.author_user_id is distinct from v_uid and not coalesce(a.self_authored, false);
      v_entries := v_entries || v_part;
    exception when others then v_failed := v_failed || '"invoice"'::jsonb; end;
  end if;

  select coalesce(jsonb_object_agg(kind, n), '{}') into v_counts from (
    select e->>'kind' as kind, count(*) as n from jsonb_array_elements(v_entries) e group by e->>'kind'
  ) c;
  v_sources := jsonb_build_object('approvals', v_entries);
  -- The Engineer's separate decision card needs only this population; its personal sections keep their own bounded reads.
  if p_waits_only then
    return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
  end if;
  v_day := public.org_today(v_org);
  v_sources := v_sources || jsonb_build_object('organizationDay', v_day);
  begin
    select coalesce(jsonb_agg(to_jsonb(r)), '[]') into v_part from public.my_manpower_to_fill() r;
    v_sources := v_sources || jsonb_build_object('manpower', v_part);
  exception when others then v_failed := v_failed || '"manpower"'::jsonb; end;
  if v_home_role <> 'Engineer' then
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stageId', r.stage_id, 'claimId', r.claim_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'stepName', r.step_name,
      'dueOn', r.due_on, 'daysOver', r.days_over)), '[]') into v_part
    from public.my_waiting_billing_steps() r;
    v_sources := v_sources || jsonb_build_object('billingSteps', v_part);
  exception when others then v_failed := v_failed || '"billingSteps"'::jsonb; end;
  else
    v_sources := v_sources || jsonb_build_object('billingSteps', '[]'::jsonb);
  end if;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('stepId', r.step_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'stepName', r.step_name, 'startedOn', r.started_on, 'targetDays', r.target_days)), '[]') into v_part
    from public.my_waiting_work_order_steps() r;
    v_sources := v_sources || jsonb_build_object('woSteps', v_part);
  exception when others then v_failed := v_failed || '"woSteps"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('itemId', r.item_id, 'workOrderId', r.work_order_id,
      'projectId', r.project_id, 'projectName', r.project_name, 'workOrderLabel', r.work_order_label,
      'itemName', r.item_name, 'dueOn', r.due_on)), '[]') into v_part
    from public.my_waiting_closeout_items() r;
    v_sources := v_sources || jsonb_build_object('closeout', v_part);
  exception when others then v_failed := v_failed || '"closeout"'::jsonb; end;
  begin
    select coalesce(jsonb_agg(jsonb_build_object('workOrderId', r.work_order_id, 'projectId', r.project_id,
      'workOrderLabel', r.wo_label, 'itemCount', r.item_count)), '[]') into v_part
    from public.my_open_ahead_alerts() r;
    v_sources := v_sources || jsonb_build_object('materialAlerts', v_part);
  exception when others then v_failed := v_failed || '"materialAlerts"'::jsonb; end;

  if v_home_role in ('Admin', 'Executive', 'Finance') then
    -- The company home reads the executive dashboard itself; the at-risk facts use that read.
    begin
      -- Aggregate every visible open invoice. Only the optional row payload is bounded.
      with base as materialized (
        select s.id, s.status, s.currency, s.invoice_date, s.erp_due_date, s.received_date,
          s.erp_outstanding_amount as outstanding, c.erp_payment_terms_days as terms,
          coalesce(greatest(cr.held, 0), 0) as held,
          row_number() over (order by s.id) as rn
        from public.sales_invoices s
        left join public.companies c on c.id = s.customer_id
        left join public.sales_invoices pmo on pmo.paired_erp_invoice_id = s.id and pmo.org_id = s.org_id
        left join public.claim_retention cr on cr.claim_id = coalesce(pmo.id, s.id) and cr.org_id = s.org_id
        where s.org_id = v_org and s.status in ('Submitted', 'Unpaid') and s.paired_erp_invoice_id is null
      ), amounts as (
        select *, case when outstanding is null or outstanding::text in ('NaN', 'Infinity', '-Infinity') then null
          else floor(outstanding * 100 + 0.5) end as cents,
          case when held::text in ('NaN', 'Infinity', '-Infinity') then 0 else floor(held * 100 + 0.5) end as held_cents,
          case when received_date is not null then received_date + coalesce(terms, 30)
            when erp_due_date is not null then erp_due_date
            when invoice_date is not null then invoice_date + coalesce(terms, 30) end as due_date
        from base
      ), facts as materialized (
        select *, case when cents is null then null else greatest(0, least(held_cents, cents)) end as held_capped,
          -- 3115: a credit note or a settled balance (zero or below) is never overdue.
          case when due_date < v_day and (cents is null or cents > 0) and not (held_cents > 0 and cents is not null and cents - greatest(0, least(held_cents, cents)) = 0)
            then v_day - due_date end as days
        from amounts
      ), currencies as (
        select currency, sum(outstanding) filter (where cents is not null) as owed,
          count(*) filter (where cents is not null) as known,
          sum((cents - held_capped) / 100) filter (where days is not null and cents is not null) as overdue,
          count(*) filter (where days is not null and cents is not null) as overdue_known,
          sum(case when days is null then outstanding else held_capped / 100 end)
            filter (where cents is not null and (days is null or held_capped > 0)) as not_due,
          count(*) filter (where cents is not null and (days is null or held_capped > 0)) as not_due_known
        from facts group by currency
      )
      select jsonb_build_object(
        'rows', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', status, 'currency', currency,
          'invoice_date', invoice_date, 'erp_due_date', erp_due_date, 'received_date', received_date,
          'erp_outstanding_amount', outstanding, 'erp_payment_terms_days', terms, 'retention_held', held) order by id)
          from facts where rn <= 2000), '[]'::jsonb),
        'overdue', jsonb_build_object('count', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where days is not null and cents is null), 'oldestDays', max(days),
          'knownTotals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb)),
        'owed', jsonb_build_object('unknown', count(*) filter (where cents is null),
          'totals', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', owed) order by currency)
            from currencies where known > 0), '[]'::jsonb)),
        'receivables', jsonb_build_object('count', count(*) filter (where cents is null or cents > 0), 'overdueCount', count(*) filter (where days is not null),
          'unknownBalances', count(*) filter (where cents is null), 'oldestDays', max(days),
          'overdue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', overdue) order by currency)
            from currencies where overdue_known > 0), '[]'::jsonb),
          'notDue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'amount', not_due) order by currency)
            from currencies where not_due_known > 0), '[]'::jsonb))) into v_part from facts;
      v_sources := v_sources || jsonb_build_object('salesInvoices', v_part);
    exception when others then v_failed := v_failed || '"salesInvoices"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(jsonb_build_object('currency', r.currency, 'invoiceCount', r.invoice_count,
        'unknownCount', r.unknown_count, 'knownCount', r.known_count, 'knownTotal', r.known_total,
        'notDueCount', r.not_due_count, 'notDueTotal', r.not_due_total, 'overdueKnownCount', r.overdue_known_count,
        'overdueTotal', r.overdue_total, 'overdueCount', r.overdue_count, 'oldestDays', r.oldest_days)), '[]') into v_part
      from public.get_supplier_payables_totals(v_day) r;
      v_sources := v_sources || jsonb_build_object('supplierTotals', v_part);
    exception when others then v_failed := v_failed || '"supplierTotals"'::jsonb; end;
    begin
      v_part := public.get_unbilled_work_orders(8)::jsonb;
      v_sources := v_sources || jsonb_build_object('workOrders', jsonb_build_object(
        'totals', v_part->'totals', 'incompleteCount', v_part->'incomplete_count'));
    exception when others then v_failed := v_failed || '"workOrders"'::jsonb; end;
    begin
      v_sources := v_sources || jsonb_build_object('budgetReview', public.get_finance_budget_review());
    exception when others then v_failed := v_failed || '"budgetReview"'::jsonb; end;
  end if;

  if v_home_role = 'Project Manager' then
    begin
      -- The 2799 project rows and figures, with one grouped actuals read instead of
      -- invoking project_mapped_actuals once for every owned project.
      with owned as materialized (
        select p.*, o.default_currency
        from public.projects p join public.organizations o on o.id = p.org_id
        where p.org_id = v_org and p.project_manager_id = v_uid
      ), flag as materialized (
        select public.org_reads_erp_ledger() as erp,
          coalesce(public.holds_spend_approval_authority(v_role), false) as holds
      ), active_versions as materialized (
        select v.* from public.budget_versions v join owned p on p.id = v.project_id
        where v.status = 'Active'
      ), latest_budget as (
        select distinct on (v.project_id) v.project_id, v.currency
        from active_versions v order by v.project_id, v.version desc, v.created_at desc, v.id desc
      ), budget_lines as materialized (
        select v.project_id, li.category, li.budgeted_amount
        from active_versions v join public.budget_line_items li on li.budget_version_id = v.id
      ), budgets as (
        select project_id, sum(budgeted_amount) as amount from budget_lines group by project_id
      ), pma as materialized (
        select a.* from (select null::text as fiscal_year where (select erp from flag)) gated
        cross join lateral public.project_mapped_actuals_all(gated.fiscal_year) a
        join owned p on p.id = a.project_id
      ), actuals as (
        select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
          sum(actuals_to_date) as spent,
          count(*) filter (where mapped and actuals_to_date is not null)::int as coverage_count,
          count(*) filter (where mapped)::int as coverage_total
        from pma group by project_id
      ), category_coverage as (
        select r.project_id, count(r.category) as n, count(ok.category) as n_ok
        from (select distinct project_id, category from budget_lines) r
        left join pma ok on ok.project_id = r.project_id and ok.category = r.category
          and ok.mapped and ok.actuals_to_date is not null
        group by r.project_id
      ), pmo_spent as materialized (
        select s.project_id, s.spent, s.spent_complete
        from public.project_pmo_positions(coalesce((select array_agg(id) from owned), '{}')) s
        where not (select erp from flag)
      ), owned_invoices as materialized (
        select si.* from public.sales_invoices si join owned p on p.id = si.project_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null
      ), billed_work as (
        select si.project_id, si.currency, sum(w.net + w.recovery) as revenue,
          bool_or(w.net is null or w.recovery is null
            or w.net::text in ('NaN','Infinity','-Infinity')
            or w.recovery::text in ('NaN','Infinity','-Infinity')) as incomplete
        from public.sales_invoice_work_billed w
        join owned_invoices si on si.id = w.id and si.org_id = w.org_id
        where si.org_id = v_org and si.status in ('Submitted','Unpaid','Paid')
          and coalesce(si.erp_docstatus, 1) <> 2 and si.erp_cancelled_at is null and not w.is_down_payment
        group by si.project_id, si.currency
      ), billed as (
        select p.id, max(bw.revenue) filter (where bw.currency = p.currency) as revenue,
          coalesce(bool_or(bw.incomplete) filter (where bw.currency = p.currency), false)
            or coalesce(bool_or(bw.currency <> p.currency), false) as incomplete
        from owned p left join billed_work bw on bw.project_id = p.id group by p.id, p.currency
      ), rows as (
        select p.id, p.name, p.short_name, coalesce(nullif(btrim(c.short_name), ''), c.name) as client_name,
          p.contract_value, p.currency, p.status, b.amount as budget, lb.currency as budget_currency,
          case when f.erp then p.default_currency else p.currency end as actual_currency,
          case when not f.erp then ps.spent_complete
            when lb.project_id is null then coalesce(a.n > 0 and a.all_ok, false) and f.holds
            else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
          case when f.erp then case when p.default_currency = p.currency then a.spent end
            else ps.spent end as spent,
          f.erp as ledger_owned,
          case when f.erp then coalesce(a.coverage_count, 0) else 1 end as actual_coverage_count,
          case when f.erp then coalesce(a.coverage_total, 0) else 1 end as actual_coverage_total,
          bw.revenue as billed_revenue, bw.incomplete as billed_incomplete
        from owned p cross join flag f left join public.companies c on c.id = p.client_id
        left join latest_budget lb on lb.project_id = p.id
        left join budgets b on b.project_id = p.id
        left join actuals a on a.project_id = p.id
        left join category_coverage cc on cc.project_id = p.id
        left join pmo_spent ps on ps.project_id = p.id
        left join billed bw on bw.id = p.id
      )
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'name', p.name, 'short_name', p.short_name, 'client_name', p.client_name,
        'contract_value', p.contract_value, 'currency', p.currency, 'status', p.status,
        'budget', p.budget, 'budget_currency', p.budget_currency, 'spent', p.spent,
        'actual_currency', p.actual_currency, 'actual_complete', p.actual_complete,
        'actual_coverage_count', p.actual_coverage_count, 'actual_coverage_total', p.actual_coverage_total,
        'realized_margin', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency or p.billed_incomplete
          then null else coalesce(p.billed_revenue, 0) - p.spent end,
        'realized_margin_pct', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          or p.billed_incomplete or coalesce(p.billed_revenue, 0) <= 0 then null
          else (p.billed_revenue - p.spent) / p.billed_revenue end,
        'contract_remaining', case when p.spent is null or not p.actual_complete or p.actual_currency <> p.currency
          then null else p.contract_value - p.spent end
      ) order by p.name), '[]') into v_part from rows p;
      v_sources := v_sources || jsonb_build_object('pmProjects', v_part);
      select array_agg((p->>'id')::uuid) into v_projects from jsonb_array_elements(v_part) p;
    exception when others then v_failed := v_failed || '"pmProjects"'::jsonb; end;
    if v_projects is not null then
      begin
        select coalesce(jsonb_object_agg(r.project_id, jsonb_build_object(
          'projectId', r.project_id, 'ledgerBasis', r.ledger_basis, 'currency', r.currency,
          'budgetCurrency', r.budget_currency, 'activeBudgetAmount', r.active_budget_amount,
          'spent', r.spent, 'openCommitment', r.open_commitment, 'consumption', r.consumption,
          'complete', r.complete, 'usedRatio', r.used_ratio, 'usedPercent', r.used_percent,
          'consumptionVariance', r.consumption_variance, 'riskEligible', r.risk_eligible, 'atRisk', r.at_risk)), '{}') into v_part
        from public.project_budget_positions(v_projects) r;
        v_sources := v_sources || jsonb_build_object('pmBudgetPositions', v_part);
      exception when others then v_failed := v_failed || '"pmBudgetPositions"'::jsonb; end;
      begin
        select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'project_id', t.project_id,
          'status', t.status, 'end_date', t.end_date) order by t.id), '[]') into v_part
        from public.tasks t where t.org_id = v_org and t.project_id = any(v_projects)
          and t.tombstoned_at is null and t.archived_at is null and public.task_is_late(t.status, t.end_date, v_day);
        v_sources := v_sources || jsonb_build_object('projectTasks', v_part);
      exception when others then v_failed := v_failed || '"projectTasks"'::jsonb; end;
    else
      v_sources := v_sources || jsonb_build_object('pmBudgetPositions', '{}'::jsonb, 'projectTasks', '[]'::jsonb);
    end if;
  end if;
  if v_home_role = 'Engineer' then
    begin
      with sheets as materialized (
        select * from public.timesheets t where t.org_id = v_org and t.user_id = v_uid
      ), entries as (
        select e.timesheet_id, jsonb_agg(to_jsonb(e) || jsonb_build_object('project',
          jsonb_build_object('name', p.name, 'short_name', p.short_name, 'code', p.code))) as rows
        from public.timesheet_entries e join sheets s on s.id = e.timesheet_id
        left join public.projects p on p.id = e.project_id group by e.timesheet_id
      )
      select coalesce(jsonb_agg(to_jsonb(s) || jsonb_build_object('entries', coalesce(e.rows, '[]'::jsonb),
        'rejecter', case when r.id is null then null else jsonb_build_object('full_name', r.full_name) end)
        order by s.week_start_date desc, s.id), '[]') into v_part
      from sheets s left join entries e on e.timesheet_id = s.id left join public.profiles r on r.id = s.rejected_by;
      v_sources := v_sources || jsonb_build_object('ownTimesheets', v_part);
    exception when others then v_failed := v_failed || '"ownTimesheets"'::jsonb; end;
    begin
      select coalesce(jsonb_agg(to_jsonb(t) || jsonb_build_object('project_name', p.name,
        'project_short_name', p.short_name, 'work_order', case when w.id is null then null else
        jsonb_build_object('wo_number', w.wo_number, 'title', w.title) end) order by t.created_at, t.id), '[]') into v_part
      from public.tasks t left join public.projects p on p.id = t.project_id
      left join public.work_orders w on w.id = t.work_order_id
      where t.org_id = v_org and t.assignee_id = v_uid and t.tombstoned_at is null and public.task_is_open(t.status);
      v_sources := v_sources || jsonb_build_object('myTasks', v_part);
    exception when others then v_failed := v_failed || '"myTasks"'::jsonb; end;
    begin
      select jsonb_build_object('rows', coalesce(jsonb_agg(to_jsonb(e)), '[]')) into v_part from (
        select e.id, e.claimant_id, e.status from public.expense_claims e
        where e.org_id = v_org and e.status = 'Rejected' order by e.created_at desc, e.id desc
      ) e;
      v_sources := v_sources || jsonb_build_object('expenseClaims', v_part);
    exception when others then v_failed := v_failed || '"expenseClaims"'::jsonb; end;
  end if;
  return jsonb_build_object('sources', v_sources, 'failed', v_failed, 'counts', v_counts);
end $function$;
