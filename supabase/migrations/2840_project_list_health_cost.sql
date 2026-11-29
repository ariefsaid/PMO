-- 2838: the Projects list health read does less work for the same answer.
-- Before, it called the full budget-positions engine and the availability helper (each reading the spending
-- positions) and joined every milestone to all of its tasks. Now:
--   * a milestone's delivery signal is two existence probes (direct leaf task, leaf task of a live group), not a fan-out join;
--   * a document-basis organisation reads the spending positions once and takes the five fields it needs from them
--     (latest Active budget version, its amount, the engine's used-ratio and 0.9 risk rule); when the caller sees
--     prices the same rows give the availability verdict, otherwise the definer availability helper runs as before;
--   * an accounting-ledger organisation keeps project_budget_positions and the availability helper unchanged.
-- The positions and allocation engines are not modified. Scope, role, money-scope and hidden-price rules are the
-- ones of 2837 (supabase/tests/2840_project_list_health_cost.test.sql proves old body = new body per role and basis).
-- drops: project_list_health() | "public.is_active_member() active, public.actor_money_scoped() money_scoped" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "select * from public.project_list_money_availability((select coalesce(array_agg(id), '{}'::uuid[]) from scoped))" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "(m.input_pct is not null or count(t.id) > 0) has_signal" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "left join public.tasks t on (t.milestone_id = m.id or exists (" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "select 1 from public.task_groups g where g.id = t.task_group_id and g.milestone_id = m.id and g.archived_at is null))" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "and t.archived_at is null and not exists (" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "select 1 from public.tasks child where child.parent_task_id = t.id and child.archived_at is null and child.tombstoned_at is null)" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "group by m.id" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "select x.* from public.project_budget_positions((select coalesce(array_agg(id), '{}'::uuid[]) from scoped)) x" | Restated for the cheaper read: the same facts through existence probes, one shared spending read and the unchanged engines for ledger organisations.
-- drops: project_list_health() | "public.actor_shown_prices() shown, public.actor_is_light() light" | The field-account and price-visibility tests keep the 2837 meaning; the caller row also carries the ledger test, and the availability helper is read only for ledger organisations.
-- drops: project_list_health() | "select a.* from caller c cross join lateral public.project_list_money_availability((select coalesce(array_agg(id), '{}'::uuid[]) from scoped)) a" | The field-account and price-visibility tests keep the 2837 meaning; the caller row also carries the ledger test, and the availability helper is read only for ledger organisations.
-- drops: project_list_health() | "where c.light is not true" | The field-account and price-visibility tests keep the 2837 meaning; the caller row also carries the ledger test, and the availability helper is read only for ledger organisations.
-- Access: a caller whose prices are hidden (actor_shown_prices) reads no money availability and no money figures
-- through the list read (the scope is empty for it); project_list_money_availability (2837) refuses it too.
-- Reverse: rollback/2840_project_list_health_cost_down.sql (the 2837 body verbatim).

create or replace function public.project_list_health()
returns jsonb
language sql stable security invoker set search_path = public, pg_temp as $$
  with caller as materialized (
    select public.auth_org_id() org_id, public.auth_role()::text role,
           public.is_active_member() active, public.actor_money_scoped() money_scoped,
           public.org_reads_erp_ledger() erp, public.actor_shown_prices() shown, public.actor_is_light() light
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
  ), scoped_ids as materialized (
    select coalesce(array_agg(id), '{}'::uuid[]) ids from scoped
  ), pmo_rows as materialized (
    -- Document-basis organisations: the spending positions are read once and feed both the ranking facts and
    -- the availability verdict (a caller whose prices are hidden has an empty scope, so reads none of it).
    select pp.* from caller c cross join lateral public.project_pmo_positions((select ids from scoped_ids)) pp
    where not c.erp
  ), availability as materialized (
    -- Accounting-ledger organisations keep the definer availability read; a field account is never sent to it.
    select a.* from caller c cross join lateral public.project_list_money_availability((select ids from scoped_ids)) a
    where c.erp and c.light is not true
    union all
    select s.id, exists (select 1 from public.budget_versions v where v.project_id = s.id and v.status = 'Active'
                           and v.org_id = (select org_id from caller)),
      coalesce(coalesce(pp.spent_complete, true) and pp.spent::text ~ '^-?[0-9]+([.][0-9]{1,2})?$' and s.currency ~ '^[A-Z]{3}$', false),
      false
    from scoped s left join pmo_rows pp on pp.project_id = s.id
    where not (select erp from caller)
  ), milestone_signal as (
    -- A milestone has a delivery signal when it carries an input percentage or any live leaf task belongs to it,
    -- directly or through a live task group. Two existence probes replace the OR join that fanned every
    -- milestone out to all of its tasks.
    select m.id, m.project_id, m.weight,
      (m.input_pct is not null
       or exists (select 1 from public.tasks t where t.milestone_id = m.id and t.archived_at is null
         and not exists (select 1 from public.tasks child where child.parent_task_id = t.id
           and child.archived_at is null and child.tombstoned_at is null))
       or exists (select 1 from public.task_groups g join public.tasks t on t.task_group_id = g.id
         where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
         and not exists (select 1 from public.tasks child where child.parent_task_id = t.id
           and child.archived_at is null and child.tombstoned_at is null))) has_signal
    from public.project_milestones m join visible p on p.id = m.project_id
  ), delivery as (
    select project_id, bool_or(has_signal) and sum(weight) <> 0 has_delivery
    from milestone_signal group by project_id
  ), positions as materialized (
    -- Accounting-ledger organisations keep the full positions engine. Document-basis organisations need five of
    -- its fields: read the same pieces directly (the latest Active budget version and its amount, the document
    -- spending position) and apply the engine's used-ratio and risk rule.
    select x.project_id, x.currency, x.budget_currency, x.at_risk, x.spent, x.active_budget_amount
    from caller c cross join lateral public.project_budget_positions((select ids from scoped_ids)) x
    where c.erp
    union all
    select s.id, s.currency, ab.budget_currency,
      case when not s.eligible then false when r.ratio is null then null else r.ratio >= 0.9 end,
      pp.spent::text, ab.amount::text
    from (select p.id, p.currency, (p.archived_at is null and p.status::text = any(public.active_delivery_project_statuses())) eligible
          from public.projects p join scoped sp on sp.id = p.id where not (select erp from caller)) s
    left join lateral (
      select v.currency budget_currency,
        case when count(li.id) filter (where li.id is not null and (li.budgeted_amount is null
               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))) > 0 then null::numeric
          else coalesce(sum(li.budgeted_amount) filter (where li.id is not null
               and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')), 0::numeric) end amount
      from (select v2.id, v2.currency from public.budget_versions v2
            where v2.project_id = s.id and v2.status = 'Active' and v2.org_id = (select org_id from caller)
            order by v2.version desc, v2.created_at desc, v2.id desc limit 1) v
      left join public.budget_line_items li on li.budget_version_id = v.id and li.org_id = (select org_id from caller)
      group by v.currency) ab on true
    left join pmo_rows pp on pp.project_id = s.id
    left join lateral (select case when pp.spent_complete and pp.spent is not null and pp.committed_complete and pp.committed is not null
        and ab.amount > 0 and s.currency is not null and ab.budget_currency = s.currency
        then (pp.spent + pp.committed) / ab.amount end ratio) r on true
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
