-- 3221_project_labour_cost.sql — the approved labour of a project, for project cost (ADR-0120, amendment).
--   project_labour_cost_core, _scoped and the chooser project_labour_cost: the paid claims trio of 3112 for labour. Same four roles,
--   same scope, same grants. The gate labour_project_cost_from is the first thing that the core reads: without it no labour code runs
--   and no row comes back. With it every asked project has one row.
--     hours: every approved hour of the window. unpriced_hours: the part of it without a rate. A head count without a rate has no
--     day length, so it counts people times 8 hours. as_of: the last day with an hour, null when there is none.
--     A Project Manager reads whole months: a window of theirs starts on the first day and ends on the last day of its months.
--     amount: null only when the project has another currency than the organisation, in which the rates are kept.
-- Proven by supabase/tests/3221_project_labour_cost.test.sql.
-- Reverse: rollback/3221_project_labour_cost_down.sql.

create function public.project_labour_cost_core(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp as $$
#variable_conflict use_column
declare
  v_org uuid := public.auth_org_id();
  v_from date := public.labour_project_cost_from(v_org);
begin
  if v_from is null then return; end if;                                                                                 -- mut:labour_gate
  return query
  select p.id, 'Labor'::public.budget_category,
         case when p.currency is distinct from o.default_currency and count(l.record_id) > 0 then null::numeric          -- mut:labour_currency
              else coalesce(sum(l.amount), 0) end,
         coalesce(sum(u.hours), 0), coalesce(sum(u.hours) filter (where l.amount is null), 0),
         max(l.work_date)::timestamp at time zone 'UTC', v_from
    from public.projects p
    join public.organizations o on o.id = p.org_id
    left join public.labour_cost_lines(p_projects => p_projects, p_from => greatest(p_from, v_from), p_to => p_to) l on l.project_id = p.id   -- mut:labour_window
    left join public.headcount_days h on l.source = 'headcount_day' and l.hours is null and h.id = l.record_id
   cross join lateral (select coalesce(l.hours, h.head_count * 8) as hours) u
   where p.org_id = v_org and p.id = any (p_projects)
   group by p.id, p.currency, o.default_currency;
end $$;

create function public.project_labour_cost_scoped(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language sql stable security definer set search_path = public, pg_temp as $$
  select k.* from (select coalesce((select public.auth_role()) = 'Project Manager', false) as months) w
   cross join lateral public.project_labour_cost_core(
           array(select x.id from unnest(p_projects) as x(id) where public.project_money_in_scope(x.id)),                                       -- mut:labour_scope
           case when w.months then date_trunc('month', p_from)::date else p_from end,
           case when w.months then (date_trunc('month', p_to) + interval '1 month - 1 day')::date else p_to end) k         -- mut:labour_months
   where public.assert_not_light() and (select public.is_active_member())
     and coalesce((select public.auth_role()) in ('Admin', 'Executive', 'Finance', 'Project Manager'), false)   -- mut:labour_role
     -- the gate again, so that an organisation that does not count labour pays for no scope check of its projects
     and (select public.labour_project_cost_from((select public.auth_org_id()))) is not null
$$;

create function public.project_labour_cost(p_projects uuid[], p_from date, p_to date)
returns table (project_id uuid, category public.budget_category, amount numeric, hours numeric, unpriced_hours numeric,
               as_of timestamptz, count_from date)
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if public.money_read_is_internal() then
    return query select * from public.project_labour_cost_core(p_projects, p_from, p_to);
  else
    return query select * from public.project_labour_cost_scoped(p_projects, p_from, p_to);
  end if;
end $$;

revoke all on function public.project_labour_cost_core(uuid[], date, date) from public, anon, authenticated;
revoke all on function public.project_labour_cost_scoped(uuid[], date, date), public.project_labour_cost(uuid[], date, date) from public, anon;
grant execute on function public.project_labour_cost_core(uuid[], date, date) to service_role;
grant execute on function public.project_labour_cost_scoped(uuid[], date, date), public.project_labour_cost(uuid[], date, date) to authenticated, service_role;
