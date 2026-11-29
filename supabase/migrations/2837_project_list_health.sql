-- List-wide ranking facts. Full project figures remain in the page-sized reads.
-- Reverse: rollback/2837_project_list_health_down.sql.
-- Availability is the collection read's verdict without its detailed payload. This
-- helper enforces the same caller and project scope before entering definer code.
create or replace function public.project_list_money_availability(p_ids uuid[])
returns table(project_id uuid, has_budget boolean, has_actual boolean, restricted boolean)
language plpgsql stable security definer set search_path = public, pg_temp as $$
#variable_conflict use_column
begin
  perform public.assert_not_light();
  return query
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
      public.is_active_member() active, public.actor_money_scoped() scoped,
      public.org_reads_erp_ledger() erp, public.actor_is_light() light,
      public.actor_shown_prices() shown
  ), own as materialized (
    select public.actor_money_projects() id where (select scoped from caller)
  ), projects as materialized (
    select p.id, p.org_id, p.currency from public.projects p cross join caller c
    where c.active and c.light is not true and c.shown and c.role in ('Admin','Executive','Project Manager','Finance')
      and p.org_id = c.org_id and p.id = any(p_ids)
      and (not c.scoped or p.id in (select id from own))
  ), active_budget as materialized (
    select b.project_id, count(distinct li.category) n
    from public.budget_versions b join projects p on p.id = b.project_id and p.org_id = b.org_id
    left join public.budget_line_items li on li.budget_version_id = b.id and li.org_id = b.org_id
    where b.status = 'Active' group by b.project_id
  ), mapped as materialized (
    select a.* from caller c cross join lateral public.project_mapped_actuals_for(
      (select coalesce(array_agg(id), '{}'::uuid[]) from projects), null) a where c.erp
  ), mapped_summary as (
    select project_id, count(*) filter (where mapped) n,
      count(*) filter (where mapped and actuals_to_date is null) missing,
      sum(actuals_to_date) filter (where mapped) total
    from mapped group by project_id
  ), coverage as (
    select b.project_id, count(distinct li.category) n,
      count(distinct m.category) filter (where m.mapped and m.actuals_to_date is not null) n_ok
    from public.budget_versions b join projects p on p.id = b.project_id and p.org_id = b.org_id
    join public.budget_line_items li on li.budget_version_id = b.id and li.org_id = b.org_id
    left join mapped m on m.project_id = b.project_id and m.category = li.category
    where b.status = 'Active' group by b.project_id
  ), pmo as materialized (
    select p.* from caller c cross join lateral public.project_pmo_positions(
      (select coalesce(array_agg(id), '{}'::uuid[]) from projects)) p where not c.erp
  )
  select p.id, ab.project_id is not null,
    coalesce(case when c.erp then coalesce(public.holds_spend_approval_authority(c.role::public.user_role), false)
      and coalesce(cv.n > 0 and cv.n = cv.n_ok, false)
      and ms.n > 0 and ms.missing = 0 and ms.total::text ~ '^-?[0-9]+([.][0-9]{1,2})?$'
      and coalesce(o.default_currency ~ '^[A-Z]{3}$', false)
    else coalesce(pm.spent_complete, true) and pm.spent::text ~ '^-?[0-9]+([.][0-9]{1,2})?$'
      and p.currency ~ '^[A-Z]{3}$' end, false),
    c.erp and not coalesce(public.holds_spend_approval_authority(c.role::public.user_role), false)
  from projects p cross join caller c join public.organizations o on o.id = p.org_id
  left join active_budget ab on ab.project_id = p.id
  left join mapped_summary ms on ms.project_id = p.id
  left join coverage cv on cv.project_id = p.id
  left join pmo pm on pm.project_id = p.id;
end
$$;
revoke all on function public.project_list_money_availability(uuid[]) from public, anon;
grant execute on function public.project_list_money_availability(uuid[]) to authenticated;

create or replace function public.project_list_health()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
           public.is_active_member() active, public.actor_money_scoped() money_scoped,
           public.actor_shown_prices() shown, public.actor_is_light() light
  ), money_projects as materialized (
    select public.actor_money_projects() id where (select money_scoped from caller)
  ), visible as materialized (
    select p.id, p.currency
    from public.projects p cross join caller c
    where c.active and p.org_id = c.org_id and p.archived_at is null
      and (p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project')
  ), scoped as materialized (
    select p.* from visible p cross join caller c
    where c.role in ('Admin','Executive','Project Manager','Finance')
      and (not c.money_scoped or p.id in (select id from money_projects))
      and c.light is not true and c.shown
  ), availability as materialized (
    select a.* from caller c cross join lateral public.project_list_money_availability((select coalesce(array_agg(id), '{}'::uuid[]) from scoped)) a
    where c.light is not true
  ), milestone_signal as (
    select m.id, m.project_id, m.weight,
      (m.input_pct is not null or count(t.id) > 0) has_signal
    from public.project_milestones m join visible p on p.id = m.project_id
    left join public.tasks t on (t.milestone_id = m.id or exists (
      select 1 from public.task_groups g where g.id = t.task_group_id and g.milestone_id = m.id and g.archived_at is null))
      and t.archived_at is null and not exists (
        select 1 from public.tasks child where child.parent_task_id = t.id and child.archived_at is null and child.tombstoned_at is null)
    group by m.id
  ), delivery as (
    select project_id, bool_or(has_signal) and sum(weight) <> 0 has_delivery
    from milestone_signal group by project_id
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
         ,coalesce(b.readable and b.amount <> 0 and x.currency = p.currency and x.budget_currency = p.currency
           and case when x.spent ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             and x.active_budget_amount ~ '^-?[0-9]+([.][0-9]{1,2})?$'
             then case when x.active_budget_amount::numeric > 0
               then abs(round(x.spent::numeric / x.active_budget_amount::numeric * 100)) <= 9007199254740991
               else false end else false end, false) has_budget_used
  from scoped p join positions x on x.project_id = p.id
  left join active_budget b on b.project_id = p.id
  )
  select coalesce(jsonb_object_agg(v.id, jsonb_build_object('currency', f.currency, 'budget_currency', f.budget_currency,
    'at_risk', coalesce(f.at_risk, false), 'over_budget', coalesce(f.over_budget, false),
    'has_budget', coalesce(a.has_budget, false), 'has_budget_used', coalesce(f.has_budget_used, false), 'has_actual', coalesce(a.has_actual, false),
    'restricted', coalesce(a.restricted, false), 'has_delivery', coalesce(d.has_delivery, false))), '{}'::jsonb)
  from visible v left join facts f on f.id = v.id
  left join availability a on a.project_id = v.id left join delivery d on d.project_id = v.id
$$;
revoke all on function public.project_list_health() from public, anon;
grant execute on function public.project_list_health() to authenticated;
