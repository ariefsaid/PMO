-- 3294_dp_cost_core.sql — daily profit: the union of the six cost functions, and the one assembler of a day. Both are internal.
--
-- dp_cost_core runs each cost function in its own exception block and keeps the rows of a call only after the call ended. A function that
-- fails leaves no partial row: each project gets one row for each group of that function with failed = true (REQ-43). The error text goes to
-- the log. A statement timeout is not caught, so the whole read then fails.
--
-- dp_day_rows gives one row per project and day, without any mask. dp_day_figures is the same with the groups, for the settle run. The page, the day
-- and the list read dp_day_rows. The list reads it without the groups, because it shows none: by_group is then null.
--   estimate         the part of the cost that waits for its bill. estimate_fixed and estimate_variable are its parts on each side.
--   state            complete, not_complete, non_working or no_report, the first that applies. A waiting field record alone leaves a working
--                    day at no_report.
--   cost_incomplete  a record without a price or rate, a record in another currency, or work without a rate (REQ-40).
--   profit           validated revenue minus fixed and variable cost. Null without a validated report, with a failed group, and on a project
--                    in another currency than the organisation.
--   expected_profit  only while the day is not complete (REQ-34). Null while work has no rate, because its revenue is then unknown.
--   counted          complete, with every cost known.
--   by_group         all eight groups. unusedPeople and unusedMachines are null here: the page adds them from dp_unused_counts.
-- A cost in another currency is never added. Its equivalent, by the latest published rate at or before the day, is for information only.
--
-- Test: supabase/tests/3292_dp_reads.test.sql. Rollback: rollback/3294_dp_cost_core_down.sql.
--
-- The empty body of 3271 goes:
-- drops: dp_cost_core(uuid,uuid[],date,date) | "begin return; end" | the empty answer is replaced by the figures
-- drops: dp_day_figures(uuid,uuid[],date,date) | "begin return; end" | the empty answer is replaced by the figures

create or replace function public.dp_cost_core(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_part text; v_error text;
begin
  foreach v_part in array array['people', 'machines', 'fuel', 'subcontract', 'materials', 'expenses'] loop
    begin
      case v_part
        when 'people'      then return query select f.* from public.dp_cost_people(p_org, p_projects, p_from, p_to) f;
        when 'machines'    then return query select f.* from public.dp_cost_machines(p_org, p_projects, p_from, p_to) f;
        when 'fuel'        then return query select f.* from public.dp_cost_fuel(p_org, p_projects, p_from, p_to) f;
        when 'subcontract' then return query select f.* from public.dp_cost_subcontract(p_org, p_projects, p_from, p_to) f;
        when 'materials'   then return query select f.* from public.dp_cost_materials(p_org, p_projects, p_from, p_to) f;
        when 'expenses'    then return query select f.* from public.dp_cost_expenses(p_org, p_projects, p_from, p_to) f;
      end case;
    exception when others then                                                                                     -- mut:dpr_failed
      get stacked diagnostics v_error = message_text;
      raise warning 'daily profit: the cost part % failed: %', v_part, v_error;
      return query select (row(x.id, null, k.key, null, null, null, null, 0, 0, '{}'::jsonb, 0, null, true)::public.dp_cost_row).*
                        from unnest(p_projects) x(id)
                        cross join unnest(case v_part when 'people' then array['people_monthly', 'people_day_hour']
                                                      when 'machines' then array['machines_monthly', 'machines_day_hour']
                                                      when 'subcontract' then array['subcontractors'] else array[v_part] end) k(key);
    end;
  end loop;
end $$;

create function public.dp_day_rows(p_org uuid, p_projects uuid[], p_from date, p_to date, p_groups boolean)
  returns table (project_id uuid, work_date date, working boolean, state text, cost_incomplete boolean, revenue_missing_count integer,
                 failed boolean, revenue_validated numeric, revenue_waiting numeric, fixed numeric, variable numeric, unused numeric,
                 estimate numeric, pending numeric, profit numeric, expected_profit numeric, counted boolean, by_group jsonb,
                 estimate_fixed numeric, estimate_variable numeric)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
declare v_currency text; v_empty jsonb;
begin
  select o.default_currency into v_currency from public.organizations o where o.id = p_org;
  select jsonb_object_agg(g.group_key, jsonb_build_object('amount', 0, 'unused', 0, 'unusedPeople', null, 'unusedMachines', null, 'estimate', 0,
           'missingCount', 0, 'foreignCount', 0, 'foreign', '[]'::jsonb, 'failed', false,
           'peopleCount', case when g.group_key in ('people_monthly', 'people_day_hour') then 0 end))
    into v_empty from public.dp_cost_groups(p_org) g;
  -- $1 v_currency, $2 p_org, $3 p_projects, $4 p_from, $5 p_to, $6 p_groups, $7 v_empty
  return query execute $q$
  with proj as materialized (
    select p.id, p.currency is distinct from $1 as mismatch from public.projects p where p.org_id = $2 and p.id = any ($3)
  ),
  marks as materialized (select g.group_key, g.mark from public.dp_cost_groups($2) g),
  cost as materialized (select c.* from public.dp_cost_core($2, array(select x.id from proj x), $4, $5) c),
  broken as materialized (select distinct c.project_id, c.group_key from cost c where c.failed),
  other_money as (
    select c.project_id, c.work_date, c.group_key, m.key as currency, sum(m.value::numeric) as amount
      from cost c cross join lateral jsonb_each_text(c.foreign_amounts) m
     where not c.failed and c.foreign_amounts is not null and c.foreign_amounts <> '{}'::jsonb group by 1, 2, 3, 4
  ),
  other_json as (
    select o.project_id, o.work_date, o.group_key,
           jsonb_agg(jsonb_build_object('currency', o.currency, 'amount', o.amount, 'equivalent', round(o.amount * fx.rate, 2), 'rate', fx.rate, 'rateDate', fx.rate_date)
                     order by o.currency) as j
      from other_money o
      -- the order of fx_rate_on (0291), with the organisation from p_org
      left join lateral (select f.rate, f.rate_date from public.fx_rates f
                          where f.org_id = $2 and f.source = 'JISDOR' and f.base_currency = o.currency and f.quote_currency = $1 and f.rate_date <= o.work_date
                          order by f.rate_date desc limit 1) fx on true
     group by o.project_id, o.work_date, o.group_key
  ),
  cells as (
    select c.project_id, c.work_date, c.group_key, sum(coalesce(c.amount, 0)) as amount, sum(coalesce(c.unused_amount, 0)) as unused,
           sum(coalesce(c.estimate_amount, 0)) as estimate, sum(coalesce(c.pending_amount, 0)) as pending, sum(coalesce(c.missing_count, 0))::integer as missing,
           sum(coalesce(c.foreign_count, 0))::integer as foreign_n, sum(coalesce(c.record_count, 0))::integer as records
      from cost c where not c.failed group by c.project_id, c.work_date, c.group_key
  ),
  day_cost as (
    select c.project_id, c.work_date, sum(c.amount) filter (where m.mark = 'fixed') as fixed, sum(c.amount) filter (where m.mark = 'variable') as variable,
           sum(c.unused) as unused, sum(c.estimate) as estimate, sum(c.estimate) filter (where m.mark = 'fixed') as estimate_fixed,   -- mut:dpr_estimate_side
           sum(c.pending) as pending, sum(c.missing + c.foreign_n) as gaps,
           jsonb_object_agg(c.group_key, case when $6 then jsonb_build_object('amount', c.amount, 'unused', c.unused, 'unusedPeople', null, 'unusedMachines', null, 'estimate', c.estimate,
             'missingCount', c.missing, 'foreignCount', c.foreign_n, 'foreign', coalesce(o.j, '[]'::jsonb), 'failed', false,
             'peopleCount', case when c.group_key in ('people_monthly', 'people_day_hour') then c.records end) end) filter (where $6) as j
      from cells c join marks m on m.group_key = c.group_key
      left join other_json o on o.project_id = c.project_id and o.work_date = c.work_date and o.group_key = c.group_key
     group by c.project_id, c.work_date
  ),
  lost as (
    select b.project_id, bool_or(m.mark = 'fixed') as fixed, bool_or(m.mark = 'variable') as variable,
           jsonb_object_agg(b.group_key, ($7 -> b.group_key) || '{"amount": null, "unused": null, "peopleCount": null, "failed": true}'::jsonb) as j
      from broken b join marks m on m.group_key = b.group_key group by b.project_id
  ),
  revenue as materialized (select r.* from public.dp_revenue_days($2, array(select x.id from proj x), $4, $5) r),
  waits as materialized (select s.* from public.dp_day_state($2, array(select x.id from proj x), $4, $5) s),
  days as (
    select x.id as project_id, cal.day, cal.is_working, x.mismatch, l.project_id is not null as failed,
           coalesce(s.has_validated, false) as has_validated,
           case when s.complete then 'complete'
                when s.has_validated or s.pending_reports > 0 then 'not_complete'
                when not cal.is_working then 'non_working'
                else 'no_report' end as state,                                                                     -- mut:dpr_state
           coalesce(r.no_rate_count, 0) + coalesce(r.foreign_revenue_count, 0) as revenue_missing,
           r.validated, r.waiting, coalesce(c.gaps, 0) as gaps,
           case when l.fixed then null else coalesce(c.fixed, 0) end as fixed, case when l.variable then null else coalesce(c.variable, 0) end as variable,
           case when l.project_id is null then coalesce(c.unused, 0) end as unused, coalesce(c.estimate, 0) as estimate, coalesce(c.estimate_fixed, 0) as estimate_fixed, coalesce(c.pending, 0) as pending,
           case when $6 then $7 || coalesce(c.j, '{}'::jsonb) || coalesce(l.j, '{}'::jsonb) end as by_group
      from proj x cross join public.org_working_days($2, $4, $5) cal
      left join day_cost c on c.project_id = x.id and c.work_date = cal.day
      left join lost l on l.project_id = x.id
      left join revenue r on r.project_id = x.id and r.work_date = cal.day
      left join waits s on s.project_id = x.id and s.work_date = cal.day
  ),
  judged as (
    select d.*, d.gaps > 0 or d.revenue_missing > 0 or d.mismatch as incomplete,                                   -- mut:dpr_incomplete
           not d.failed and not d.mismatch as known
      from days d
  )
  select j.project_id, j.day, j.is_working, j.state, j.incomplete, j.revenue_missing, j.failed, j.validated, j.waiting, j.fixed, j.variable, j.unused,
         j.estimate, j.pending,
         case when j.known and j.has_validated then coalesce(j.validated, 0) - j.fixed - j.variable end,
         case when j.known and j.state = 'not_complete' and j.revenue_missing = 0
              then coalesce(j.validated, 0) + coalesce(j.waiting, 0) - j.fixed - j.variable - j.pending end,        -- mut:dpr_expected
         j.state = 'complete' and not j.incomplete and not j.failed,                                               -- mut:dpr_counted
         j.by_group, j.estimate_fixed, j.estimate - j.estimate_fixed
    from judged j order by j.project_id, j.day
$q$ using v_currency, p_org, p_projects, p_from, p_to, p_groups, v_empty;
end $$;
revoke all on function public.dp_day_rows(uuid, uuid[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.dp_day_rows(uuid, uuid[], date, date, boolean) to service_role;

create or replace function public.dp_day_figures(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (project_id uuid, work_date date, working boolean, state text, cost_incomplete boolean, revenue_missing_count integer,
                 failed boolean, revenue_validated numeric, revenue_waiting numeric, fixed numeric, variable numeric, unused numeric,
                 estimate numeric, pending numeric, profit numeric, expected_profit numeric, counted boolean, by_group jsonb)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  return query select r.project_id, r.work_date, r.working, r.state, r.cost_incomplete, r.revenue_missing_count, r.failed, r.revenue_validated, r.revenue_waiting, r.fixed,
                      r.variable, r.unused, r.estimate, r.pending, r.profit, r.expected_profit, r.counted, r.by_group
                 from public.dp_day_rows(p_org, p_projects, p_from, p_to, true) r;
end $$;
