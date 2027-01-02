-- 3287_dp_left_out_machines.sql — daily profit: the machines whose cost is missing or reaches no project (REQ-11).
-- dp_left_out_machines gets its body. In scope: a machine with at least one day in service and not archived in the period. The first reason
-- that applies:
--   no_cost_no_home     no cost in force and no home project on any day of the period
--   no_cost             no cost in force on any day of the period
--   no_record_no_home   a cost, and neither a field record nor a home project in the period
--   uncharged_days      a monthly cost on a working day that has neither a field record nor a home project
-- A machine that none of these fits is not listed. A field record is the one of dp_cost_machines (3285). No amount comes back.
-- Test: supabase/tests/3285_dp_cost_machines.test.sql. Rollback: rollback/3287_dp_left_out_machines_down.sql.
-- drops: dp_left_out_machines(uuid,date,date) | "begin return; end" | the empty body of 3271 gives way to the real one
create or replace function public.dp_left_out_machines(p_org uuid, p_from date, p_to date)
  returns table (id uuid, name text, code text, reason text, records integer)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with used as materialized (
    select e.asset_id, e.work_date as day, count(*) as n from public.equipment_usage_entries e
     where e.org_id = p_org and e.work_date between p_from and p_to and e.status = 'Approved' and e.archived_at is null and e.quantity > 0
     group by 1, 2
  ),
  seen as (
    select d.asset_id, bool_or(d.basis is not null) as has_cost, bool_or(d.home_project_id is not null) as has_home, coalesce(sum(u.n), 0)::integer as n,
           bool_or(d.basis = 'month' and d.is_working and u.n is null and d.home_project_id is null) as uncharged  -- mut:dp_uncharged
      from public.dp_machine_days(p_org, null, p_from, p_to) d left join used u on u.asset_id = d.asset_id and u.day = d.day
     group by 1
  ),
  judged as (
    select s.asset_id, s.n, case when not s.has_cost and not s.has_home then 'no_cost_no_home'
                                 when not s.has_cost then 'no_cost'
                                 when s.n = 0 and not s.has_home then 'no_record_no_home'
                                 when s.uncharged then 'uncharged_days' end as why
      from seen s
  )
  select a.id, a.name, a.code, j.why, j.n
    from judged j join public.equipment_assets a on a.id = j.asset_id and a.org_id = p_org where j.why is not null
   order by a.code, a.id;
end $$;
