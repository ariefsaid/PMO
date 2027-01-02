-- 3298_daily_profit_settle.sql — daily profit: the seal of a past day and the record of its change (REQ-27). Internal.
--
-- daily_profit_settle compares the figures of each past day with its seal, writes one row for each day that had shown a profit and has changed,
-- and renews the seal. It reads dp_day_figures, so the record and the page show one figure.
--   Which days     from p_from to p_to, never the local day of the organisation and never a later one.
--   Which projects those with a site report or a seal in the range. A profit needs a validated report, so no other project can have shown one.
--   Which seals    a day with a report, revenue or cost, and each day that has a seal. An empty day gets none.
--   A change       another profit, another validated revenue or another amount of a cost group. The mark of a group and a bill of exactly the
--                  estimate change no figure, so they give no row. A day that had shown no profit gives no row either.
--   A day that could not be read keeps its seal (REQ-43). The next run compares it.
--
-- The causes. All that apply are set:
--   revenue  the validated revenue differs from the seal.
--   bill     the estimate of a group fell and the part that is no estimate rose: a bill took its place. An estimate that fell alone is less work.
--   setup    another group changed, and a setting that forms its cost and holds on that day was saved after the seal. Each setting explains its own
--            groups: the calendar the two monthly groups, a rate or class the people, a term, monthly cost or the hours of a day the machines, the
--            fuel method and price the fuel. A mark explains none, because it changes no amount.
--   record   another group changed, and no such setting was saved.
-- The settings are read from their audit rows and from labour_cost_changes, which hold dates and no amount that this function reads. The list of
-- actions names the keys that hold a date, because one key is a date in one action and a value in another. An action without such a key holds for every day.
--
-- The hours of a day (organizations.equipment_working_hours) had no audit row. They get the one that every other setting of the organisation has (1510).
--
-- Test: supabase/tests/3298_daily_profit_settle.test.sql. Rollback: rollback/3298_daily_profit_settle_down.sql.
--
-- The empty body of 3271 goes:
-- drops: daily_profit_settle(uuid,date,date) | "begin return 0; end" | the empty answer is replaced by the run

create trigger organizations_audit_equipment_working_hours after update on public.organizations
  for each row execute function public.audit_org_setting_change('equipment_working_hours');

create or replace function public.daily_profit_settle(p_org uuid, p_from date, p_to date) returns integer
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_to date := least(p_to, public.org_today(p_org) - 1); v_projects uuid[]; v_at timestamptz; v_changed integer;  -- mut:dps_today
begin
  if p_from is null or v_to is null or p_from > v_to then return 0; end if;
  perform pg_advisory_xact_lock(hashtextextended('daily_profit_settle:' || p_org, 0));                                  -- two runs never record one change twice
  v_projects := array(
    select pr.id from public.projects pr
     where pr.org_id = p_org
       and pr.id in (select d.project_id from public.daily_site_reports d
                      where d.org_id = p_org and d.work_date between p_from and v_to and d.archived_at is null and d.status <> 'draft'
                     union select s.project_id from public.daily_profit_seals s where s.org_id = p_org and s.work_date between p_from and v_to));
  if cardinality(v_projects) = 0 then return 0; end if;
  v_at := clock_timestamp();                                                                                            -- before the figures are read
  with fresh as materialized (
    select f.project_id, f.work_date, f.revenue_validated as revenue, f.fixed, f.variable, f.profit, f.state = 'complete' as complete,
           f.revenue_waiting is not null as waits,
           coalesce((select jsonb_object_agg(g.key, jsonb_build_object('amount', g.value -> 'amount', 'estimate', g.value -> 'estimate'))
                       from jsonb_each(f.by_group) g where (g.value ->> 'amount')::numeric <> 0 or (g.value ->> 'estimate')::numeric <> 0), '{}'::jsonb) as groups
      from public.dp_day_figures(p_org, v_projects, p_from, v_to) f
     where not f.failed                                                                                                 -- mut:dps_failed
  ),
  seal as materialized (select s.* from public.daily_profit_seals s where s.org_id = p_org and s.project_id = any (v_projects) and s.work_date between p_from and v_to),
  -- each setting that was saved since the oldest of these seals: the groups it forms and the first and last day it can reach
  saved as materialized (
    select a.created_at as at, k.groups,
           case when k.calendar then date_trunc('month', (a.detail ->> 'date')::timestamp)::date
                else (select min((a.detail ->> d.key)::date) from unnest(k.dates) d(key)) end as first_day,                                              -- mut:dps_dated
           case when k.calendar then (date_trunc('month', (a.detail ->> 'date')::timestamp) + interval '1 month - 1 day')::date end as last_day
      from public.audit_events a
      join (values ('non_working_date.add', null, array['people_monthly', 'machines_monthly'], true, array['date']), ('non_working_date.remove', null, array['people_monthly', 'machines_monthly'], true, array['date']),
                   ('org.setting.change', 'org_revenue_plan_settings.working_weekdays', array['people_monthly', 'machines_monthly'], false, null::text[]),
                   ('org.setting.change', 'organizations.equipment_working_hours', array['machines_monthly', 'machines_day_hour'], false, null),
                   ('labour_class_assignment.save', null, array['people_monthly', 'people_day_hour'], false, array['effective_from']), ('labour_class_assignment.end', null, array['people_monthly', 'people_day_hour'], false, array['effective_to', 'previous_effective_to']),
                   ('labour_class_assignment.archive', null, array['people_monthly', 'people_day_hour'], false, array['effective_from']),
                   ('people_home_project.save', null, array['people_monthly'], false, array['starts_on']), ('people_home_project.cancel', null, array['people_monthly'], false, array['starts_on']),
                   ('equipment_home_project.save', null, array['machines_monthly'], false, array['starts_on']), ('equipment_home_project.cancel', null, array['machines_monthly'], false, array['starts_on']),
                   ('equipment_monthly_cost.save', null, array['machines_monthly'], false, array['starts_on']), ('equipment_monthly_cost.end', null, array['machines_monthly'], false, array['starts_on']),
                   ('equipment_asset.ownership', null, array['machines_monthly', 'machines_day_hour'], false, null), ('equipment_rental.create', null, array['machines_monthly', 'machines_day_hour'], false, array['from']),
                   ('equipment_rental.rate_change', null, array['machines_monthly', 'machines_day_hour'], false, array['effective_on']), ('equipment_rental.end', null, array['machines_monthly', 'machines_day_hour'], false, array['before', 'after']),
                   ('fuel_price.save', null, array['fuel'], false, array['starts_on']), ('fuel_price.archive', null, array['fuel'], false, array['starts_on']),
                   ('daily_profit_settings.save', null, array['fuel', 'materials'], false, null)) k(action, setting, groups, calendar, dates)
        on k.action = a.action and (k.setting is null or k.setting = a.detail ->> 'setting')
     where a.org_id = p_org and a.created_at > (select min(s.sealed_at) from seal s)
    union all
    select c.at, array['people_monthly', 'people_day_hour'],
           least((c.detail ->> 'effective_from')::date, (c.detail ->> 'effective_to')::date, (c.detail ->> 'previous_effective_to')::date), null
      from public.labour_cost_changes c
     where c.org_id = p_org and c.kind like 'rate\_%' and c.at > (select min(s.sealed_at) from seal s)
  ),
  compared as (
    select f.project_id, f.work_date, s.sealed_at, s.profit as old_profit, f.profit as new_profit, s.revenue is distinct from f.revenue as revenue_changed, d.groups, d.billed, d.others
      from fresh f
      join seal s on s.project_id = f.project_id and s.work_date = f.work_date and s.profit_shown                       -- mut:dps_shown
      cross join lateral (
        select coalesce(jsonb_agg(jsonb_build_object('key', g.group_key, 'old', g.was, 'new', g.now) order by g.sort), '[]'::jsonb) as groups,
               coalesce(bool_or(g.is_bill), false) as billed, array_agg(g.group_key) filter (where not g.is_bill) as others                          -- mut:dps_open
          from (select x.group_key, x.sort, x.was, x.now, x.now_waits < x.was_waiting and x.now - x.now_waits > x.was - x.was_waiting as is_bill     -- mut:dps_bill
                  from (select c.group_key, c.sort, coalesce((s.groups -> c.group_key ->> 'amount')::numeric, 0) as was, coalesce((f.groups -> c.group_key ->> 'amount')::numeric, 0) as now,
                               coalesce((s.groups -> c.group_key ->> 'estimate')::numeric, 0) as was_waiting, coalesce((f.groups -> c.group_key ->> 'estimate')::numeric, 0) as now_waits
                          from public.dp_cost_groups(p_org) c) x
                 where x.was <> x.now) g) d
  ),
  judged as (
    select c.*, c.others is not null and exists (
             select 1 from saved e
              where e.at > c.sealed_at                                                                                  -- mut:dps_setup_time
                and e.groups && c.others                                                                                -- mut:dps_setup_group
                and c.work_date between coalesce(e.first_day, '-infinity'::date) and coalesce(e.last_day, 'infinity'::date)) as by_setup             -- mut:dps_setup_day
      from compared c
     where c.old_profit is distinct from c.new_profit or c.revenue_changed or c.groups <> '[]'::jsonb                   -- mut:dps_changed
  ),
  recorded as (
    insert into public.daily_profit_changes (org_id, project_id, work_date, old_profit, new_profit, causes, groups)
    select p_org, j.project_id, j.work_date, j.old_profit, j.new_profit,
           array_remove(array[case when j.billed then 'bill' end,
                              case when not j.by_setup and (j.others is not null or not (j.billed or j.revenue_changed)) then 'record' end,
                              case when j.revenue_changed then 'revenue' end, case when j.by_setup then 'setup' end], null), j.groups
      from judged j
    returning 1
  ),
  renewed as (
    insert into public.daily_profit_seals as t (org_id, project_id, work_date, revenue, fixed, variable, profit, profit_shown, complete, groups, sealed_at)
    select p_org, f.project_id, f.work_date, f.revenue, f.fixed, f.variable, f.profit, f.profit is not null, f.complete, f.groups, v_at
      from fresh f
     where f.revenue is not null or f.waits or f.groups <> '{}'::jsonb
        or exists (select 1 from seal s where s.project_id = f.project_id and s.work_date = f.work_date)
    on conflict (project_id, work_date) do update
      set revenue = excluded.revenue, fixed = excluded.fixed, variable = excluded.variable, profit = excluded.profit, profit_shown = excluded.profit_shown,
          complete = excluded.complete, groups = excluded.groups, sealed_at = excluded.sealed_at
  )
  select count(*) into v_changed from recorded;
  return v_changed;
end $$;
