-- 3161 (#3038): the "who may approve" lists read the ledger actuals by category once, and ask once whether the caller holds approval authority.
-- Proof that nothing else changed: the bodies live before 3161 are kept below verbatim but for their names (_was_3161_*), and old = new row for row
-- for every caller (each role, a project manager with and without projects, a stand-in, a light account, a disabled one, another organisation's
-- Admin, nobody, anon) over ledger, second-ledger and document organisations, mixed currencies, and on-hold, closed, archived and undecided records.
-- MUTATION NOTES: restore the rollback bodies ............ the three "once" rows go red
--   drop erp_by_category from gathered, or its category ... the ledger parity rows go red
begin;
create extension if not exists pgtap;
select plan(18);

CREATE FUNCTION public._was_3161_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role()::text as role,
           public.is_active_member() as active_member,
           public.org_reads_erp_ledger() as uses_erp
  ), projects as materialized (
    select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency,
           o.default_currency as org_currency,
           case when c.uses_erp then coalesce(
             (select m.attrs->>'currency'
                from public.external_master_records m
               where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'
                 and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'
               order by m.active desc, m.external_id limit 1),
             o.default_currency)
             else p.currency end as currency,
           c.uses_erp
      from public.projects p
      join caller c on c.org_id = p.org_id
      join public.organizations o on o.id = p.org_id
     where c.active_member
       and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])
       and (p_project_ids is null or p.id = any(p_project_ids))
  ), active_versions as (
    select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency
      from public.budget_versions v
      join projects p on p.id = v.project_id and p.org_id = v.org_id
     where v.status = 'Active'
     order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ), active_budgets as (
    select v.project_id,
           v.currency as budget_currency,
           case when count(li.id) filter (
                        where li.id is not null
                          and (li.budgeted_amount is null
                               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))
                      ) > 0 then null::numeric
                else coalesce(sum(li.budgeted_amount) filter (
                               where li.id is not null
                                 and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')
                             ), 0::numeric)
           end as active_budget_amount
      from active_versions v
      left join public.budget_line_items li
        on li.budget_version_id = v.id and li.org_id = v.org_id
     group by v.project_id, v.currency
  ), pmo_positions as materialized (
    select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete
      from public.project_pmo_positions(
        (select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)
      ) pp
     where exists (select 1 from projects p where not p.uses_erp)
  ), erp_enabled as materialized (
    select true as enabled from projects p where p.uses_erp limit 1
  ), erp_per_project as materialized (
    -- 2789: a short list (a project page, an approval) reads each asked project's actuals; no list or a long one reads
    -- the organisation once. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    -- ponytail: cutoff 10 sits below where one organisation pass beats per-project passes; tune from measurements.
    select coalesce(cardinality(p_project_ids) <= 10, false) as yes
  ), erp_actual_rows as materialized (
    select a.project_id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join lateral public.project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join projects p
      cross join lateral public.project_mapped_actuals(p.id, null) a
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charge_rows as materialized (
    select c.project_id, c.n, c.amount
      from erp_enabled e
      cross join lateral public.equipment_charge_org_actuals(null) c
      join projects p on p.id = c.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, c.n, c.amount
      from erp_enabled e
      cross join projects p
      cross join lateral public.equipment_charge_project_actuals(p.id, null) c
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charges as (
    -- Hire charges are priced in organizations.default_currency; preserve an unknown amount rather than coalescing it.
    select c.project_id,
           sum(c.n)::bigint as charge_count,
           case when count(*) filter (where c.amount is null
                       or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
                else sum(c.amount) end as charge_amount
      from erp_charge_rows c
     group by c.project_id
  ), erp_ledger_readings as materialized (
    -- ERP actual snapshots contain only populated project readings. With no row for the project,
    -- the current model cannot distinguish an authoritative empty ledger from an absent reading;
    -- treat absence as unknown even when an internal charge has an as-of timestamp.
    select distinct s.project_id
      from erp_enabled e
      cross join lateral (
        select latest.snapshot_id
          from public.erp_actuals_snapshot latest
         where latest.org_id = (select org_id from caller)
         order by latest.created_at desc, latest.id desc
         limit 1
      ) generation
      join public.erp_actuals_snapshot s
        on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id
      join projects p on p.id = s.project_id and p.uses_erp
  ), erp_actuals as (
    select a.project_id,
           case when count(*) filter (where a.mapped) = 0
                  or count(*) filter (where a.mapped and (
                       a.actuals_to_date is null
                       or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')
                     )) > 0
                  or bool_or(l.project_id is not null) is not true
                  -- Do not relabel an org-currency hire charge as the ERP/company currency.
                  or (coalesce(max(c.charge_count), 0) > 0
                      and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))
                then null::numeric
                -- project_mapped_actuals_all already includes mapped hire charges. Remove those from its subtotal,
                -- then add all charges once so categories without an ERP account mapping remain in project consumption.
                else sum(a.actuals_to_date) filter (where a.mapped)
                     - coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)
                     + coalesce(max(c.charge_amount), 0::numeric)
           end as actual
      from erp_actual_rows a
      join projects p on p.id = a.project_id and p.uses_erp
      left join erp_ledger_readings l on l.project_id = a.project_id
      left join erp_charges c on c.project_id = a.project_id
     group by a.project_id, p.org_currency, p.currency
  ), gathered as (                                 -- one row per project from each source, then one total: no list is joined to another
    select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency,
           null::text as budget_currency, null::numeric as active_budget_amount,
           null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete,
           null::numeric as actual
      from projects p
    union all
    select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null from active_budgets b
    union all
    select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null
      from pmo_positions pp
    union all
    select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual from erp_actuals ea
  ), project_facts as (
    select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status,
           max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency,
           max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed,
           bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual
      from gathered f
     group by f.project_id
  ), source_positions as (
    select p.project_id,
           case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           p.budget_currency,
           p.active_budget_amount,
           case when p.uses_erp then p.actual else p.spent end as spent,
           case when p.uses_erp then null::numeric
                when p.committed_complete then p.committed
                else null::numeric end as open_commitment,
           case when p.uses_erp then p.actual
                when p.spent_complete and p.spent is not null
                     and p.committed_complete and p.committed is not null
                  then p.spent + p.committed
                else null::numeric end as consumption,
           p.status,
           p.archived_at,
           p.project_currency,
           (p.currency is not null and p.currency = p.project_currency
             and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match
      from project_facts p
  ), ratios as (
    select s.*,
           s.consumption is not null as complete,
           case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match
                then s.consumption / s.active_budget_amount end as used_ratio,
           (s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible
      from source_positions s
  )
  select r.project_id,
         r.ledger_basis,
         r.currency,
         r.budget_currency,
         r.active_budget_amount::text,
         r.spent::text,
         r.open_commitment::text,
         r.consumption::text,
         r.complete,
         r.used_ratio::text,
         case when r.used_ratio is null then null::text else round(r.used_ratio * 100)::text end as used_percent,
         case when r.used_ratio is null then null::text else (r.consumption - r.active_budget_amount)::text end as consumption_variance,
         r.risk_eligible,
         case when not r.risk_eligible then false
              when r.used_ratio is null then null
              else r.used_ratio >= 0.9 end as at_risk
    from ratios r
  ;
end $function$;

CREATE FUNCTION public._was_3161_core(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok
  ), pos as materialized (
    select pp.* from public._was_3161_positions(p_project_ids) pp where (select ok from g)
  ), erp_rows as materialized (
    -- With an accounting system the by-category Actual (project_finance_actuals' ledger branch). 2789: up to 10 ledger
    -- projects read each one's own (project_mapped_actuals); more read the organisation once (project_mapped_actuals_all),
    -- as before. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    select a.project_id, a.category, a.mapped, a.actuals_to_date
      from (select 1 where exists (select 1 from pos where pos.ledger_basis = 'erp')) one
      cross join lateral public.project_mapped_actuals_all(null) a
     where a.project_id in (select pos.project_id from pos where pos.ledger_basis = 'erp')
       and (select count(*) from pos where pos.ledger_basis = 'erp') > 10
    union all
    select pos.project_id, a.category, a.mapped, a.actuals_to_date
      from pos
      cross join lateral public.project_mapped_actuals(pos.project_id, null) a
     where pos.ledger_basis = 'erp' and (select count(*) from pos where pos.ledger_basis = 'erp') <= 10
  ), erp_rec as materialized (
    select r.project_id,
           jsonb_object_agg(r.category::text, jsonb_build_object('mapped', r.mapped, 'amount', r.actuals_to_date)) as by_category
      from erp_rows r
     group by r.project_id
  )
  select pp.project_id,
         jsonb_build_object(
           'basis', pp.ledger_basis,
           'ledger_currency', pp.currency,
           'budget_currency', pp.budget_currency,
           'proj_budget', pp.active_budget_amount::numeric,
           'proj_spent', pp.spent::numeric + cl.amount,
           'proj_open', case when pp.ledger_basis = 'erp' then cs.open else pp.open_commitment::numeric end,
           'proj_reserved', rs.reserved,
           'proj_foreign', coalesce(cs.foreign_amount, false) or rs.foreign_amount or cl.foreign_amount,
           'recorded', coalesce(er.by_category, rec.by_category, '{}'::jsonb))
    from pos pp
    left join lateral (
      select coalesce(sum(c.amount) filter (where c.currency = pp.budget_currency), 0) as open,
             coalesce(bool_or(c.currency is distinct from pp.budget_currency and c.amount <> 0), false) as foreign_amount
        from public.project_committed_spend(pp.project_id) c
       where pp.ledger_basis = 'erp') cs on true
    cross join lateral (
      select coalesce(sum(greatest(0, pr.total_value,
                    coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0)))
                    filter (where pr.currency = pp.budget_currency), 0) as reserved,
             coalesce(bool_or(pr.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.procurements pr
       where pr.org_id = (select public.auth_org_id()) and pr.project_id = pp.project_id
         and pr.status in ('Approved','Vendor Quoted','Quote Selected')) rs
    cross join lateral (
      select coalesce(sum(greatest(0, c.amount)) filter (where c.currency = pp.budget_currency
                       and (pp.ledger_basis = 'erp' or c.status = 'Approved')), 0) as amount,   -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
             coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.expense_claims c
       where c.org_id = (select public.auth_org_id()) and c.project_id = pp.project_id
         and c.kind = 'claim' and c.status in ('Approved','Paid')
         and not (pp.ledger_basis = 'erp' and exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
              and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))) cl
    left join erp_rec er on er.project_id = pp.project_id
    left join lateral (
      select jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
        from public.project_finance_actuals(pp.project_id) a
       where pp.ledger_basis = 'pmo' and a.category is not null) rec on true
  ;
end $function$;

CREATE FUNCTION public._was_3161_routed(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with me as (                                          -- the caller and the approvers they stand in for today
    select auth.uid() as id
    union
    select s.delegator_id from public.approval_stand_ins s
     where s.org_id = public.auth_org_id() and s.stand_in_id = auth.uid() and s.revoked_at is null
       and public.native_org_today(s.org_id) between s.starts_on and s.ends_on
  ), waiting as (                                       -- requests waiting for a decision, never the caller's own
    select pr.project_id from public.procurements pr
     where pr.org_id = public.auth_org_id() and pr.status = 'Requested' and pr.requested_by_id is distinct from auth.uid()
    union
    select c.project_id from public.expense_claims c
     where c.org_id = public.auth_org_id() and c.status = 'Submitted' and c.claimant_id is distinct from auth.uid()
  )
  select f.* from public._was_3161_core(array(
    select p.id from public.projects p
     where public.assert_not_light() and p.org_id = public.auth_org_id() and p.id = any (p_project_ids)                    -- the caller's organisation only
       and public.is_active_member() and (select public.actor_shown_prices())
       and (p.id in (select public.actor_money_projects())
            -- another project: only while a request on it waits for a decision the caller may make
            or (p.id in (select w.project_id from waiting w)                                    -- mut:figures_routed_waiting
                and (exists (select 1 from public.spend_approvers sa                            -- mut:figures_routed_approver
                              where sa.org_id = p.org_id and (sa.project_id = p.id or sa.project_id is null)
                                and sa.profile_id in (select id from me))
                     -- no named project approver: the flat matrix routes to every holder of approval rank (1292)
                     or (public.holds_spend_approval_authority(public.auth_role())
                         and not exists (select 1 from public.spend_approvers sa where sa.org_id = p.org_id and sa.project_id = p.id))))))) f
$function$;

CREATE FUNCTION public._was_3161_figures(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  if p_project_ids = '{}' then return; end if;   -- mut:no_projects_no_work
  return query
  select c.* from public._was_3161_core(p_project_ids) c
   where (select public.money_read_is_internal()) or (select not public.actor_money_scoped())
  union all
  select r.* from public._was_3161_routed(p_project_ids) r
   where not ((select public.money_read_is_internal()) or (select not public.actor_money_scoped()))
  ;
end $function$;

CREATE FUNCTION public._was_3161_purchases(p_ids uuid[])
 RETURNS TABLE(procurement_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with req as materialized (
    select p.id, p.org_id, p.project_id, p.budget_category, p.currency, p.requested_by_id, p.total_value
      from public.procurements p
     where p.id = any (p_ids) and p.status = 'Requested'
  ), it as materialized (
    select i.procurement_id, sum(i.amount) as total, bool_or(i.amount < 0) as has_negative
      from public.procurement_items i
     where i.procurement_id in (select id from req)
     group by i.procurement_id
  ), ev as materialized (
    select e.procurement_id, max(e.created_at) as submitted_at
      from public.procurement_status_events e
     where e.to_status = 'Requested' and e.procurement_id in (select id from req)
     group by e.procurement_id
  ), amt as materialized (
    select req.*, a.amount, ev.submitted_at
      from req
      left join it on it.procurement_id = req.id
      left join ev on ev.procurement_id = req.id
      -- Same CASE as procurement_request_amount (0243): a negative header or line is untrustworthy -> NULL.
      cross join lateral (select case when req.total_value < 0 or coalesce(it.has_negative, false) then null
                                      else greatest(req.total_value, coalesce(it.total, 0)) end as amount) a
  ), pids as materialized (
    select array(select distinct x.project_id from amt x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pf as materialized (
    select f.project_id, f.figures from pids, public._was_3161_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  )
  select amt.id, r.route, r.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf2.id, 'full_name', pf2.full_name)
                            || public.spend_route_stood_for(r.stand_ins, pf2.id)) order by pf2.full_name)
                     from public.profiles pf2 where pf2.id = any (r.approver_ids)), '[]'::jsonb),
         amt.amount, r.line_budget, r.line_used
    from amt
    left join pf on pf.project_id = amt.project_id
    left join lf on lf.project_id = amt.project_id and lf.category = amt.budget_category
    -- Decider = the viewer, unless the viewer is the requester (who never decides: SoD-a).
    cross join lateral public.spend_approval_route_from_figures(
           amt.org_id, amt.project_id, amt.budget_category, amt.amount, amt.currency, amt.requested_by_id,
           nullif(auth.uid(), amt.requested_by_id), amt.submitted_at,
           case when pf.project_id is not null and amt.budget_category is not null and amt.amount >= 0
                then pf.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                else '{}'::jsonb end, amt.id) r
  ;
end $function$;

CREATE FUNCTION public._was_3161_claims(p_ids uuid[])
 RETURNS TABLE(claim_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with cl as materialized (
    select c.id, c.org_id, c.claimant_id, c.project_id, c.budget_category, c.amount, c.currency, c.submitted_at,
           c.imprest_float_id, c.imprest_month
      from public.expense_claims c
     where c.id = any (p_ids) and c.status = 'Submitted'
  ), pids as materialized (
    select array(select distinct x.project_id from cl x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pj as materialized (
    select f.project_id, f.figures from pids, public._was_3161_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  ), base as (
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           r.stand_ins,                                                                                       -- 2910
           (c.imprest_float_id is not null and public.holds_spend_approval_authority(public.auth_role())
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from cl c
      left join pj on pj.project_id = c.project_id
      left join lf on lf.project_id = c.project_id and lf.category = c.budget_category
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when pj.project_id is not null and c.budget_category is not null and c.amount >= 0
                  then pj.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end, null::uuid) r),
  routed as (
    select b.*, case when b.exc then s.ids else b.approver_ids end as ids
      from base b
      left join lateral (
        select coalesce(array_agg(sa.profile_id order by sa.profile_id) filter (
                 where sa.profile_id is distinct from b.claimant_id and sa.profile_id is distinct from b.plan_by
                   and pf.status = 'active' and pf.org_id = b.org_id and public.holds_spend_approval_authority(pf.role)), '{}') as ids
          from public.spend_approvers sa join public.profiles pf on pf.id = sa.profile_id
         where sa.org_id = b.org_id and sa.project_id is null) s on b.exc)
  select b.id,
         case when not b.exc then b.p_route when cardinality(b.ids) > 0 then 'org' else 'admin' end,
         b.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf.id, 'full_name', pf.full_name)
                            || case when b.exc then '{}'::jsonb else public.spend_route_stood_for(b.stand_ins, pf.id) end)
                           order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b
  ;
end $function$;

revoke all on function public._was_3161_positions(uuid[]), public._was_3161_core(uuid[]), public._was_3161_routed(uuid[]), public._was_3161_figures(uuid[]),
  public._was_3161_purchases(uuid[]), public._was_3161_claims(uuid[]) from public, anon;
grant execute on function public._was_3161_positions(uuid[]), public._was_3161_core(uuid[]), public._was_3161_routed(uuid[]), public._was_3161_figures(uuid[]),
  public._was_3161_purchases(uuid[]), public._was_3161_claims(uuid[]) to authenticated;

-- ── fixture: Z = ledger organisation (12 projects, more than the short-list cutoff), W = ledger organisation whose accounting company keeps another
-- currency than the organisation, Y = document organisation with projects in two currencies. ids come from their names.
create function pg_temp.id(t text) returns uuid language sql immutable as $$ select md5('3161-' || t)::uuid $$;
set local session_replication_role = replica;
insert into organizations (id, name, default_currency, default_timezone) values
  (pg_temp.id('Z'), '3161 ledger', 'IDR', 'UTC'), (pg_temp.id('W'), '3161 second ledger', 'IDR', 'UTC'), (pg_temp.id('Y'), '3161 documents', 'USD', 'UTC');
create temp table _who as
select o || k as key, pg_temp.id(o || k) as id, pg_temp.id(o) as org_id, role::user_role as role, status, built_in
  from (values ('Admin', 'Admin', 'active', null), ('Finance', 'Finance', 'active', null), ('Exec', 'Executive', 'active', null),
               ('PM', 'Project Manager', 'active', null), ('PMnone', 'Project Manager', 'active', null), ('PMstandin', 'Project Manager', 'active', null),
               ('Eng', 'Engineer', 'active', null), ('Light', 'Engineer', 'active', 'foreman'), ('Off', 'Admin', 'disabled', null)) r(k, role, status, built_in)
  cross join unnest(array['Z', 'W', 'Y']) o
 where o = 'Z' or k in ('Admin', 'PM', 'Eng');
insert into auth.users (id, email) select id, '3161-' || lower(key) || '@example.test' from _who;
insert into profiles (id, org_id, full_name, email, role, status, built_in_role)
  select id, org_id, key, '3161-' || lower(key) || '@example.test', role, status::profile_status, built_in from _who;
insert into approval_stand_ins (org_id, delegator_id, stand_in_id, starts_on, ends_on, created_by, covers_spending, covers_spending_by)
  values (pg_temp.id('Z'), pg_temp.id('ZPM'), pg_temp.id('ZPMstandin'), current_date - 1, current_date + 1, pg_temp.id('ZAdmin'), true, pg_temp.id('ZAdmin'));

create temp table _proj as
select o, g, pg_temp.id(o || 'p' || g) as id, pg_temp.id(o) as org_id,
       (array['On Hold', 'Close Out', 'Ongoing Project', 'Internal Project'])[1 + g % 4]::project_status as status,
       case when o = 'Y' and g = 2 then 'IDR' when o = 'Y' then 'USD' else 'IDR' end as currency
  from (values ('Z', 12), ('W', 3), ('Y', 4)) v(o, n) cross join lateral generate_series(1, n) g;
insert into projects (id, org_id, name, status, currency, pmo_project_number, project_manager_id, archived_at)
  select id, org_id, o || g, status, currency, o || g, case when g <= 3 then pg_temp.id(o || 'PM') end, case when g = 4 then now() end from _proj;
-- Active budgets, except on Z12 (Draft only); Z6 keeps its budget in another currency; the third project of each has a small one
insert into budget_versions (id, org_id, project_id, version, name, status, currency, activated_at)
  select pg_temp.id(o || 'v' || g), org_id, id, 1, 'V1', case when o = 'Z' and g = 12 then 'Draft' else 'Active' end::budget_status,
         case when o = 'Z' and g = 6 then 'USD' else currency end, now() - interval '9 days' from _proj;
insert into budget_line_items (org_id, budget_version_id, category, budgeted_amount)
  select org_id, pg_temp.id(o || 'v' || g), c, case when g = 3 then 10 else 100000 end from _proj, unnest(array['Labor', 'Materials', 'Equipment']::budget_category[]) c;

-- purchases: history in every status with payments and bills, one order in a foreign currency, one with no category; then the requests
insert into procurements (id, org_id, title, status, total_value, currency, project_id, budget_category, requested_by_id)
  select pg_temp.id(o || g || 'b' || s), org_id, 'B', s, 100 * g + 7, case when g = 5 and s = 'Ordered' then 'EUR' else currency end, id,
         case when g = 2 and s = 'Paid' then null when g % 2 = 0 then 'Labor' else 'Materials' end::budget_category, pg_temp.id(o || 'Eng')
    from _proj, unnest(enum_range(null::procurement_status)) s where s <> 'Requested';
insert into payments (org_id, procurement_id, amount, currency, status, date)
  select org_id, id, total_value, currency, 'Paid', current_date from procurements where status = 'Paid' and org_id in (select org_id from _proj);
insert into procurement_invoices (org_id, procurement_id, amount, currency, status, tax_treatment, tax_amount)
  select org_id, id, total_value, currency, 'Received', 'exclusive', round(total_value * 0.11, 2) from procurements
   where status in ('Paid', 'Vendor Invoiced') and org_id in (select org_id from _proj);
create temp table _ask (kind text, id uuid, org_id uuid);
create temp table _req as
select p.*, k, pg_temp.id(p.o || p.g || 'r' || k) as req_id from _proj p, unnest(array['Labor', 'Materials', 'Overheads', 'none', 'noproject', 'foreign', 'big', 'closed']) k
 where p.g <= 5 or k = 'Labor';
insert into procurements (id, org_id, title, status, total_value, currency, project_id, budget_category, requested_by_id)
  select req_id, org_id, 'R' || k, case when k = 'closed' then 'Cancelled' else 'Requested' end::procurement_status, case when k = 'big' then 900000 else 50 end,
         case when k = 'foreign' then 'EUR' else currency end, case when k <> 'noproject' then id end,
         case when k in ('Labor', 'Materials', 'Overheads') then k when k <> 'none' then 'Labor' end::budget_category,
         pg_temp.id(o || case when g = 2 then 'PM' else 'Eng' end) from _req;
insert into _ask select 'purchase', req_id, org_id from _req;

-- site cash floats with a plan, and claims against them: inside the plan, over it, closed; claims without a float; approved and paid claims
insert into imprest_floats (id, org_id, project_id, custodian_id, float_amount, currency, created_by)
  select pg_temp.id(o || 'f' || g), org_id, id, pg_temp.id(o || 'PM'), 100000, currency, pg_temp.id(o || 'Admin') from _proj;
insert into imprest_plans (id, org_id, float_id, month, status, author_id, approved_by)
  select pg_temp.id(o || 'm' || g), org_id, pg_temp.id(o || 'f' || g), date_trunc('month', now())::date, 'Approved', pg_temp.id(o || 'PM'), pg_temp.id(o || 'Admin') from _proj;
insert into imprest_plan_lines (org_id, plan_id, budget_category, planned_amount) select org_id, pg_temp.id(o || 'm' || g), 'Labor', 100 from _proj;
create temp table _claim as
select p.*, k, pg_temp.id(p.o || p.g || 'c' || k) as claim_id from _proj p, unnest(array['float', 'floatover', 'plain', 'none', 'closed', 'Approved', 'Paid']) k
 where p.g <= 5 or k in ('plain', 'floatover', 'Approved', 'Paid');
insert into expense_claims (id, org_id, claimant_id, title, project_id, budget_category, amount, currency, status, submitted_at, imprest_float_id, imprest_month)
  select claim_id, org_id, pg_temp.id(o || case when g = 2 then 'PM' else 'Eng' end), k, id, case when k <> 'none' then 'Labor' end::budget_category,
         case when k = 'floatover' then 500 else 20 + g end, case when g = 5 and k = 'Paid' then 'EUR' else currency end,
         case when k in ('Approved', 'Paid') then k when k = 'closed' then 'Rejected' else 'Submitted' end::expense_claim_status, now(),
         case when k like 'float%' then pg_temp.id(o || 'f' || g) end, case when k like 'float%' then date_trunc('month', now())::date end from _claim;
insert into _ask select 'claim', claim_id, org_id from _claim where k not in ('Approved', 'Paid');
-- named approvers: a senior set in Z, a project approver on Z1 to Z3; W and Y stay on the flat matrix
insert into spend_approvers (org_id, project_id, profile_id) values (pg_temp.id('Z'), null, pg_temp.id('ZExec')), (pg_temp.id('Z'), null, pg_temp.id('ZAdmin'));
insert into spend_approvers (org_id, project_id, profile_id) select org_id, id, pg_temp.id('ZPM') from _proj where o = 'Z' and g <= 3;

-- the two ledgers: accounts, a category without one, a rule that splits a cost over two projects, hire charges, and readings (none for Z9)
insert into external_org_bindings (id, org_id, external_tier, site_url, secret_ref, config, activated_at, status) values
  (pg_temp.id('Zbind'), pg_temp.id('Z'), 'erpnext', 'https://example.test', 'test', '{"company":"C"}', now(), 'active'),
  (pg_temp.id('Wbind'), pg_temp.id('W'), 'odoo', 'https://example.test', 'test', '{"company":"C","ledger_basis_at":"2026-01-01"}', now(), 'active');
insert into external_master_records (org_id, external_tier, kind, external_id, name, active, attrs, source_write_date)
  values (pg_temp.id('W'), 'odoo', 'company', '1', 'C', true, '{"currency":"USD"}', now());
insert into erp_account_mirror (org_id, company, erp_name, account_name, root_type, report_type, parent_account, is_group, account_currency, lft, rgt, refresh_id)
  select pg_temp.id(o), 'C', a, a, 'Expense', 'Profit and Loss', null, false, 'IDR', 2 * n - 1, 2 * n, pg_temp.id('refresh')
    from unnest(array['Z', 'W']) o, unnest(array['Salary', 'Cost', 'Rent']) with ordinality u(a, n);
insert into budget_category_account_map (org_id, category, erp_account, is_push_target)
  select pg_temp.id(o), c::budget_category, a, true from unnest(array['Z', 'W']) o, (values ('Labor', 'Salary'), ('Materials', 'Cost'), ('Overheads', 'Rent')) m(c, a);
insert into erp_gl_entry_mirror (org_id, erp_name, company, account, fiscal_year, voucher_type, voucher_no, posting_date, debit, credit, is_cancelled, erp_modified)
  select pg_temp.id('Z'), 'GL' || i, 'C', 'Rent', '2026', 'Journal Entry', 'JV' || i, date '2026-01-01' + i, i * 3, 0, false, '1' from generate_series(1, 60) i;
insert into cost_attribution_rules (id, org_id, rule_key, version, name, match_account, effective_from, specificity, is_current)
  values (pg_temp.id('rule'), pg_temp.id('Z'), pg_temp.id('rulekey'), 1, 'Rent split', 'Rent', '2025-01-01', 2, true);
insert into cost_attribution_rule_targets (rule_id, org_id, position, project_id, percent)
  values (pg_temp.id('rule'), pg_temp.id('Z'), 0, pg_temp.id('Zp1'), 33.33), (pg_temp.id('rule'), pg_temp.id('Z'), 1, pg_temp.id('Zp2'), 66.67);
insert into equipment_assets (id, org_id, code, name, default_unit) select pg_temp.id(o || 'gen'), pg_temp.id(o), 'GEN', 'Generator', 'hours' from unnest(array['Z', 'Y']) o;
insert into equipment_costing_settings (org_id, asset_id, setting_key, version, basis, work_rate, rate_unit, charge_category, effective_from)
  select pg_temp.id(o), pg_temp.id(o || 'gen'), pg_temp.id(o || 'rate'), 1, 'hire_rate', 50, 'hours', 'Equipment', '2025-01-01' from unnest(array['Z', 'Y']) o;
insert into equipment_usage_entries (org_id, asset_id, project_id, work_date, quantity, unit, kind, status, author_id, approver_id, approved_at)
  select pg_temp.id(o), pg_temp.id(o || 'gen'), pg_temp.id(o || 'p' || g), '2026-02-01', 5, 'hours', 'work', 'Approved', pg_temp.id(o || 'Eng'), pg_temp.id(o || 'Admin'), now()
    from unnest(array['Z', 'Y']) o, generate_series(1, 2) g;
insert into erp_actuals_snapshot (org_id, project_id, account, fiscal_year, debit, credit, net, as_of, snapshot_id)
  select org_id, id, a, '2026', 100 * g, 0, case when g = 8 and a = 'Cost' then null else 100 * g end, now(), pg_temp.id(o || 'reading')
    from _proj, unnest(array['Salary', 'Cost']) a where o in ('Z', 'W') and g <> 9;
set local session_replication_role = origin;
analyze projects; analyze procurements; analyze payments; analyze procurement_invoices; analyze budget_versions; analyze budget_line_items; analyze expense_claims;
analyze erp_actuals_snapshot; analyze erp_gl_entry_mirror; analyze cost_attribution_rules; analyze cost_attribution_rule_targets; analyze equipment_usage_entries;

-- ── parity: each pair of bodies, for each caller, as a signed-in client and inside definer code ─────────────────────────────────────────
create function pg_temp.answer(p_fn text, p_ids uuid[]) returns jsonb language plpgsql as $$
declare v jsonb;
begin
  execute format('select jsonb_build_object(''rows'', coalesce(jsonb_agg(to_jsonb(x) order by to_jsonb(x)::text), ''[]'')) from public.%I($1) x', p_fn) into v using p_ids;
  return v;
exception when others then
  return jsonb_build_object('refused', sqlstate, 'message', case when sqlstate = '42501' and sqlerrm like 'permission denied for function%' then 'function' else sqlerrm end);
end $$;
create temp table _seen (pair text, who text, org uuid, how text, list text, was jsonb, now jsonb);
create temp table _lists as
select 'purchase' as kind, org_id, 'one ' || req_id as list, array[req_id] as ids from _req where k = 'Labor'
union all select 'claim', org_id, 'one ' || claim_id, array[claim_id] from _claim where k = 'floatover'
union all select kind, org_id, 'all', array_agg(id order by id) from _ask group by kind, org_id
union all select kind, org_id, 'odd', (array_agg(id order by id))[1:6] || (array_agg(id order by id))[1] || null::uuid from _ask group by kind, org_id
union all select 'project', org_id, 'one ' || id, array[id] from _proj
union all select 'project', org_id, 'ten', (array_agg(id order by g))[1:10] from _proj group by org_id
union all select 'project', org_id, 'all', array_agg(id order by g) from _proj group by org_id
union all select 'project', org_id, 'odd', (array_agg(id order by g))[1:3] || (array_agg(id order by g))[1] || null::uuid || pg_temp.id('Yp1') from _proj group by org_id
union all select k, o.org_id, x.list, x.ids from unnest(array['purchase', 'claim', 'project']) k, (select distinct org_id from _proj) o, (values ('empty', '{}'::uuid[]), ('absent', null)) x(list, ids);
do $do$
declare c record; l record; f record; v_was jsonb; v_now jsonb; v_how text;
begin
  for c in select key, id, org_id, 'authenticated' as as_role from _who union all select 'nobody', null, pg_temp.id('Z'), 'authenticated'
           union all select 'anon', null, pg_temp.id('Z'), 'anon' union all select 'outsider', pg_temp.id('YAdmin'), pg_temp.id('Z'), 'authenticated' loop
    perform set_config('request.jwt.claims', case when c.id is null then '{}' else json_build_object('sub', c.id, 'role', c.as_role)::text end, true);
    foreach v_how in array array['client', 'definer'] loop
      -- inside definer code the row rules do not apply, so one caller of each kind is enough
      continue when v_how = 'definer' and c.key not in ('ZAdmin', 'ZPM', 'ZEng', 'ZLight', 'WAdmin', 'YAdmin', 'nobody');
      for f in select * from (values ('purchase', 'get_procurement_approval_routes', '_was_3161_purchases'), ('claim', 'get_expense_claim_approval_routes', '_was_3161_claims'),
                                     ('project', 'spend_approval_project_figures', '_was_3161_figures'), ('project', 'spend_route_project_figures_core', '_was_3161_core'),
                                     ('project', 'project_budget_positions', '_was_3161_positions')) x(kind, now_fn, was_fn) loop
        for l in select list, ids from _lists where kind = f.kind and org_id = c.org_id
                   -- the cutoff of ten projects lies in the positions; the two figure reads above them take the other lists
                   and (list <> 'ten' or f.now_fn = 'project_budget_positions')
                   and (list not like 'one %' or f.now_fn not like 'spend%')
                   -- one record at a time: for the callers a decision depends on, as the screens ask
                   and (list not like 'one %' or (v_how = 'client' and c.key in ('ZAdmin', 'ZPM', 'WAdmin', 'YAdmin'))) loop
          if v_how = 'client' then perform set_config('role', c.as_role, true); end if;
          v_was := pg_temp.answer(f.was_fn, l.ids); v_now := pg_temp.answer(f.now_fn, l.ids);
          perform set_config('role', 'postgres', true);
          insert into _seen values (f.now_fn, c.key, c.org_id, v_how, l.list, v_was, v_now);
        end loop;
      end loop;
    end loop;
  end loop;
end $do$;
select is((select string_agg(distinct format('%s %s %s %s', pair, who, how, list), '; ') from _seen where pair = p.pair and was is distinct from now), null,
          p.pair || ': the earlier body and the new one give the same rows and the same refusals')
  from (values ('get_procurement_approval_routes'), ('get_expense_claim_approval_routes'), ('spend_approval_project_figures'),
               ('spend_route_project_figures_core'), ('project_budget_positions')) p(pair);

-- the comparison is not an empty one
create temp view _rows as select s.pair, s.who, s.how, r.r from _seen s, jsonb_array_elements(s.now->'rows') r(r) where s.list = 'all';
select ok((select count(distinct who) = (select count(*) + 3 from _who) from _seen), 'every caller was compared');
select ok((select array_agg(distinct r->>'reason') @> array['within_budget', 'exceeds_line', 'no_active_budget', 'no_category', 'no_project', 'currency_mismatch', 'spending_unknown', 'spending_not_visible']
             from _rows where pair = 'get_procurement_approval_routes'), 'the purchases compared cover the reasons a route can give');
select ok((select bool_or((r->>'is_exception')::boolean) and bool_or(not (r->>'is_exception')::boolean) from _rows where pair = 'get_expense_claim_approval_routes' and who = 'ZAdmin'),
  'site cash claims inside and over their plan were compared');
select ok((select count(*) from _rows where pair = 'spend_route_project_figures_core' and r->'figures'->>'basis' = 'erp' and jsonb_path_exists(r, '$.figures.recorded.*.amount ? (@ > 0)')) > 20
          and (select count(*) from _rows where pair = 'spend_route_project_figures_core' and r->'figures'->>'basis' = 'pmo' and jsonb_path_exists(r, '$.figures.recorded.*.amount ? (@ > 0)')) > 3,
  'ledger and document projects with recorded spending were compared');
select ok((select count(distinct r->'figures'->>'ledger_currency') from _rows where pair = 'spend_route_project_figures_core') >= 2, 'more than one currency was compared');
select ok((select bool_or(now ? 'refused') from _seen where who = 'anon') and (select bool_or(now ? 'refused') from _seen where who = 'ZLight'),
  'a caller without an account and a phone-only account are refused, as before');
select ok((select coalesce(bool_and(now->'rows' = '[]'), false) from _seen where who in ('nobody', 'ZOff', 'outsider') and how = 'client' and pair like 'get_%'),
  'a disabled account, another organisation''s Admin and nobody read no route');

-- ── once: how often each read runs inside one call ──────────────────────────────────────────────────────────────────────────────────
set local track_functions = 'all';
create function pg_temp.runs(p_sub uuid, p_sql text, p_fn text, p_as text default 'authenticated') returns bigint language plpgsql as $$
declare v_before bigint; v_after bigint;
begin
  select coalesce(sum(calls), 0) into v_before from pg_stat_xact_user_functions where schemaname = 'public' and funcname = p_fn;
  perform set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
  perform set_config('role', p_as, true);
  execute p_sql;
  perform set_config('role', 'postgres', true);
  select coalesce(sum(calls), 0) into v_after from pg_stat_xact_user_functions where schemaname = 'public' and funcname = p_fn;
  return v_after - v_before;
end $$;
create function pg_temp.ask(p_fn text, p_kind text, p_projects int) returns text language sql as $$
  select format('select * from public.%I(%L::uuid[])', p_fn, array(select pg_temp.id('Z' || g || case p_kind when 'purchase' then 'rLabor' else 'cplain' end) from generate_series(1, p_projects) g)) $$;
select is(pg_temp.runs(pg_temp.id('ZAdmin'), pg_temp.ask('get_procurement_approval_routes', 'purchase', 5), 'project_mapped_actuals'), 5::bigint,
  'purchases on five ledger projects read the actuals by category of each project once');
select is(pg_temp.runs(pg_temp.id('ZAdmin'), pg_temp.ask('get_expense_claim_approval_routes', 'claim', 5), 'project_mapped_actuals'), 5::bigint,
  'claims on five ledger projects read the actuals by category of each project once');
select is(pg_temp.runs(pg_temp.id('ZAdmin'), pg_temp.ask('get_procurement_approval_routes', 'purchase', 11), 'project_mapped_actuals_all'), 1::bigint,
  'purchases on more than ten ledger projects read the organisation''s actuals by category once');
-- no Active budget, no senior set, and inside definer code (the row rules of the site cash tables ask the same question): nothing else in these
-- answers asks for the caller's authority, so what is counted is the site cash check
set local session_replication_role = replica;
update budget_versions set status = 'Draft' where org_id = pg_temp.id('Y');
set local session_replication_role = origin;
select is(pg_temp.runs(pg_temp.id('YAdmin'), format('select * from public.get_expense_claim_approval_routes(%L::uuid[])',
    array(select claim_id from _claim where o = 'Y' and k like 'float%')), 'holds_spend_approval_authority', 'postgres'), 1::bigint,
  'eight site cash claims ask once whether the caller holds approval authority');

select ok(not has_function_privilege('anon', 'public.project_budget_positions_with_actuals(uuid[], boolean)', 'execute')
          and not (select prosecdef from pg_proc where oid = 'public.project_budget_positions_with_actuals(uuid[], boolean)'::regprocedure),
  'the shared read runs with the caller''s own row rules and is closed to visitors without an account');
select is((select count(*) from _seen where list = 'all')::int, (select count(*)::int * 5 + 15 + 35 from _who), 'every list of everything was compared: each caller as a client, seven of them inside definer code');
select * from finish();
rollback;
