-- 3042_work_order_plan_readers_count_total_once_down.sql — reverse 3042.
-- Guarded: refuse when a reader was replaced after 3042, then put back the bodies 3042 replaced, every line as it was
-- (2780, 2874, 2959, 2779). Run this before the 3040 rollback, which refuses while a reader still names category_id.
-- After this rollback a reader sums a category portion with the total again; the 3040 rollback refuses while any
-- portion exists, so roll both back together.
do $$
declare v record; v_oid regprocedure; v_src text;
begin
  for v in select * from (values
    ('public.work_order_section_rollup(uuid)', 'e1c5bb448e1e8df925ef5e0e0cc78fe5'),
    ('public.work_order_dashboard_costs(uuid[])', '76369efed09610b43d9b380df2db052d'),
    ('public.project_work_order_panels(uuid,boolean,boolean,boolean)', '74193d742710debcbef1e5975f5ff025'),
    ('public.project_plan_actual_sources(uuid[])', '0607b44f2bb89271cb89e0ab313abb65')) as checks(signature, expected) loop
    v_oid := to_regprocedure(v.signature);
    if v_oid is null then raise exception '3042 rollback: function missing: %', v.signature; end if;
    select prosrc into v_src from pg_proc where oid = v_oid;
    if md5(v_src) is distinct from v.expected then
      raise exception '3042 rollback: function changed after 3042: %', v.signature;
    end if;
  end loop;
end $$;

create or replace function public.work_order_section_rollup(p_work_order_id uuid)
  returns table (
    section_id uuid, code text, name text, location_note text, foreman_id uuid, readiness text, readiness_note text,
    sort_order integer, archived_at timestamptz,
    direct_budget numeric, indirect_budget numeric, equipment_hours numeric, crew_hours numeric,
    tasks_total integer, tasks_done integer, crews_today integer)
  language sql stable security invoker set search_path = public, pg_temp as $$
  with s as (
    select x.id, x.code, x.name, x.location_note, x.foreman_id, x.readiness, x.readiness_note, x.sort_order, x.archived_at
      from public.work_order_sections x where x.work_order_id = p_work_order_id
  ),
  keys as (
    select s.id as sid, s.code, s.name, s.location_note, s.foreman_id, s.readiness, s.readiness_note, s.sort_order, s.archived_at from s
    union all
    select null::uuid, null, null, null, null::uuid, null, null, null::integer, null::timestamptz where exists (select 1 from s)
  ),
  plan as (
    select l.section_id as sid, l.kind, sum(l.value) as v
      from public.work_order_plan_lines l where l.work_order_id = p_work_order_id group by l.section_id, l.kind
  ),
  tk as (
    select t.section_id as sid, count(*)::integer as total, (count(*) filter (where t.status = 'Done'))::integer as done
      from public.tasks t
     where t.work_order_id = p_work_order_id and t.archived_at is null and t.tombstoned_at is null
       and not exists (
         select 1 from public.tasks c
          where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null
       )
     group by t.section_id
  ),
  cr as (
    select c.section_id as sid, count(*)::integer as n
      from public.work_order_crews c
     where c.work_order_id = p_work_order_id and (now() at time zone coalesce((select o.default_timezone from public.organizations o where o.id = public.auth_org_id()), 'UTC'))::date between c.valid_from and coalesce(c.valid_to, 'infinity'::date)
     group by c.section_id
  )
  select k.sid, k.code, k.name, k.location_note, k.foreman_id, k.readiness, k.readiness_note, k.sort_order, k.archived_at,
         (select p.v from plan p where p.sid is not distinct from k.sid and p.kind = 'direct_budget'),
         (select p.v from plan p where p.sid is not distinct from k.sid and p.kind = 'indirect_budget'),
         (select p.v from plan p where p.sid is not distinct from k.sid and p.kind = 'equipment_hours'),
         (select p.v from plan p where p.sid is not distinct from k.sid and p.kind = 'crew_hours'),
         coalesce((select t.total from tk t where t.sid is not distinct from k.sid), 0),
         coalesce((select t.done from tk t where t.sid is not distinct from k.sid), 0),
         coalesce((select c.n from cr c where c.sid is not distinct from k.sid), 0)
    from keys k
   order by (k.sid is null), k.sort_order, k.code
$$;

create or replace function public.work_order_dashboard_costs(p_project_ids uuid[])
returns jsonb
language plpgsql stable security invoker
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if public.actor_is_light() or not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return (
    with orders as materialized (
      select w.id, w.project_id, w.currency
        from public.work_orders w
       where w.org_id = public.auth_org_id() and (p_project_ids is null or w.project_id = any(p_project_ids))
         and (p_project_ids is not null or public.project_money_in_scope(w.project_id))
    ), projects as (
      select distinct project_id from orders
    ), costs as materialized (
      select p.project_id, c.work_order_id, c.currency, c.amount
        from projects p
        cross join lateral public.work_order_cost_amounts(p.project_id) c
       where c.reason in ('counted', 'unresolved-direct') and c.work_order_id is not null
    ), direct as (
      select w.id,
             case when count(c.amount) = count(*) then sum(c.amount::numeric) end as amount
        from orders w
        join costs c on c.project_id = w.project_id and c.work_order_id = w.id and c.currency = w.currency
       group by w.id
    ), plan as (
      select w.id, sum(l.value) as amount
        from orders w
        join public.work_order_plan_lines l on l.project_id = w.project_id and l.work_order_id = w.id
       where l.kind = 'direct_budget'
       group by w.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'workOrderId', w.id,
      'currency', w.currency,
      'direct', case when d.id is null then '0.00' else round(d.amount, 2)::text end,
      'plan', round(p.amount, 2)::text
    )), '[]'::jsonb)
      from orders w
      left join direct d on d.id = w.id
      left join plan p on p.id = w.id
  );
end
$$;

create or replace function public.project_work_order_panels(
  p_project_id uuid,
  p_include_cost boolean default false,
  p_include_discipline boolean default false,
  p_include_revenue boolean default false
) returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public, pg_temp
as $fn$
declare
  v_cost boolean := coalesce(p_include_cost, false);
  v_disc boolean := coalesce(p_include_discipline, false);
  v_rev boolean := coalesce(p_include_revenue, false);
begin
  if p_project_id is null then
    raise exception 'project_work_order_panels: project is required' using errcode = '22004';
  end if;

  return jsonb_build_object(
    -- The plan-versus-actual roll-up's own work-order rows: the same facts it reads off the record. Only a caller the
    -- plan panel reads for gets them (and the money rows below): every section here is money.
    'workOrders', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'wo_number', w.wo_number, 'title', w.title, 'status', w.status, 'currency', w.currency
      ) order by w.id), '[]'::jsonb)
      from public.work_orders w
      where w.project_id = p_project_id
    ) end,
    -- The shipped per-work-order billing view (the page's own revenue read; the caller's RLS scopes it).
    'billing', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      from public.work_order_billing b
      where b.project_id = p_project_id
    ) end,
    'costAmounts', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      from public.work_order_cost_amounts(p_project_id) c
    ) end,
    'planLines', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'work_order_id', p.work_order_id, 'section_id', p.section_id, 'discipline_id', p.discipline_id,
        'kind', p.kind, 'value', p.value::text, 'note', p.note
      ) order by p.id), '[]'::jsonb)
      from public.work_order_plan_lines p
      where p.project_id = p_project_id
    ) end,
    'sharedSplit', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'percent', s.percent)
        order by s.work_order_id), '[]'::jsonb)
      from public.project_shared_cost_splits s
      where s.project_id = p_project_id
    ) end,
    -- The project-finances projection the plan roll-up takes its project revenue from.
    'finances', case when v_cost then (select public.get_project_finances(p_project_id)) end,
    'disciplines', case when v_disc then (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
        order by d.name, d.code), '[]'::jsonb)
      from public.cost_disciplines d
      where d.org_id = public.auth_org_id() and d.archived_at is null
    ) end,
    'disciplineRevenue', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_discipline_revenue(p_project_id) r
    ) end,
    'earnedBilled', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_work_order_earned_billed(p_project_id) r
    ) end,
    -- The organisation's own switches these panels gate on (the same rows and function their hooks read).
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', case when v_rev then (
      select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      from public.org_revenue_plan_settings s
      where s.org_id = public.auth_org_id()
    ) end,
    'revenuePlan', case when v_rev then (select public.project_revenue_plan_vs_actual(p_project_id, null)) end,
    'dailyTarget', case when v_rev then (select public.project_daily_target_vs_actual(p_project_id, null)) end
  );
end
$fn$;

create or replace function public.project_plan_actual_sources(p_project_ids uuid[])
returns table(project_id uuid, sources jsonb)
language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare
  v_id uuid;
  v_ids uuid[];
  v_missing boolean;
  v_source text;
  v_data jsonb;
  v_sources jsonb;
  v_restricted boolean;
begin
  if cardinality(p_project_ids) > 10000 then
    raise exception 'project selection exceeds 10000 entries' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct x order by x), '{}'::uuid[]) into v_ids
    from unnest(coalesce(p_project_ids, '{}'::uuid[])) x where x is not null;
  if cardinality(v_ids) > 2048 then
    raise exception 'project selection exceeds 2048 projects' using errcode = '22023';
  end if;
  foreach v_id in array v_ids loop
    v_sources := '{}'::jsonb;
    v_restricted := false;
    v_missing := false;
    foreach v_source in array array['orders','billing','money','finances','plans','split'] loop
      if v_restricted and v_source in ('plans','split') then
        v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', '[]'::jsonb));
        continue;
      end if;
      begin
        case v_source
        when 'orders' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data
          from (select id, wo_number, title, status, currency from public.work_orders w where w.project_id = v_id) q;
        when 'billing' then
          select coalesce(jsonb_agg(to_jsonb(q)), '[]'::jsonb) into v_data
          from (select work_order_id, b.project_id, status, currency, order_net, invoiced, pending, paid,
                       remaining, figures_complete, line_count, unpaid_count
                  from public.work_order_billing b where b.project_id = v_id limit 501) q;
        when 'money' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.record_id, q.source), '[]'::jsonb) into v_data
            from public.work_order_cost_amounts(v_id) q;
        when 'finances' then
          v_data := public.get_project_finances(v_id);
        when 'plans' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.id), '[]'::jsonb) into v_data
          from (select id, work_order_id, section_id, discipline_id, kind, value::text, note
                  from public.work_order_plan_lines p where p.project_id = v_id) q;
        when 'split' then
          select coalesce(jsonb_agg(to_jsonb(q) order by q.work_order_id), '[]'::jsonb) into v_data
          from (select work_order_id, percent from public.project_shared_cost_splits s where s.project_id = v_id) q;
        end case;
        v_sources := v_sources || jsonb_build_object(v_source, jsonb_build_object('data', v_data));
      exception when others then
        v_sources := v_sources || jsonb_build_object(v_source,
          jsonb_build_object('error', jsonb_build_object('code', sqlstate, 'message', sqlerrm)));
        if v_source = 'money' then
          v_restricted := true;
          v_missing := sqlstate = 'P0002';
        end if;
      end;
    end loop;
    if v_missing then
      v_sources := v_sources || jsonb_build_object('orders', jsonb_build_object('data', '[]'::jsonb),
        'billing', jsonb_build_object('data', '[]'::jsonb));
    end if;
    project_id := v_id;
    sources := v_sources;
    return next;
  end loop;
end;
$$;
