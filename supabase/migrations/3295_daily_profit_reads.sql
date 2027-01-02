-- 3295_daily_profit_reads.sql — daily profit: the page of one project, the projects side by side and the left-out list.
-- Each read asks for the pay right once and builds its answer for it (REQ-29, INV-4). Without the pay right:
--   no unused amount leaves the database, of a day, of a group or of the period. The counts of people and machines stay;
--   a people group is a total per project and day with a head count, and no hours;
--   the left-out list reads no rate at all. It holds each own person who has no home project on any day of the period, with the one reason
--   'no_home'. The page shows the count of that list, so a change of a rate changes nothing that this reader sees.
--
-- A day after today, in the time zone of the organisation, does not count. dp_read_days ends each period at today, and every read takes its
-- period from it. So a period in progress has no row after today, and a period that starts after today has no day, zero totals, no average and
-- no trend. A monthly cost is still divided by the working days of its whole month.
--
-- Period rules. The totals add every day of the period, because the money was spent. Average, best day, worst day and loss days use counted days
-- only. When one day could not be read, the totals are null and failedDays says why: no partial sum (REQ-43). A project in another currency than
-- the organisation has no totals, and it adds nothing to the total of the list.
-- The trend is the average of the last 7 counted working days up to the end of the period, or up to today when the period ends later. It reads the period, and at least the 28 days before its
-- end, so it also works early in a month (REQ-36).
-- The list holds the readable projects that are on hand or internal and not archived, each readable project with a site report in the period, and
-- each readable project that the caller named.
-- With "days": true the list also gives the days of each project and the pay right of the reader. The export asks for it, and the
-- screen does not (REQ-42). One pass of dp_period reads the days of all projects, and dp_day_json masks them as it does on the page.
--
-- get_dp_bill_covers answers for the section "Days of this bill" (REQ-26): the days of the bill, and the lines of its purchase that are fuel. The
-- person who may record the bill may not be a reader of the daily profit settings, so the answer names the lines and no setting.
--
-- New internal functions: dp_read_date, dp_read_period, dp_read_days, dp_read_project, dp_unused_counts, dp_day_json, dp_period, dp_left_out_seen.
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3295_daily_profit_reads_down.sql.
--
-- The empty body of 3271 goes:
-- drops: get_dp_bill_covers(uuid) | "return (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'groupKey', c.group_key, 'assetId', c.asset_id, 'coverFrom', c.cover_from, 'coverTo', c.cover_to)" | the same rows stand under the key covers
-- drops: get_dp_bill_covers(uuid) | "order by c.cover_from, c.group_key, c.id), '[]'::jsonb)" | the same order stands under the key covers
-- drops: get_dp_bill_covers(uuid) | "from public.dp_bill_covers c where c.invoice_id = p_invoice);" | the same read stands under the key covers
-- drops: daily_profit_left_out(jsonb) | "declare v_pay boolean;" | the empty answer is replaced by the figures
-- drops: daily_profit_left_out(jsonb) | "return jsonb_build_object('peopleCount', 0, 'machineCount', 0, 'people', '[]'::jsonb, 'machines', '[]'::jsonb," | the empty answer is replaced by the figures
-- drops: daily_profit_left_out(jsonb) | "'peopleListed', v_pay or public.actor_may_write_people()," | the empty answer is replaced by the figures
-- drops: daily_profit_left_out(jsonb) | "'machinesListed', v_pay or public.equipment_manager_rights(public.auth_role()) or public.equipment_can_edit_terms(public.auth_role()));" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "declare v_org uuid;" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "if not public.dp_may_read((p ->> 'project_id')::uuid) then" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "end if;" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "return jsonb_build_object(" | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'currency', (select o.default_currency from public.organizations o where o.id = v_org)," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'payAccess', case when public.daily_profit_sees_pay() then 'full' else 'total' end," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'projectCurrencyMismatch', false," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'days', '[]'::jsonb," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'summary', '{\"revenue\": null, \"fixed\": null, \"variable\": null, \"profit\": null, \"margin\": null, \"unused\": null, \"estimate\": 0," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "\"countedDays\": 0, \"averageProfit\": null, \"best\": null, \"worst\": null, \"lossDays\": 0, \"noReportDays\": 0, \"noReportCost\": 0," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "\"notCompleteDays\": 0, \"costIncompleteDays\": 0, \"failedDays\": 0, \"trend\": {\"state\": \"not_enough\", \"average\": null, \"days\": 0}}'::jsonb," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'leftOut', '{\"people\": 0, \"machines\": 0}'::jsonb," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'advances', null," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'notInDailyProfit', null," | the empty answer is replaced by the figures
-- drops: daily_profit_page(jsonb) | "'notices', '{\"rentalBillsWaiting\": 0, \"billsWithoutDay\": 0}'::jsonb);" | the empty answer is replaced by the figures
-- drops: daily_profit_projects(jsonb) | "return jsonb_build_object(" | the empty answer is replaced by the figures
-- drops: daily_profit_projects(jsonb) | "'currency', (select o.default_currency from public.organizations o where o.id = (select public.auth_org_id()))," | the empty answer is replaced by the figures
-- drops: daily_profit_projects(jsonb) | "'rows', '[]'::jsonb, 'managedOnly', false, 'total', '{\"profit\": null, \"revenue\": null}'::jsonb);" | the empty answer is replaced by the figures

-- ── input ───────────────────────────────────────────────────────────────────────────────────────────
create function public.dp_read_date(p jsonb, k text) returns date
  language plpgsql immutable set search_path = public, pg_temp as $$
declare d date;
begin
  begin d := public.dsr_sales_date(p, k); exception when invalid_parameter_value then d := null; end;
  if d is null or d not between date '2000-01-01' and date '2100-12-31' then
    raise exception 'DP_BAD_DATE: % must be a date as YYYY-MM-DD', k using errcode = '23514';
  end if;
  return d;
end $$;

create function public.dp_read_period(p jsonb, out p_from date, out p_to date)
  language plpgsql immutable set search_path = public, pg_temp as $$
begin
  p_from := public.dp_read_date(p, 'from');
  p_to := public.dp_read_date(p, 'to');
  if p_from > p_to or p_to - p_from > 365 then
    raise exception 'DP_PERIOD: a period starts before it ends and has at most 366 days' using errcode = '22023';
  end if;
end $$;

-- The days of a period that count: none of them is after today. p_to is before p_from when the whole period lies after today.
create function public.dp_read_days(p_org uuid, p jsonb, out p_from date, out p_to date)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  select r.p_from, least(r.p_to, public.org_today(p_org)) into p_from, p_to from public.dp_read_period(p) r;       -- mut:dpr_today
end $$;

-- The project that a read names, when the caller may read it. A missing, malformed or foreign id is the same refusal as a project without the right.
create function public.dp_read_project(p jsonb) returns uuid
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_project uuid;
begin
  if pg_input_is_valid(coalesce(p ->> 'project_id', ''), 'uuid') then v_project := (p ->> 'project_id')::uuid; end if;
  if not public.dp_may_read(v_project) then                                                                        -- mut:dpr_right
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return v_project;
end $$;

-- ── people and machines without a field record ──────────────────────────────────────────────────────
-- How many people paid monthly and how many machines with a monthly cost each home project carries on a working day without a record.
-- The place and the rate of a day come from dp_person_days (3283) and dp_machine_days (3285), as the cost takes them.
create function public.dp_unused_counts(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, people integer, machines integer)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_workers uuid[] := array(
    select w.id from public.people w where w.org_id = p_org and w.kind = 'own' and coalesce(w.profile_id, w.id) in (
      select coalesce(o.profile_id, o.id) from public.people_home_projects h join public.people o on o.id = h.worker_id and o.org_id = p_org
       where h.org_id = p_org and h.project_id = any (p_projects) and h.starts_on <= p_to));
  v_assets uuid[] := array(select distinct h.asset_id from public.equipment_home_projects h where h.org_id = p_org and h.project_id = any (p_projects) and h.starts_on <= p_to);
begin
  return query
  select x.project_id, x.day, sum(x.people)::integer, sum(x.machines)::integer
    from (select d.home_project_id as project_id, d.work_date as day, 1 as people, 0 as machines
            from public.dp_person_days(p_org, v_workers, p_from, p_to) d
           where d.is_working and d.basis = 'monthly' and d.projects is null and d.home_project_id = any (p_projects)
          union all
          select m.home_project_id, m.day, 0, 1
            from public.dp_machine_days(p_org, v_assets, p_from, p_to) m
           where m.is_working and m.basis = 'month' and m.home_project_id = any (p_projects)
             and not exists (select 1 from public.equipment_usage_entries u where u.org_id = p_org and u.asset_id = m.asset_id and u.work_date = m.day
                              and u.status = 'Approved' and u.archived_at is null and u.quantity > 0)) x
   group by x.project_id, x.day;
end $$;

-- ── one day as the screen reads it ──────────────────────────────────────────────────────────────────
-- p_day is one row of dp_day_rows as jsonb. cost is both sides together, and null when a side could not be read. pendingCost is the cost that waits
-- with the records of the day; it comes back with an expected profit only. This is the one place where an unused amount leaves or stays (INV-4).
create function public.dp_day_json(p_day jsonb, p_pay boolean, p_people integer, p_machines integer) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'date', p_day -> 'work_date', 'working', p_day -> 'working', 'state', p_day -> 'state', 'costIncomplete', p_day -> 'cost_incomplete',
    'revenueMissingCount', p_day -> 'revenue_missing_count', 'failed', p_day -> 'failed', 'revenueValidated', p_day -> 'revenue_validated',
    'revenueWaiting', p_day -> 'revenue_waiting', 'fixed', p_day -> 'fixed', 'variable', p_day -> 'variable',
    'unused', case when p_pay then p_day -> 'unused' end,                                                          -- mut:dpr_day_unused
    'cost', (p_day ->> 'fixed')::numeric + (p_day ->> 'variable')::numeric,
    'estimate', p_day -> 'estimate', 'estimateFixed', p_day -> 'estimate_fixed', 'estimateVariable', p_day -> 'estimate_variable',
    'foreign', coalesce((select jsonb_agg(x.j order by x.currency) from (
        select f ->> 'currency' as currency, jsonb_build_object('currency', f ->> 'currency', 'amount', sum((f ->> 'amount')::numeric),
                 'equivalent', sum((f ->> 'equivalent')::numeric), 'rate', min((f ->> 'rate')::numeric), 'rateDate', min(f ->> 'rateDate')) as j
          from jsonb_each(p_day -> 'by_group') g cross join lateral jsonb_array_elements(g.value -> 'foreign') f group by f ->> 'currency') x), '[]'::jsonb),
    'profit', p_day -> 'profit',
    'margin', round((p_day ->> 'profit')::numeric / nullif((p_day ->> 'revenue_validated')::numeric, 0), 4),
    'expectedProfit', p_day -> 'expected_profit', 'pendingCost', case when p_day ->> 'expected_profit' is not null then p_day -> 'pending' end, 'counted', p_day -> 'counted',
    'byGroup', (select jsonb_object_agg(g.key, g.value
                  || case when p_pay then '{}'::jsonb else '{"unused": null}'::jsonb end                            -- mut:dpr_group_unused
                  || case g.key when 'people_monthly' then jsonb_build_object('unusedPeople', p_people)
                                when 'machines_monthly' then jsonb_build_object('unusedMachines', p_machines) else '{}'::jsonb end)
                  from jsonb_each(p_day -> 'by_group') g))
$$;

-- ── a period of each project ────────────────────────────────────────────────────────────────────────
-- One pass of dp_day_rows gives the days and the summary. days is null unless p_days. Without a day the totals are zero.
create function public.dp_period(p_org uuid, p_projects uuid[], p_from date, p_to date, p_pay boolean, p_days boolean)
  returns table (project_id uuid, days jsonb, summary jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  return query
  with figures as materialized (select f.* from public.dp_day_rows(p_org, p_projects, least(p_from, p_to - 27), p_to, p_days) f where p_from <= p_to),
  idle as materialized (select u.* from public.dp_unused_counts(p_org, case when p_days then p_projects else '{}'::uuid[] end, p_from, p_to) u),
  recent as (
    select r.project_id, count(*)::integer as n, avg(r.profit) as average from (
      select f.project_id, f.profit, row_number() over (partition by f.project_id order by f.work_date desc) as rn
        from figures f where f.counted and f.working) r
     where r.rn <= 7 group by r.project_id
  ),
  sums as (
    select p.id as project_id, p.currency, coalesce(bool_or(f.failed), false) as failed, coalesce(sum(f.revenue_validated), 0) as revenue, coalesce(sum(f.fixed), 0) as fixed,
           coalesce(sum(f.variable), 0) as variable, coalesce(sum(f.unused), 0) as unused, coalesce(sum(f.estimate_fixed), 0) as estimate_fixed,
           coalesce(sum(f.estimate_variable), 0) as estimate_variable, count(*) filter (where f.counted) as counted, avg(f.profit) filter (where f.counted) as average,
           (array_agg(f.work_date order by f.profit desc, f.work_date) filter (where f.counted))[1] as best, (array_agg(f.profit order by f.profit desc, f.work_date) filter (where f.counted))[1] as best_profit,
           (array_agg(f.work_date order by f.profit, f.work_date) filter (where f.counted))[1] as worst, (array_agg(f.profit order by f.profit, f.work_date) filter (where f.counted))[1] as worst_profit,
           count(*) filter (where f.counted and f.profit < 0) as losses, count(*) filter (where f.state = 'no_report') as no_report,
           coalesce(sum(f.fixed + f.variable) filter (where f.state = 'no_report'), 0) as no_report_cost,
           count(*) filter (where f.state = 'not_complete') as not_complete, count(*) filter (where f.cost_incomplete) as incomplete,
           count(*) filter (where f.failed) as failed_days
      from public.projects p left join figures f on f.project_id = p.id and f.work_date >= p_from
     where p.org_id = p_org and p.id = any (p_projects) group by p.id, p.currency
  ),
  day_lists as (                                                                     -- one pass over all projects
    select f.project_id, jsonb_agg(public.dp_day_json(to_jsonb(f), p_pay, coalesce(i.people, 0), coalesce(i.machines, 0)) order by f.work_date) as days
      from figures f left join idle i on i.project_id = f.project_id and i.work_date = f.work_date
     where p_days and f.work_date >= p_from group by f.project_id
  ),
  totals as (                                                                        -- known: no failed day and one currency, else no total at all
    select s.*, not s.failed and s.currency is not distinct from o.default_currency as known from sums s join public.organizations o on o.id = p_org
  )
  select t.project_id,
         case when p_days then coalesce(l.days, '[]'::jsonb) end,
         jsonb_build_object(
           'revenue', case when t.known then t.revenue end, 'fixed', case when t.known then t.fixed end, 'variable', case when t.known then t.variable end,   -- mut:dpr_partial
           'profit', case when t.known then t.revenue - t.fixed - t.variable end,
           'margin', case when t.known then round((t.revenue - t.fixed - t.variable) / nullif(t.revenue, 0), 4) end,
           'unused', case when t.known and p_pay then t.unused end,                                                -- mut:dpr_sum_unused
           'estimateFixed', t.estimate_fixed, 'estimateVariable', t.estimate_variable, 'countedDays', t.counted, 'averageProfit', round(t.average, 2), 'best', case when t.best is not null then jsonb_build_object('date', t.best, 'profit', t.best_profit) end, 'worst', case when t.worst is not null then jsonb_build_object('date', t.worst, 'profit', t.worst_profit) end, 'lossDays', t.losses,
           'noReportDays', t.no_report, 'noReportCost', t.no_report_cost, 'notCompleteDays', t.not_complete, 'costIncompleteDays', t.incomplete, 'failedDays', t.failed_days,
           'trend', jsonb_build_object('state', case when coalesce(r.n, 0) < 7 then 'not_enough' when r.average < 0 then 'negative' else 'positive' end,       -- mut:dpr_trend
                                       'average', case when r.n = 7 then round(r.average, 2) end, 'days', coalesce(r.n, 0)))
    from totals t left join recent r on r.project_id = t.project_id left join day_lists l on l.project_id = t.project_id;
end $$;

-- ── the left-out people that a caller may know of ───────────────────────────────────────────────────
-- With the pay right: the list of dp_left_out_people. Without it: each own person without a home project on any day of the period, from the days
-- of dp_people_homes and dp_people_places (3282). No rate and no amount decides or shows anything here. A person who was archived before the period has no day in it.
create function public.dp_left_out_seen(p_org uuid, p_from date, p_to date, p_pay boolean)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_open uuid[];
begin
  if p_pay then
    return query select l.id, l.name, l.code, l.reason, l.records from public.dp_left_out_people(p_org, p_from, p_to) l;
    return;
  end if;
  v_open := array(
    select h.person from public.dp_people_homes(p_org, array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own'), p_from, p_to) h
     group by h.person having bool_and(h.home_project_id is null));                                                -- mut:dpr_left_reason
  return query                                                                                                     -- mut:dpr_left_rate
  select r.worker_id, r.name, r.code, 'no_home'::text, d.records
    from (select x.person, coalesce(sum(cardinality(x.projects)), 0)::integer as records
            from public.dp_people_places(p_org, array(select w.id from public.people w where w.org_id = p_org and w.kind = 'own' and coalesce(w.profile_id, w.id) = any (v_open)), p_from, p_to) x
           group by x.person) d
    join public.dp_person_rows(p_org) r on r.person = d.person;
end $$;

revoke all on function public.dp_read_date(jsonb, text), public.dp_read_period(jsonb), public.dp_read_days(uuid, jsonb), public.dp_read_project(jsonb), public.dp_unused_counts(uuid, uuid[], date, date),
  public.dp_day_json(jsonb, boolean, integer, integer), public.dp_period(uuid, uuid[], date, date, boolean, boolean),
  public.dp_left_out_seen(uuid, date, date, boolean) from public, anon, authenticated;
grant execute on function public.dp_read_date(jsonb, text), public.dp_read_period(jsonb), public.dp_read_days(uuid, jsonb), public.dp_read_project(jsonb), public.dp_unused_counts(uuid, uuid[], date, date),
  public.dp_day_json(jsonb, boolean, integer, integer), public.dp_period(uuid, uuid[], date, date, boolean, boolean),
  public.dp_left_out_seen(uuid, date, date, boolean) to service_role;

-- ── the page of one project ─────────────────────────────────────────────────────────────────────────
-- random_page_cost: the tables are in memory, so an index lookup costs about as much as a page of a scan. It changes the plan and no figure.
create or replace function public.daily_profit_page(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set random_page_cost = 1.1 as $$
declare v_org uuid; v_project uuid; v_pay boolean; v_currency text; v_from date; v_to date; v_ans jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_project := public.dp_read_project(p);
  v_org := public.auth_org_id();
  v_pay := public.daily_profit_sees_pay();
  select r.p_from, r.p_to into v_from, v_to from public.dp_read_days(v_org, p) r;
  select o.default_currency into v_currency from public.organizations o where o.id = v_org;
  select jsonb_build_object(
    'projectName', pr.name, 'projectStart', pr.start_date,
    'currency', v_currency,
    'payAccess', case when v_pay then 'full' else 'total' end,
    'projectCurrencyMismatch', pr.currency is distinct from v_currency,
    'groups', (select jsonb_agg(jsonb_build_object('key', g.group_key, 'name', g.name, 'mark', g.mark) order by g.sort) from public.dp_cost_groups(v_org) g),
    'days', x.days,
    'summary', x.summary,
    'leftOut', jsonb_build_object('people', (select count(*) from public.dp_left_out_seen(v_org, v_from, v_to, v_pay)),
                                  'machines', (select count(*) from public.dp_left_out_machines(v_org, v_from, v_to))),
    'advances', (select jsonb_build_object('count', a.advance_count, 'outstanding', a.outstanding)
                   from public.dp_unsettled_advances(v_org, v_project) a where a.currency = v_currency),
    'notInDailyProfit', (select jsonb_build_object('amount', e.amount, 'asOf', e.as_of) from public.dp_erp_only_total(v_org, v_project, v_from, v_to) e),
    'notices', (select jsonb_build_object('rentalBillsWaiting', coalesce(sum(b.rental_bills_waiting), 0), 'billsWithoutDay', coalesce(sum(b.bills_without_day), 0))
                  from public.dp_waiting_bills(v_org, array[v_project], v_from, v_to) b))
    into v_ans from public.dp_period(v_org, array[v_project], v_from, v_to, v_pay, true) x
                    join (select q.id, coalesce(nullif(btrim(q.short_name), ''), q.name) as name, q.start_date, q.currency from public.projects q) pr on pr.id = x.project_id;
  return v_ans;
end $$;

-- ── the projects side by side ───────────────────────────────────────────────────────────────────────
create or replace function public.daily_profit_projects(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set random_page_cost = 1.1 as $$
declare v_org uuid; v_from date; v_to date; v_named uuid[]; v_readable uuid[]; v_managed boolean; v_days boolean := p -> 'days' = 'true'::jsonb; v_pay boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  select r.p_from, r.p_to into v_from, v_to from public.dp_read_days(v_org, p) r;
  if jsonb_typeof(p -> 'project_ids') = 'array' and jsonb_array_length(p -> 'project_ids') > 0 then
    v_named := array(select e::uuid from jsonb_array_elements_text(p -> 'project_ids') e where pg_input_is_valid(e, 'uuid'));
  end if;
  -- the right is asked once for each candidate project; offset 0 keeps the planner from asking it for every project of the organisation
  v_readable := array(
    select c.id from (
      select pr.id from public.projects pr
       where pr.org_id = v_org and case when v_named is not null then pr.id = any (v_named) else
             (pr.archived_at is null and (pr.status::text = any (public.on_hand_project_statuses()) or pr.status = 'Internal Project'))
             or pr.id in (select d.project_id from public.daily_site_reports d where d.org_id = v_org and d.work_date between v_from and v_to
                           and d.archived_at is null and d.status <> 'draft') end
      offset 0) c where public.dp_may_read(c.id));                                                                 -- mut:dpr_list_right
  v_pay := public.daily_profit_sees_pay();
  v_managed := (select public.auth_role()) = 'Project Manager'
               and not public.actor_holds_job_role('project_control_manager') and not public.actor_holds_job_role('operational_manager');
  return (
    with lines as (
      select x.project_id, pr.name, x.summary as s, x.days from public.dp_period(v_org, v_readable, v_from, v_to, v_pay, coalesce(v_days, false)) x     -- mut:dpr_file_pay
        join public.projects pr on pr.id = x.project_id
    )
    select jsonb_build_object(
      'currency', (select o.default_currency from public.organizations o where o.id = v_org),
      'rows', coalesce(jsonb_agg(jsonb_build_object('projectId', l.project_id, 'projectName', l.name, 'profit', l.s -> 'profit', 'margin', l.s -> 'margin',
                'revenue', l.s -> 'revenue', 'lossDays', l.s -> 'lossDays', 'trend', l.s -> 'trend' -> 'state', 'notCompleteDays', l.s -> 'notCompleteDays',
                'costIncompleteDays', l.s -> 'costIncompleteDays') || case when v_days then jsonb_build_object('days', l.days) else '{}'::jsonb end
                order by (l.s -> 'trend' ->> 'state') = 'negative' desc, (l.s ->> 'lossDays')::integer desc, l.name, l.project_id), '[]'::jsonb),
      'managedOnly', coalesce(v_managed, false),
      'groups', (select jsonb_agg(jsonb_build_object('key', g.group_key, 'name', g.name, 'mark', g.mark) order by g.sort) from public.dp_cost_groups(v_org) g),
      'total', jsonb_build_object('lossDays', coalesce(sum((l.s ->> 'lossDays')::integer), 0), 'notCompleteDays', coalesce(sum((l.s ->> 'notCompleteDays')::integer), 0))
               || case when coalesce(sum((l.s ->> 'failedDays')::integer), 0) > 0 then '{"profit": null, "revenue": null, "margin": null}'::jsonb
                       else jsonb_build_object('profit', sum((l.s ->> 'profit')::numeric), 'revenue', sum((l.s ->> 'revenue')::numeric),
                              'margin', round(sum((l.s ->> 'profit')::numeric) / nullif(sum((l.s ->> 'revenue')::numeric), 0), 4)) end)
      || case when v_days then jsonb_build_object('payAccess', case when v_pay then 'full' else 'total' end) else '{}'::jsonb end
      from lines l);
end $$;

-- ── people and machines that are left out ───────────────────────────────────────────────────────────
create or replace function public.daily_profit_left_out(p jsonb) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp set random_page_cost = 1.1 as $$
declare v_org uuid; v_from date; v_to date; v_pay boolean; v_people boolean; v_machines boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_org := public.auth_org_id();
  v_pay := public.daily_profit_sees_pay();
  select r.p_from, r.p_to into v_from, v_to from public.dp_read_days(v_org, p) r;
  v_people := v_pay or public.dp_may_write_people_home();                                                          -- mut:dpr_left_right
  v_machines := v_pay or public.equipment_manager_rights(public.auth_role()) or public.equipment_can_edit_terms(public.auth_role());
  return (
    with people as materialized (select l.* from public.dp_left_out_seen(v_org, v_from, v_to, v_pay) l),
         machines as materialized (select m.* from public.dp_left_out_machines(v_org, v_from, v_to) m)
    select jsonb_build_object(
      'peopleCount', (select count(*) from people), 'machineCount', (select count(*) from machines),
      'people', coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'code', l.code, 'reason', l.reason, 'records', l.records) order by l.name, l.id)
                            from people l where v_people), '[]'::jsonb),
      'machines', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', m.name, 'code', m.code, 'reason', m.reason, 'records', m.records) order by m.name, m.id)
                              from machines m where v_machines), '[]'::jsonb),
      'peopleListed', v_people, 'machinesListed', v_machines));
end $$;

-- ── the days of a bill ──────────────────────────────────────────────────────────────────────────────
create or replace function public.get_dp_bill_covers(p_invoice uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_purchase uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select i.procurement_id into v_purchase from public.procurement_invoices i where i.id = p_invoice and i.org_id = (select public.auth_org_id());
  if not found then raise exception 'DP_NOT_FOUND: this bill does not exist' using errcode = 'P0002'; end if;
  if not public.dp_may_record_bill(v_purchase) then
    raise exception 'DP_ROLE: you have no right to read this' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'covers', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'groupKey', c.group_key, 'assetId', c.asset_id, 'coverFrom', c.cover_from, 'coverTo', c.cover_to)
                                         order by c.cover_from, c.group_key, c.id), '[]'::jsonb)
                 from public.dp_bill_covers c where c.invoice_id = p_invoice),
    'fuelLineIds', (select coalesce(jsonb_agg(l.id order by l.id), '[]'::jsonb)
                      from public.procurement_items l join public.daily_profit_settings s on s.org_id = l.org_id
                     where l.procurement_id = v_purchase and l.stock_item_id = any (s.fuel_item_ids)));             -- mut:dpr_fuel_lines
end $$;
