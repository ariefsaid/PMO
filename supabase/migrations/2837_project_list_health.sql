-- List-wide ranking facts. Full project figures remain in the page-sized reads.
-- Reverse: rollback/2837_project_list_health_down.sql.
create or replace function public.project_list_health()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
           public.is_active_member() active
  ), scoped as materialized (
    select p.id, p.currency
    from public.projects p cross join caller c
    where c.active and c.role in ('Admin','Executive','Project Manager','Finance')
      and p.org_id = c.org_id and p.archived_at is null
      and (p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project')
      and public.project_money_in_scope(p.id)
      and (select public.actor_is_light()) is not true
  ), positions as materialized (
    select x.* from public.project_budget_positions((select coalesce(array_agg(id), '{}'::uuid[]) from scoped)) x
  ), active_budget as (
    select v.project_id,
           count(li.id) filter (where li.budgeted_amount is null or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) = 0 readable,
           sum(li.budgeted_amount) amount
    from public.budget_versions v
    join scoped p on p.id = v.project_id
    left join public.budget_line_items li on li.budget_version_id = v.id and li.org_id = v.org_id
    where v.status = 'Active'
    group by v.project_id
  ), facts as (
  select p.id, x.currency, x.budget_currency,
         coalesce(x.currency = p.currency and x.budget_currency = p.currency and x.at_risk, false) at_risk,
         coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+(\.[0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
             then round(x.spent::numeric / x.active_budget_amount::numeric * 100) > 100
                  and abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
             else false end else false end, false) over_budget
  from scoped p join positions x on x.project_id = p.id
  left join active_budget b on b.project_id = p.id
  )
  select coalesce(jsonb_object_agg(id, jsonb_build_object('currency', currency, 'budget_currency', budget_currency,
                            'at_risk', at_risk, 'over_budget', over_budget)), '{}'::jsonb) from facts
$$;
revoke all on function public.project_list_health() from public, anon;
grant execute on function public.project_list_health() to authenticated;
