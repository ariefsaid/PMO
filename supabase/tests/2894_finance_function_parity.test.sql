-- S26: frozen pre-change bodies; compare exact JSON, text numerics, NULLs and error diagnostics.
-- Synthetic fixtures deliberately bypass write guards to exercise historical ERP states; reads use real RLS.
-- Every role has the full finance/list matrix and the wrapper cases at the baseline settings; representative roles
-- also exercise every wrapper case in the other ledger/price settings. The manual performance proof sets
-- s26_heavy=true before including this file: 500 projects / 812 invoices / 405 receipts / 5,000 snapshot rows.
\if :{?s26_heavy}
\else
\set s26_heavy false
\endif
\if :s26_heavy
\set s26_projects 500
\set s26_invoices 400
\set s26_receipts 200
\set s26_project_three_cash 3400
\else
\set s26_projects 12
\set s26_invoices 24
\set s26_receipts 12
\set s26_project_three_cash 200
\endif
begin;
create extension if not exists pgtap;
select no_plan();
create function public._s26_old_cost_attribution_project_actuals_scoped(p_project_id uuid, p_fiscal_year text) returns TABLE(category budget_category, n bigint, amount numeric, source_sum numeric, as_of timestamp with time zone)
  language sql stable security definer set search_path = public, pg_temp as $$
  select * from public.cost_attribution_project_actuals_core(p_project_id, p_fiscal_year) where public.assert_not_light() and public.project_money_in_scope(p_project_id)
$$;

create function public._s26_old_equipment_charge_project_actuals_scoped(p_project_id uuid, p_fiscal_year text) returns TABLE(category budget_category, n bigint, amount numeric, as_of timestamp with time zone)
  language sql stable security definer set search_path = public, pg_temp as $$
  select * from public.equipment_charge_project_actuals_core(p_project_id, p_fiscal_year) where public.assert_not_light() and public.project_money_in_scope(p_project_id)
$$;

create function public._s26_old_cost_attribution_project_actuals(p_project_id uuid, p_fiscal_year text DEFAULT NULL::text) returns TABLE(category budget_category, n bigint, amount numeric, source_sum numeric, as_of timestamp with time zone)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  -- A light account is refused on both paths: _core and _scoped each call assert_not_light (definer-only).
  if public.money_read_is_internal() then
    return query select * from public.cost_attribution_project_actuals_core(p_project_id, p_fiscal_year);
  else
    return query select * from public._s26_old_cost_attribution_project_actuals_scoped(p_project_id, p_fiscal_year);
  end if;
end $$;

create function public._s26_old_equipment_charge_project_actuals(p_project_id uuid, p_fiscal_year text DEFAULT NULL::text) returns TABLE(category budget_category, n bigint, amount numeric, as_of timestamp with time zone)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  -- A light account is refused on both paths: _core and _scoped each call assert_not_light (definer-only).
  if public.money_read_is_internal() then
    return query select * from public.equipment_charge_project_actuals_core(p_project_id, p_fiscal_year);
  else
    return query select * from public._s26_old_equipment_charge_project_actuals_scoped(p_project_id, p_fiscal_year);
  end if;
end $$;

CREATE OR REPLACE FUNCTION public._s26_old_project_mapped_actuals(p_project_id uuid, p_fiscal_year text DEFAULT NULL::text)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with generation as (
    select s.snapshot_id from public.erp_actuals_snapshot s
    where s.org_id = public.auth_org_id()
    order by s.created_at desc,s.id desc limit 1
  ), reading as (
    select s.* from public.erp_actuals_snapshot s
    where s.org_id = public.auth_org_id() and s.project_id = p_project_id
      and s.snapshot_id = (select snapshot_id from generation)
      and (p_fiscal_year is null or s.fiscal_year = p_fiscal_year)
      and exists (select 1 from public.projects p where p.id = p_project_id
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id)))
  ), mapped_categories as (
    select distinct m.category from public.budget_category_account_map m
    where m.org_id = public.auth_org_id()
  ), actuals as (
    select m.category,count(*) as n,
      case when count(*) filter(where r.net is null or r.net::text in ('NaN','Infinity','-Infinity')) > 0
           then null else sum(r.net) end as amount,
      sum(r.net) as source_sum
    from reading r join public.budget_category_account_map m
      on m.org_id = r.org_id and m.erp_account = r.account
    group by m.category
  ), attributed as (
    -- #1271: rule-attributed untagged ledger lines, same category map (0376).
    select x.* from public._s26_old_cost_attribution_project_actuals(p_project_id,p_fiscal_year) x
    where exists (select 1 from public.projects p where p.id = p_project_id
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id)))
  ), charged as (                                                                   -- 0497 OQ-3 / FR-EQU-051
    select x.* from public._s26_old_equipment_charge_project_actuals(p_project_id,p_fiscal_year) x
    where exists (select 1 from public.projects p where p.id = p_project_id
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id)))
  ), reading_as_of as (
    select greatest((select max(as_of) from reading),(select max(as_of) from attributed),
                    (select max(as_of) from charged)) as v                           -- 0497
  )
  select c.category,mc.category is not null,coalesce(a.n,0) + coalesce(t.n,0) + coalesce(q.n,0) > 0,     -- 0497 q
    case when mc.category is null or (select v from reading_as_of) is null then null
         when coalesce(a.n,0) + coalesce(t.n,0) + coalesce(q.n,0) = 0 then 0::numeric                       -- 0497 q
         when (a.n > 0 and a.amount is null) or (t.n > 0 and t.amount is null) then null
         else coalesce(a.amount,0) + coalesce(t.amount,0) + coalesce(q.amount,0) end,                       -- 0497 q
    (select v from reading_as_of),
    case when coalesce(a.n,0) + coalesce(t.n,0) = 0                                  -- 0497 budget-vs-actual
         then case when q.n > 0 then q.amount end                                    -- 0497 charge-only (null when none)
         else (case when a.n > 0 and t.n > 0 then a.source_sum + t.source_sum        -- 0376 verbatim
                    when a.n > 0 then a.source_sum
                    when t.n > 0 then t.source_sum end)
              + coalesce(case when q.n > 0 then q.amount end,0) end,                 -- 0497
    case when mc.category is null or (select v from reading_as_of) is null then null
         when a.n > 0 then a.amount else 0::numeric end,
    case when mc.category is null or (select v from reading_as_of) is null then null
         when t.n > 0 then t.amount else 0::numeric end,
    case when mc.category is null or (select v from reading_as_of) is null then null
         when q.n > 0 then q.amount else 0::numeric end                              -- 0497 equipment_charge_to_date
  from unnest(enum_range(null::public.budget_category)) c(category)
  left join mapped_categories mc on mc.category = c.category
  left join actuals a on a.category = c.category
  left join attributed t on t.category = c.category
  left join charged q on q.category = c.category                                     -- 0497
$function$
;

CREATE OR REPLACE FUNCTION public._s26_old_project_mapped_actuals_all(p_fiscal_year text DEFAULT NULL::text)
 RETURNS TABLE(project_id uuid, category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with visible as (
    select p.id from public.projects p
  ), in_scope as (                                     -- a client's money reads only projects in scope (2751)
    select v.id from visible v
     where (select public.money_read_is_internal()) or (select not public.actor_money_scoped())
        or v.id in (select public.actor_money_projects())
  ), generation as (
    select s.snapshot_id from public.erp_actuals_snapshot s
    where s.org_id = public.auth_org_id()
    order by s.created_at desc,s.id desc limit 1
  ), reading as materialized (
    select s.* from public.erp_actuals_snapshot s
    where s.org_id = public.auth_org_id() and s.project_id in (select id from in_scope)
      and s.snapshot_id = (select snapshot_id from generation)
      and (p_fiscal_year is null or s.fiscal_year = p_fiscal_year)
  ), mapped_categories as (
    select distinct m.category from public.budget_category_account_map m
    where m.org_id = public.auth_org_id()
  ), actuals as (
    select r.project_id,m.category,count(*) as n,
      case when count(*) filter(where r.net is null or r.net::text in ('NaN','Infinity','-Infinity')) > 0
           then null else sum(r.net) end as amount,
      sum(r.net) as source_sum
    from reading r join public.budget_category_account_map m
      on m.org_id = r.org_id and m.erp_account = r.account
    group by r.project_id,m.category
  ), attributed as materialized (
    select x.* from public.cost_attribution_org_actuals(p_fiscal_year) x
    where x.project_id in (select id from in_scope)
  ), charged as materialized (                                                       -- 0497
    select x.* from public.equipment_charge_org_actuals(p_fiscal_year) x
    where x.project_id in (select id from in_scope)
  ), reading_as_of as (
    select v.id as project_id,
      greatest((select max(r.as_of) from reading r where r.project_id = v.id),
               (select max(t.as_of) from attributed t where t.project_id = v.id),
               (select max(q.as_of) from charged q where q.project_id = v.id)) as v   -- 0497
    from visible v
  )
  select v.id,c.category,mc.category is not null,coalesce(a.n,0) + coalesce(t.n,0) + coalesce(q.n,0) > 0,   -- 0497 q
    case when mc.category is null or o.v is null then null
         when coalesce(a.n,0) + coalesce(t.n,0) + coalesce(q.n,0) = 0 then 0::numeric                     -- 0497 q
         when (a.n > 0 and a.amount is null) or (t.n > 0 and t.amount is null) then null
         else coalesce(a.amount,0) + coalesce(t.amount,0) + coalesce(q.amount,0) end,                     -- 0497 q
    o.v,
    case when coalesce(a.n,0) + coalesce(t.n,0) = 0                                  -- 0497 budget-vs-actual
         then case when q.n > 0 then q.amount end                                    -- 0497 charge-only (null when none)
         else (case when a.n > 0 and t.n > 0 then a.source_sum + t.source_sum        -- 0376 verbatim
                    when a.n > 0 then a.source_sum
                    when t.n > 0 then t.source_sum end)
              + coalesce(case when q.n > 0 then q.amount end,0) end,                 -- 0497
    case when mc.category is null or o.v is null then null
         when a.n > 0 then a.amount else 0::numeric end,
    case when mc.category is null or o.v is null then null
         when t.n > 0 then t.amount else 0::numeric end,
    case when mc.category is null or o.v is null then null
         when q.n > 0 then q.amount else 0::numeric end                              -- 0497 equipment_charge_to_date
  from visible v
  join reading_as_of o on o.project_id = v.id
  cross join unnest(enum_range(null::public.budget_category)) c(category)
  left join mapped_categories mc on mc.category = c.category
  left join actuals a on a.project_id = v.id and a.category = c.category
  left join attributed t on t.project_id = v.id and t.category = c.category
  left join charged q on q.project_id = v.id and q.category = c.category            -- 0497
$function$
;

CREATE OR REPLACE FUNCTION public._s26_old_project_finance_actuals(p_project_id uuid)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_role public.user_role := public.auth_role();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_actuals
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = public.auth_org_id()
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id))) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  -- Ledger readers keep the existing mapped snapshot and attribution calculation row for row.
  if public.org_reads_erp_ledger() then
    return query select * from public._s26_old_project_mapped_actuals(p_project_id, null);
    return;
  end if;

  -- Without an active binding the ledger basis is not selected (0307): no snapshot or attribution term is read,
  -- even when an old snapshot survives a disconnect, so a ledger-posted purchase that PMO also records as paid
  -- counts once. Actuals = PMO paid purchases (pre-tax) + the internal equipment charge, in the project currency.
  -- Procurement.budget_category is the category link. Paid spend with no category is one extra row of its own
  -- (category NULL, category amount unknown, mapped so every by-category total that would include it reads NULL
  -- rather than a partial sum); every category that was read keeps its figure.
  return query
  with target_project as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project_id and p.org_id = public.auth_org_id()
  ), paid_procurements as (
    select pay.procurement_id, max(coalesce(pay.date::timestamp at time zone 'UTC', pay.created_at)) as actuals_as_of
      from public.payments pay join target_project p on pay.org_id = p.org_id
     where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), paid_rows as (
    select pr.budget_category as category,
           case when pr.currency = p.currency then public.procurement_paid_pre_tax(pr) end as amount,
           pp.actuals_as_of
      from paid_procurements pp
      join public.procurements pr on pr.id = pp.procurement_id
      join target_project p on pr.project_id = p.id and pr.org_id = p.org_id
     where pr.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(pr.id)
    union all
    select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s
  ), category_totals as (
    select r.category,
           count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is not null
     group by r.category
  ), uncategorized as (
    select count(*)::int as purchase_count,
           case when count(*) filter (where r.amount is null) > 0 then null::numeric
                else sum(r.amount) end as amount
      from paid_rows r
     where r.category is null
  ), charges as (
    -- The hire charge is priced in the org currency; on a project in another currency it is unknown, never relabelled.
    select q.category, q.n, q.as_of,
           case when (select charge_in_project_currency from target_project) then q.amount end as amount
      from public._s26_old_equipment_charge_project_actuals(p_project_id, null) q
  ), recency as (
    select greatest((select max(r.actuals_as_of) from paid_rows r),
                    (select max(q.as_of) from charges q)) as actuals_as_of
  )
  select c.category,
         true as mapped,
         coalesce(total.purchase_count, 0) > 0 or coalesce(q.n, 0) > 0 as has_rows,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as actuals_to_date,
         recent.actuals_as_of,
         case when total.purchase_count is null then 0::numeric else total.amount end
           + case when q.n is null then 0::numeric else q.amount end as source_sum,
         case when total.purchase_count is null then 0::numeric else total.amount end as tagged_to_date,
         0::numeric as attributed_to_date,
         case when q.n is null then 0::numeric else q.amount end as equipment_charge_to_date
    from unnest(enum_range(null::public.budget_category)) c(category)
    cross join recency recent
    left join category_totals total on total.category = c.category
    left join charges q on q.category = c.category
  union all
  -- The uncategorized paid spend: what was paid is stated in source_sum; where it belongs is unknown.
  select null::public.budget_category, true, true, null::numeric, recent.actuals_as_of, u.amount,
         null::numeric, 0::numeric, 0::numeric
    from uncategorized u cross join recency recent
   where u.purchase_count > 0;
end;
$function$;

CREATE OR REPLACE FUNCTION public._s26_old_project_pmo_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, spent numeric, spent_complete boolean, committed numeric, committed_complete boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
  with g as materialized (                         -- the guards of both per-project functions, evaluated once
    select public.auth_org_id() as org_id,
           public.is_active_member() as active
     where not public.org_reads_erp_ledger()
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
  ), proj as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join g on p.org_id = g.org_id
      join public.organizations o on o.id = p.org_id
     where (p_project_ids is null or p.id = any (p_project_ids))
       and ((select public.money_read_is_internal()) or (select not public.actor_money_scoped())
            or p.id in (select public.actor_money_projects()))
  ),
  -- spent (project_pmo_spent_position): pre-tax paid purchases that carry a payment, plus the internal hire charge
  pay as (
    select pay.procurement_id,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from pr.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from public.procurements pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
      join proj on proj.id = pr.project_id and pr.org_id = proj.org_id
     where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), inv as (
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from pr.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from public.procurements pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
      join proj on proj.id = pr.project_id and pr.org_id = proj.org_id
     where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  ), paid_pre_tax as (                             -- procurement_paid_pre_tax(pr), one row per purchase
    select pr.id, pr.project_id, pr.currency,
           case when pa.bad > 0 then null::numeric
                when pa.amount = 0 then 0::numeric
                when iv.bad > 0 then null::numeric
                when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)
                else pa.amount end as paid
      from public.procurements pr join pay pa on pa.procurement_id = pr.id
      left join inv iv on iv.procurement_id = pr.id
     where pr.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(pr.id)
    union all select s.record_id,proj.id,s.currency,s.amount from proj cross join lateral public.stock_issue_cost_lines(proj.id) s
  ), paid_by_project as (
    select proj.id as project_id,
           bool_or(case when pp.currency = proj.currency then pp.paid end is null) as any_null,
           coalesce(sum(case when pp.currency = proj.currency then pp.paid end), 0) as total
      from proj join paid_pre_tax pp on pp.project_id = proj.id
     group by proj.id
  ), charge_by_project as (
    select c.project_id, bool_or(c.amount is null) as any_null, sum(c.amount) as total
      from public.equipment_charge_org_actuals(null) c
     where c.project_id in (select id from proj)
     group by c.project_id
  ), spent as (
    select proj.id as project_id,
           case when coalesce(pb.any_null, false)
                  or (cb.project_id is not null and (not proj.charge_in_project_currency or cb.any_null)) then null::numeric
                else coalesce(pb.total, 0) + coalesce(cb.total, 0) end as amount
      from proj
      left join paid_by_project pb on pb.project_id = proj.id
      left join charge_by_project cb on cb.project_id = proj.id
  ),
  -- committed (project_pmo_commitment_position over project_committed_spend, PMO basis): the open commitment of the
  -- committed-status purchases, in the project currency
  cprocs as (
    select pr.id, pr.project_id, pr.org_id, pr.currency, pr.status, pr.origin, pr.total_value
      from public.procurements pr join proj on proj.id = pr.project_id and pr.org_id = proj.org_id
     where pr.status::text = any (public.committed_procurement_statuses())
  ), cpaid as (
    select pay.procurement_id,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from p.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from cprocs p join public.payments pay on pay.procurement_id = p.id and pay.org_id = p.org_id
     where p.origin is distinct from 'erp_link'
       and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), cinv as (
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from p.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from cprocs p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p.org_id
     where p.origin is distinct from 'erp_link'
       and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  ), committed as (
    select proj.id as project_id,
           coalesce(sum(case
                 when p.currency is distinct from proj.currency then null
                 when p.status::text in ('Cancelled','Rejected') then 0::numeric
                 when p.origin = 'erp_link' then coalesce(p.total_value, 0)::numeric
                 else (select case when x.paid is null then coalesce(p.total_value, 0)::numeric
                                   else greatest(0::numeric, coalesce(p.total_value, 0) - x.paid) end
                         from (select case when pa.bad > 0 then null::numeric
                                           when coalesce(pa.amount, 0) = 0 then 0::numeric
                                           when iv.bad > 0 then null::numeric
                                           when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)
                                           else pa.amount end as paid) x)
               end), 0) as amount,
           coalesce(bool_and(coalesce(p.currency = proj.currency, false) and p.total_value is not null
                             and p.total_value::text not in ('NaN','Infinity','-Infinity')) filter (where p.id is not null), true) as complete
      from proj
      left join cprocs p on p.project_id = proj.id
      left join cpaid pa on pa.procurement_id = p.id
      left join cinv iv on iv.procurement_id = p.id
     group by proj.id
  )
  select proj.id,
         case when g.active then s.amount end,
         case when g.active then s.amount is not null end,
         c.amount,
         c.complete
    from proj cross join g
    join spent s on s.project_id = proj.id
    join committed c on c.project_id = proj.id
$function$
;

CREATE OR REPLACE FUNCTION public._s26_old_get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path = public, pg_temp
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = public.auth_org_id()) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = public.auth_org_id() and si.project_id = p_project_id
      and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1) <> 2 and si.erp_cancelled_at is null
      and si.paired_erp_invoice_id is null   -- 0498 (#1602, PD-ECA-11): count the ERP copy once
  ), invoice_gross as (
    select i.*, case
      when i.amount is null or i.amount::text in ('NaN','Infinity','-Infinity') then null
      when i.tax_treatment = 'inclusive' then i.amount
      when i.tax_treatment = 'exclusive' and i.tax_amount is not null
        and i.tax_amount::text not in ('NaN','Infinity','-Infinity') then i.amount + i.tax_amount
      else null end as gross
    from invoice_rows i
  ), inv as (
    select currency,count(*)::int as invoice_count,
      count(*) filter(where gross is null)::int as missing_gross,
      count(*) filter(where amount is null or amount::text in ('NaN','Infinity','-Infinity'))::int as missing_amount,
      count(*) filter(where erp_outstanding_amount is null or erp_outstanding_amount::text in ('NaN','Infinity','-Infinity'))::int as missing_outstanding,
      sum(amount) as invoiced,sum(erp_outstanding_amount) as outstanding,
      sum(gross-erp_outstanding_amount) as settled,
      case when count(distinct tax_treatment) = 1 then min(tax_treatment) else 'mixed' end as tax_basis
    from invoice_gross group by currency
  ), work as (
    select w.currency,
      count(*) filter(where w.net is null or w.net::text in ('NaN','Infinity','-Infinity')
                     or w.recovery is null or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work,
      sum(w.net+w.recovery) as revenue
    from public.sales_invoice_work_billed w join invoice_rows i on i.id = w.id and i.org_id = w.org_id
    where not w.is_down_payment group by w.currency
  ), chosen_budget as (
    select v.* from public.budget_versions v
    where v.org_id = public.auth_org_id() and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), gl as (
    select * from public._s26_old_project_finance_actuals(p_project_id)
  ), contract_rows as (
    select i.id, i.si_number, i.pmo_number, i.invoice_date,
           case when i.currency <> p.currency or p.tax_treatment not in ('inclusive','exclusive')
                     or i.tax_treatment not in ('inclusive','exclusive') or i.amount is null or i.tax_amount is null
                     or i.amount::text in ('NaN','Infinity','-Infinity') or i.tax_amount::text in ('NaN','Infinity','-Infinity')
                then null
                when i.tax_treatment = p.tax_treatment then i.amount
                when p.tax_treatment = 'inclusive' then i.amount+i.tax_amount
                else i.amount-i.tax_amount end as amount
    from invoice_rows i cross join public.projects p
    -- #1471 FR-006: only Contract billing draws down the contract. `inv`, `work`, settlement, outstanding, cash and
    -- margin inputs keep reading invoice_rows (both kinds), which is what makes FR-007 hold by construction.
    where p.id = p_project_id and i.billing_kind = 'contract'
  ), contract_sum as (
    select case when count(*) filter(where amount is null) > 0 then null
                else coalesce(sum(amount),0) end as amount from contract_rows
  ), target_invoices as (
    select si.*
      from public.sales_invoices si
     where si.org_id = public.auth_org_id() and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = public.auth_org_id() and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = public.auth_org_id() and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = public.auth_org_id()
  ), receipt_allocations as (
    select r.id as receipt_id, r.org_id as receipt_org_id, r.sales_invoice_id as receipt_invoice_id,
           r.currency as receipt_currency, a.ordinality::int as allocation_ordinal,
           ap.invoice_id_text, ap.invoice_number_text, ap.currency_text, ap.allocation_amount,
           coalesce(ap.shape_valid, false) as shape_valid,
           by_id.id as resolved_invoice_id, by_id.project_id as resolved_invoice_project_id,
           by_id.currency as resolved_invoice_currency, by_id.pmo_native as resolved_invoice_native,
           by_id.status as resolved_invoice_status, by_id.erp_docstatus as resolved_invoice_docstatus,
           by_id.erp_cancelled_at as resolved_invoice_cancelled_at,
           by_number.id as number_invoice_id, by_number.project_id as number_invoice_project_id,
           coalesce(by_id.id, by_number.id) as source_invoice_id,
           (by_id.id is not null and by_number.id is not null and by_id.id is distinct from by_number.id) as identity_conflict,
           (by_id.id is not null and
             case when r.pmo_native then
               by_id.pmo_native and by_id.status in ('Unpaid','Paid') and by_id.erp_docstatus is null
                 and by_id.erp_cancelled_at is null and by_id.project_id = p_project_id
             else
               not by_id.pmo_native and by_id.status in ('Submitted','Unpaid','Paid') and by_id.erp_docstatus = 1
                 and by_id.erp_cancelled_at is null
             end) as invoice_lifecycle_valid,
           (ap.currency_text is not null and ap.currency_text ~ '^[A-Z]{3}$'
             and ap.currency_text = r.currency and ap.currency_text = by_id.currency) as currency_valid
      from receipt_scope r
      left join lateral jsonb_array_elements(
        case when not r.pmo_native and jsonb_typeof(r.allocation_details) = 'array'
             then r.allocation_details else '[]'::jsonb end
      ) with ordinality as a(value, ordinality) on true
      cross join lateral (
        select a.value->>'invoice_id' as invoice_id_text,
               a.value->>'invoice_number' as invoice_number_text,
               a.value->>'currency' as currency_text,
               case when length(a.value->>'amount') <= 15
                          and a.value->>'amount' ~ '^[0-9]+[.][0-9]{2}$'
                    then (a.value->>'amount')::numeric end as allocation_amount,
               (jsonb_typeof(a.value) = 'object'
                 and a.value ? 'invoice_id' and jsonb_typeof(a.value->'invoice_id') in ('string','null')
                 and a.value ? 'invoice_number' and jsonb_typeof(a.value->'invoice_number') in ('string','null')
                 and a.value ? 'amount' and jsonb_typeof(a.value->'amount') in ('string','null')
                 and a.value ? 'currency' and jsonb_typeof(a.value->'currency') in ('string','null')) as shape_valid
      ) ap
      left join public.sales_invoices by_id
        on by_id.org_id = r.org_id
       and by_id.id = case when ap.invoice_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then ap.invoice_id_text::uuid end
      left join public.external_refs er
        on er.org_id = r.org_id and er.domain = 'revenue' and er.external_record_id = ap.invoice_number_text
      left join public.sales_invoices by_number
        on by_number.org_id = r.org_id and by_number.id::text = er.pmo_record_id
  ), receipt_allocation_totals as (
    select ra.receipt_id,
           count(ra.allocation_ordinal)::int as allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not ra.shape_valid or ra.allocation_amount is null))::int as invalid_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (ra.resolved_invoice_id is null
               or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id)))::int as unresolved_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not coalesce(ra.currency_valid, false)))::int as currency_mismatch_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
             and not coalesce(ra.invoice_lifecycle_valid, false))::int as invalid_invoice_lifecycle_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id = p_project_id)::int as target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id is distinct from p_project_id)::int as non_target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.identity_conflict)::int as identity_conflict_count,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null), 0::numeric) as allocated_total,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null and ra.resolved_invoice_project_id = p_project_id), 0::numeric) as target_allocated_total,
           coalesce(bool_or(ra.source_invoice_id = ra.receipt_invoice_id) filter (where ra.allocation_ordinal is not null), false) as fk_allocation_matches
      from receipt_allocations ra
     group by ra.receipt_id
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (ni.pmo_native and ni.status in ('Unpaid','Paid') and ni.erp_docstatus is null
                                       and ni.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from ni.currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
      join receipt_scope r on r.id = a.incoming_payment_id
     where a.org_id = public.auth_org_id() and a.reversed_at is null
     group by a.incoming_payment_id
  ), receipt_facts as (
    select r.*,
           coalesce(at.allocation_count, 0) as allocation_count,
           coalesce(at.invalid_allocation_count, 0) as invalid_allocation_count,
           coalesce(at.unresolved_allocation_count, 0) as unresolved_allocation_count,
           coalesce(at.currency_mismatch_count, 0) as currency_mismatch_count,
           coalesce(at.invalid_invoice_lifecycle_count, 0) as invalid_invoice_lifecycle_count,
           coalesce(at.target_allocation_count, 0) as target_allocation_count,
           coalesce(at.non_target_allocation_count, 0) as non_target_allocation_count,
           coalesce(at.identity_conflict_count, 0) as identity_conflict_count,
           coalesce(at.allocated_total, 0::numeric) as allocated_total,
           coalesce(at.target_allocated_total, 0::numeric) as target_allocated_total,
           coalesce(at.fk_allocation_matches, false) as fk_allocation_matches,
           coalesce(na.native_cash, 0::numeric) as native_cash,
           coalesce(na.native_lifecycle_bad, 0) as native_lifecycle_bad,
           coalesce(na.native_currency_bad, 0) as native_currency_bad,
           coalesce((r.cancelled_at is not null or
             (not r.pmo_native and (r.erp_cancelled_at is not null or r.erp_docstatus = 2
               or r.erp_docstatus = 0 or (r.status = 'Scheduled' and r.erp_docstatus is null)))), false) as is_excluded,
           (r.pmo_native and r.status = 'Paid' and r.erp_docstatus is null and r.erp_cancelled_at is null)
             or (not r.pmo_native and r.status = 'Paid' and r.erp_docstatus = 1
               and r.erp_cancelled_at is null and r.cancelled_at is null) as posting_confirmed,
           (r.amount is not null and r.amount::text ~ '^[0-9]+[.][0-9]{2}$' and r.amount < 1000000000000
             and r.received_amount is not null and r.received_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.received_amount < 1000000000000
             and r.withheld_amount is not null and r.withheld_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.withheld_amount < 1000000000000) as header_money_valid,
           (r.currency is not null and r.currency ~ '^[A-Z]{3}$') as receipt_currency_valid
      from receipt_scope r
      left join receipt_allocation_totals at on at.receipt_id = r.id
      left join native_alloc na on na.receipt_id = r.id
  ), receipt_reason_rows as (
    select rf.id as receipt_id, 'posting-unconfirmed'::text as reason
      from receipt_facts rf where not rf.is_excluded and not coalesce(rf.posting_confirmed, false)
    union all
    select rf.id, 'allocation-unreported'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.allocation_details is null
    union all
    select ra.receipt_id, 'allocation-invalid'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (not ra.shape_valid or ra.allocation_amount is null)
    union all
    select ra.receipt_id, 'allocation-unresolved'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (ra.resolved_invoice_id is null
         or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id))
    union all
    select ra.receipt_id, 'currency-mismatch'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and not coalesce(ra.currency_valid, false)
    union all
    select ra.receipt_id, 'source-inconsistent'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.identity_conflict
    union all
    select ra.receipt_id, 'invoice-lifecycle'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
       and not coalesce(ra.invoice_lifecycle_valid, false)
    union all
    select rf.id, 'invoice-lifecycle'
      from receipt_facts rf where not rf.is_excluded and rf.pmo_native and rf.native_lifecycle_bad > 0
    union all
    select rf.id, 'currency-mismatch'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.receipt_currency_valid, false)
         or (rf.pmo_native and rf.native_currency_bad > 0))
    union all
    select rf.id, 'source-inconsistent'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.header_money_valid, false)
         or rf.amount is distinct from (rf.received_amount + rf.withheld_amount)
         or (not rf.pmo_native and rf.allocation_count > 0 and rf.sales_invoice_id is not null
             and not rf.fk_allocation_matches)
         or (not rf.pmo_native and rf.allocated_total > rf.amount)
         or (not rf.pmo_native and rf.withheld_amount = 0 and rf.allocated_total > rf.received_amount)
         or (not rf.pmo_native and rf.withheld_amount > 0 and rf.allocation_count > 0
             and rf.allocated_total <> rf.amount))
    union all
    select rf.id, 'ambiguous-withholding'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.withheld_amount > 0
       and (rf.allocation_count = 0 or rf.target_allocation_count <> rf.allocation_count
         or rf.allocated_total <> rf.amount or rf.invalid_allocation_count > 0
         or rf.unresolved_allocation_count > 0 or rf.currency_mismatch_count > 0
         or rf.invalid_invoice_lifecycle_count > 0)
  ), receipt_classified as (
    select rf.*,
           coalesce((select array_agg(distinct rr.reason order by rr.reason)
                       from receipt_reason_rows rr where rr.receipt_id = rf.id), array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
     where not rf.is_excluded
  ), receipt_cash_buckets as (
    select rc.currency, sum(rc.cash_amount)::text as amount
      from receipt_classified rc
     where cardinality(rc.reasons) = 0
     group by rc.currency
  ), receipt_bucket_json as (
    select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.amount) order by b.currency), '[]'::jsonb) as buckets
      from receipt_cash_buckets b
  ), receipt_cash_payload as (
    select case when count(*) filter (where cardinality(rc.reasons) > 0) > 0 then
      jsonb_build_object('state','incomplete','buckets','[]'::jsonb,'receipt_count',count(*)::int,
        'reasons',coalesce((select jsonb_agg(reason order by reason) from
          (select distinct reason from receipt_reason_rows) distinct_reasons),'[]'::jsonb))
      else jsonb_build_object('state','known','buckets',(select buckets from receipt_bucket_json),'receipt_count',count(*)::int)
      end as payload
      from receipt_classified rc
  )
  select jsonb_build_object(
    'project_id',p.id,
    'contract_invoiced',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                           then null else cs.amount::text end,
    'remaining_to_invoice',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                    or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                               then null else (p.contract_value-cs.amount)::text end,
    -- #1471 FR-009: present only when comparable Contract billing exceeds a known contract value. Built from the same
    -- contract_rows as contract_invoiced, so the list reconciles to contract_billing by construction.
    'contract_excess',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                              or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                              or cs.amount is null or cs.amount <= p.contract_value then null
                      else jsonb_build_object(
                        'amount',(cs.amount-p.contract_value)::text,
                        'contract_billing',cs.amount::text,
                        'contributors',coalesce((select jsonb_agg(jsonb_build_object(
                            'invoice_id',r.id,'invoice_number',coalesce(r.si_number,r.pmo_number),
                            'invoice_date',r.invoice_date,'contribution',r.amount::text)
                          order by r.invoice_date desc nulls last,r.id) from contract_rows r where r.amount <> 0),'[]'::jsonb)) end,
    'cash_received',(select payload from receipt_cash_payload),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'currency',i.currency,'invoice_count',i.invoice_count,'missing_amount',i.missing_amount,
      'missing_outstanding',i.missing_outstanding,'tax_basis',i.tax_basis,
      'invoiced',case when i.missing_amount = 0 then i.invoiced::text end,
      'outstanding',case when i.missing_outstanding = 0 then i.outstanding::text end,
      'settled',case when i.missing_gross = 0 and i.missing_outstanding = 0 then i.settled::text end,
      'work_revenue',case when coalesce(w.missing_work,0) = 0 then coalesce(w.revenue,0)::text end,
      'missing_work',coalesce(w.missing_work,0)
    ) order by i.currency) from inv i left join work w on w.currency = i.currency),'[]'::jsonb),
    'budget',(select jsonb_build_object('id',b.id,'name',b.name,'version',b.version,'status',b.status,
                                      'currency',b.currency,'amount',bs.amount::text)
              from chosen_budget b cross join budget_sum bs),
    'actuals',jsonb_build_object(
      'currency',case when public.org_reads_erp_ledger() then coalesce((select m.attrs->>'currency' from public.external_master_records m where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$' order by m.active desc, m.external_id limit 1), o.default_currency) else p.currency end,'as_of',(select max(actuals_as_of) from gl),
      'excludes_restricted_rows',not coalesce(public.holds_spend_approval_authority(v_role),false),
      'total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and actuals_to_date is null) > 0 then null
                          else sum(actuals_to_date) filter(where mapped) end::text from gl),
      -- 0376 (#1271): the split of `total` into ERP-project-tagged and rule-attributed cost.
      'tagged_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and tagged_to_date is null) > 0 then null
                          else sum(tagged_to_date) filter(where mapped) end::text from gl),
      'attributed_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and attributed_to_date is null) > 0 then null
                          else sum(attributed_to_date) filter(where mapped) end::text from gl),
      -- 0497 (#1519, FR-EQU-051): the hire-rate internal charge, inside `total`, stated on its own.
      'equipment_charge_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and equipment_charge_to_date is null) > 0 then null
                          else sum(equipment_charge_to_date) filter(where mapped) end::text from gl),
      'categories',(select jsonb_agg(jsonb_build_object('category',category,'mapped',mapped,
                                                       'amount',actuals_to_date::text,
                                                       'tagged_amount',tagged_to_date::text,
                                                       'attributed_amount',attributed_to_date::text,
                                                       'equipment_charge_amount',equipment_charge_to_date::text) order by category) from gl where category is not null)  -- 0497
    ) || coalesce((select jsonb_build_object('uncategorized', jsonb_build_object('amount', source_sum::text)) from gl where category is null), '{}'::jsonb)
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;

create or replace function public._s26_old_project_budget_positions(p_project_ids uuid[] default null)
returns table(
  project_id uuid,
  ledger_basis text,
  currency text,
  budget_currency text,
  active_budget_amount text,
  spent text,
  open_commitment text,
  consumption text,
  complete boolean,
  used_ratio text,
  used_percent text,
  consumption_variance text,
  risk_eligible boolean,
  at_risk boolean
)
language sql stable security invoker set search_path = public, pg_catalog as $$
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
      from public._s26_old_project_pmo_positions(
        (select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)
      ) pp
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
      cross join lateral public._s26_old_project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join projects p
      cross join lateral public._s26_old_project_mapped_actuals(p.id, null) a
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
      cross join lateral public._s26_old_equipment_charge_project_actuals(p.id, null) c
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
  ), source_positions as (
    select p.id as project_id,
           case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           ab.budget_currency,
           ab.active_budget_amount,
           case when p.uses_erp then ea.actual else pp.spent end as spent,
           case when p.uses_erp then null::numeric
                when pp.committed_complete then pp.committed
                else null::numeric end as open_commitment,
           case when p.uses_erp then ea.actual
                when pp.spent_complete and pp.spent is not null
                     and pp.committed_complete and pp.committed is not null
                  then pp.spent + pp.committed
                else null::numeric end as consumption,
           p.status,
           p.archived_at,
           p.project_currency,
           (p.currency is not null and p.currency = p.project_currency
             and ab.budget_currency is not null and ab.budget_currency = p.project_currency) as currencies_match
      from projects p
      left join active_budgets ab on ab.project_id = p.id
      left join pmo_positions pp on pp.project_id = p.id and not p.uses_erp
      left join erp_actuals ea on ea.project_id = p.id and p.uses_erp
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
$$;

-- Every catalogue job role, every access level without a job role, inactive and foreign callers.
create temp table s26_callers as
select md5('s26-job-'||key)::uuid id, key label, base_level role, key built_in_role, 'active'::text status,
       '28940000-0000-0000-0000-000000000001'::uuid org_id from built_in_roles
union all
select md5('s26-level-'||r::text)::uuid, r::text,r,null,'active','28940000-0000-0000-0000-000000000001'::uuid
from unnest(enum_range(null::user_role)) r
union all select md5('s26-inactive')::uuid,'inactive','Finance',null,'disabled','28940000-0000-0000-0000-000000000001'::uuid
union all select md5('s26-foreign')::uuid,'foreign','Admin',null,'active','28940000-0000-0000-0000-000000000002'::uuid;
-- Cover each base level, job-role scope, hidden-price requester, light refusal, inactive and foreign caller across
-- all four settings. Every remaining catalogue caller still runs every wrapper/project/year at the baseline setting.
create temp table s26_matrix_representatives as
select id, label from s26_callers where label = any(array[
  'Admin','Finance','Executive','Project Manager','Engineer','administrator','finance_officer',
  'project_manager','deputy_project_manager','quantity_surveyor','field_user','inactive','foreign'
]);
insert into organizations(id,name,default_currency,built_in_roles_enabled) values
('28940000-0000-0000-0000-000000000001','S26 parity','IDR',true),
('28940000-0000-0000-0000-000000000002','S26 foreign','USD',true);
insert into auth.users(id,email) select id,'s26-'||id||'@example.test' from s26_callers;
insert into profiles(id,org_id,full_name,email,role,built_in_role,status)
select id,org_id,'Synthetic caller','s26-'||id||'@example.test',role,built_in_role,status::profile_status from s26_callers;
set local session_replication_role=replica;
insert into projects(id,org_id,name,pmo_project_number,currency,status,project_manager_id,deputy_manager_id,contract_value,tax_treatment,tax_amount)
select md5('s26-project-'||n)::uuid,'28940000-0000-0000-0000-000000000001','S26 project '||n,'S26-'||n,
case when n=2 then 'USD' else 'IDR' end,'Ongoing Project',
case when n=1 then md5('s26-job-project_manager')::uuid end,
case when n=1 then md5('s26-job-deputy_project_manager')::uuid end,100000,'exclusive',0
from generate_series(1,12) n;
insert into budget_versions(id,org_id,project_id,version,name,status,currency)
select md5('s26-budget-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||n)::uuid,1,'S26','Active',case when n=2 then 'USD' else 'IDR' end from generate_series(1,12)n;
insert into budget_line_items(org_id,budget_version_id,category,budgeted_amount)
select '28940000-0000-0000-0000-000000000001',md5('s26-budget-'||n)::uuid,'Labor',12345.67 from generate_series(1,12)n;
insert into procurements(id,org_id,project_id,title,status,total_value,currency,budget_category)
select md5('s26-purchase-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||(1+n%12))::uuid,
'S26 purchase '||n,'Paid',100.01,case when n%7=0 then 'USD' else 'IDR' end,'Labor' from generate_series(1,120)n;
insert into payments(org_id,procurement_id,amount,currency,status)
select '28940000-0000-0000-0000-000000000001',md5('s26-purchase-'||n)::uuid,75.01,case when n%7=0 then 'USD' else 'IDR' end,'Paid' from generate_series(1,120)n;
insert into sales_invoices(id,org_id,project_id,si_number,invoice_date,amount,tax_treatment,tax_amount,currency,status,erp_docstatus,erp_outstanding_amount,erp_cancelled_at)
select md5('s26-invoice-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||(1+n%2))::uuid,
'S26-'||n,'2026-11-01',case when n=9 then null else 100.01 end,
case when n%2=0 then 'inclusive' else 'exclusive' end,10.01,
case when n%3=0 then 'USD' else 'IDR' end,'Submitted',case when n=5 then 2 else 1 end,
case when n=10 then null else 50 end,case when n=6 then now() end from generate_series(1,10)n;
update sales_invoices set paired_erp_invoice_id=md5('s26-invoice-1')::uuid,paired_filled='{}'::jsonb,paired_at=now(),paired_by=md5('s26-job-administrator')::uuid
where id=md5('s26-invoice-7')::uuid;
-- One imported receipt allocates across invoices on two projects; direct, on-account and cancelled receipts coexist.
insert into incoming_payments(id,org_id,sales_invoice_id,ip_number,amount,currency,status,erp_docstatus,allocation_details)
values(md5('s26-receipt-cross')::uuid,'28940000-0000-0000-0000-000000000001',null,'S26-CROSS',100.02,'IDR','Paid',1,
jsonb_build_array(jsonb_build_object('invoice_id',md5('s26-invoice-1')::uuid,'invoice_number',null,'amount','50.01','currency','IDR'),jsonb_build_object('invoice_id',md5('s26-invoice-2')::uuid,'invoice_number',null,'amount','50.01','currency','IDR'))),
(md5('s26-receipt-direct')::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-invoice-1')::uuid,'S26-DIRECT',30,'IDR','Paid',1,null),
(md5('s26-receipt-account')::uuid,'28940000-0000-0000-0000-000000000001',null,'S26-ACCOUNT',99,'USD','Paid',1,null),
(md5('s26-receipt-cancelled')::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-invoice-2')::uuid,'S26-CANCEL',999,'IDR','Paid',2,null);
insert into companies(id,org_id,name,type) values
(md5('s26-customer')::uuid,'28940000-0000-0000-0000-000000000001','S26 customer','Client');
insert into sales_invoices(id,org_id,project_id,customer_id,invoice_date,amount,tax_treatment,tax_amount,currency,status,pmo_native,native_lines,erp_outstanding_amount)
select md5('s26-native-invoice-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||n)::uuid,
md5('s26-customer')::uuid,'2026-11-02',100,'inclusive',0,'IDR','Unpaid',true,'[]'::jsonb,50 from generate_series(1,2)n;
insert into incoming_payments(id,org_id,customer_id,amount,received_amount,withheld_amount,currency,status,pmo_native)
values(md5('s26-native-receipt')::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-customer')::uuid,100,100,0,'IDR','Paid',true);
insert into incoming_payment_allocations(org_id,incoming_payment_id,sales_invoice_id,amount,cash_amount,withheld_amount,currency,request_id)
select '28940000-0000-0000-0000-000000000001',md5('s26-native-receipt')::uuid,md5('s26-native-invoice-'||n)::uuid,50,50,0,'IDR',md5('s26-apply')::uuid from generate_series(1,2)n;

-- Imported receipts exercise the JSON identity joins as well as native allocations.
insert into sales_invoices(id,org_id,project_id,si_number,invoice_date,amount,tax_treatment,tax_amount,currency,status,erp_docstatus,erp_outstanding_amount)
select md5('s26-import-invoice-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||(1+n%12))::uuid,
'S26-IMPORT-'||n,'2026-11-02',100,'inclusive',0,'IDR','Submitted',1,50 from generate_series(1,:s26_invoices)n;
insert into incoming_payments(id,org_id,ip_number,amount,received_amount,withheld_amount,currency,status,erp_docstatus,allocation_details)
select md5('s26-import-receipt-'||n)::uuid,'28940000-0000-0000-0000-000000000001','S26-IP-'||n,100,100,0,'IDR','Paid',1,
jsonb_build_array(jsonb_build_object('invoice_id',md5('s26-import-invoice-'||(2*n-1))::uuid,'invoice_number',null,'amount','50.00','currency','IDR'),
jsonb_build_object('invoice_id',md5('s26-import-invoice-'||(2*n))::uuid,'invoice_number',null,'amount','50.00','currency','IDR')) from generate_series(1,:s26_receipts)n;
-- Production-shaped money volume in addition to the edge-case rows above.
insert into sales_invoices(id,org_id,project_id,customer_id,invoice_date,amount,tax_treatment,tax_amount,currency,status,pmo_native,native_lines,erp_outstanding_amount)
select md5('s26-heavy-invoice-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-project-'||(1+n%12))::uuid,
md5('s26-customer')::uuid,'2026-11-02',100,'inclusive',0,'IDR','Unpaid',true,'[]'::jsonb,50 from generate_series(1,:s26_invoices)n;
insert into incoming_payments(id,org_id,customer_id,amount,received_amount,withheld_amount,currency,status,pmo_native)
select md5('s26-heavy-receipt-'||n)::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-customer')::uuid,100,100,0,'IDR','Paid',true from generate_series(1,:s26_receipts)n;
insert into incoming_payment_allocations(org_id,incoming_payment_id,sales_invoice_id,amount,cash_amount,withheld_amount,currency,request_id)
select '28940000-0000-0000-0000-000000000001',md5('s26-heavy-receipt-'||((n+1)/2))::uuid,md5('s26-heavy-invoice-'||n)::uuid,50,50,0,'IDR',md5('s26-heavy-apply-'||((n+1)/2))::uuid from generate_series(1,:s26_invoices)n;
insert into projects(id,org_id,name,pmo_project_number,currency,status)
select md5('s26-project-'||n)::uuid,'28940000-0000-0000-0000-000000000001','S26 background '||n,'S26-'||n,'IDR','Ongoing Project' from generate_series(13,:s26_projects)n;
insert into budget_category_account_map(org_id,category,erp_account,is_push_target)
select '28940000-0000-0000-0000-000000000001',c,'S26-'||c,true from unnest(enum_range(null::budget_category))c;
insert into erp_actuals_snapshot(org_id,project_id,account,fiscal_year,net,as_of,snapshot_id,created_at)
select '28940000-0000-0000-0000-000000000001',md5('s26-project-'||n)::uuid,'S26-'||c,'2026',
case when n=2 and c='Labor' then null else (n*100.01)::numeric end,'2026-11-30',md5('s26-generation')::uuid,'2026-11-30'
from generate_series(1,12)n cross join unnest(enum_range(null::budget_category))c;

-- L1: configuration that makes the two scoped wrappers return rows (rules, hire settings and usage, ERP lines).
-- Rule: S26-Labor lines split 60/40 across projects 1 (in scope of the manager) and 3 (out of scope); a hire charge on the same two.
-- Fiscal years 2025 and 2026 differ so a non-null p_fiscal_year filters; org 2 carries its own rule and hire charge on a foreign project.
insert into projects(id,org_id,name,pmo_project_number,currency,status)
values(md5('s26-foreign-project')::uuid,'28940000-0000-0000-0000-000000000002','S26 foreign project','S26-F','USD','Ongoing Project');
insert into erp_account_mirror(org_id,company,erp_name,account_name,root_type,report_type,parent_account,is_group,account_currency,lft,rgt,refresh_id)
select o,'S26','S26-Labor','S26-Labor','Expense','Profit and Loss',null,false,'IDR',1,2,md5('s26-mirror-refresh')::uuid
from (values('28940000-0000-0000-0000-000000000001'::uuid),('28940000-0000-0000-0000-000000000002'::uuid))v(o);
insert into budget_category_account_map(org_id,category,erp_account,is_push_target) values('28940000-0000-0000-0000-000000000002','Labor','S26-Labor',true);
insert into erp_gl_entry_mirror(id,org_id,erp_name,company,account,cost_center,fiscal_year,project,party_type,party,posting_date,debit,credit,is_cancelled,erp_modified) values
(md5('s26-gl-2026')::uuid,'28940000-0000-0000-0000-000000000001','S26-GL-1','S26','S26-Labor','Main - S26','2026',null,null,null,'2026-09-30',1000,0,false,'1'),
(md5('s26-gl-2025')::uuid,'28940000-0000-0000-0000-000000000001','S26-GL-2','S26','S26-Labor','Main - S26','2025',null,null,null,'2025-12-31',400,0,false,'1'),
(md5('s26-gl-foreign')::uuid,'28940000-0000-0000-0000-000000000002','S26-GL-3','S26','S26-Labor','Main - S26','2026',null,null,null,'2026-09-30',700,0,false,'1');
insert into cost_attribution_rules(id,org_id,rule_key,version,name,match_account,effective_from,specificity) values
(md5('s26-rule')::uuid,'28940000-0000-0000-0000-000000000001',md5('s26-rule-key')::uuid,1,'S26 labor','S26-Labor','2025-01-01',2),
(md5('s26-rule-foreign')::uuid,'28940000-0000-0000-0000-000000000002',md5('s26-rule-foreign-key')::uuid,1,'S26 foreign labor','S26-Labor','2025-01-01',2);
insert into cost_attribution_rule_targets(rule_id,org_id,position,project_id,percent) values
(md5('s26-rule')::uuid,'28940000-0000-0000-0000-000000000001',0,md5('s26-project-1')::uuid,60),
(md5('s26-rule')::uuid,'28940000-0000-0000-0000-000000000001',1,md5('s26-project-3')::uuid,40),
(md5('s26-rule-foreign')::uuid,'28940000-0000-0000-0000-000000000002',0,md5('s26-foreign-project')::uuid,100);
insert into equipment_assets(id,org_id,code,name,default_unit) values
(md5('s26-asset')::uuid,'28940000-0000-0000-0000-000000000001','S26-GEN','S26 generator','hours'),
(md5('s26-asset-foreign')::uuid,'28940000-0000-0000-0000-000000000002','S26-GEN-F','S26 foreign generator','hours');
insert into equipment_costing_settings(org_id,asset_id,setting_key,version,basis,work_rate,rate_unit,charge_category,effective_from) values
('28940000-0000-0000-0000-000000000001',md5('s26-asset')::uuid,md5('s26-setting-key')::uuid,1,'hire_rate',50,'hours','Equipment','2025-01-01'),
('28940000-0000-0000-0000-000000000002',md5('s26-asset-foreign')::uuid,md5('s26-setting-foreign-key')::uuid,1,'hire_rate',60,'hours','Equipment','2025-01-01');
insert into equipment_usage_entries(org_id,asset_id,project_id,work_date,quantity,unit,kind,status,author_id,approver_id,approved_at)
select o,a,p,d,q,'hours','work','Approved',md5('s26-job-administrator')::uuid,md5('s26-job-finance_officer')::uuid,now()
from (values('28940000-0000-0000-0000-000000000001'::uuid,md5('s26-asset')::uuid,md5('s26-project-1')::uuid,'2026-09-11'::date,4),
 ('28940000-0000-0000-0000-000000000001'::uuid,md5('s26-asset')::uuid,md5('s26-project-1')::uuid,'2025-12-01'::date,2),
 ('28940000-0000-0000-0000-000000000001'::uuid,md5('s26-asset')::uuid,md5('s26-project-3')::uuid,'2026-09-12'::date,3),
 ('28940000-0000-0000-0000-000000000002'::uuid,md5('s26-asset-foreign')::uuid,md5('s26-foreign-project')::uuid,'2026-09-11'::date,5))v(o,a,p,d,q);

set local session_replication_role=origin;
-- Fresh statistics for the fixture (#3254). Without them the planner keeps whatever the shared database last recorded, often
-- 0 rows after an earlier file rolled back, and the finance reads become several times slower.
analyze public.organizations, public.profiles, public.projects, public.budget_versions, public.budget_line_items,
  public.budget_category_account_map, public.procurements, public.payments, public.sales_invoices, public.incoming_payments,
  public.incoming_payment_allocations, public.erp_actuals_snapshot, public.erp_account_mirror, public.erp_gl_entry_mirror,
  public.cost_attribution_rules, public.cost_attribution_rule_targets, public.equipment_assets,
  public.equipment_costing_settings, public.equipment_usage_entries;

-- Invoker throughout: the collector must not turn the client into a definer caller.
create function pg_temp.s26_capture(q text) returns jsonb language plpgsql as $$
declare result jsonb; msg text; detail text; hint text;
begin
execute 'select coalesce(jsonb_agg(to_jsonb(r)),''[]''::jsonb) from ('||q||') r' into result;
return jsonb_build_object('rows',result);
exception when others then
get stacked diagnostics msg=message_text,detail=pg_exception_detail,hint=pg_exception_hint;
return jsonb_build_object('state',sqlstate,'message',msg,'detail',detail,'hint',hint);
end $$;
grant select on s26_callers, s26_matrix_representatives to authenticated;
create temp table s26_results(label text,old_result jsonb,new_result jsonb);
grant all on s26_results to authenticated;

-- auth_org_id() runs hundreds of thousands of times below. On a profiles table this small the planner prefers a full scan,
-- which costs about 46 us a call here against 8 us for the index. This changes plans only, never a result.
set local enable_seqscan=off;
do $test$
declare u record; ledger boolean; prices boolean; n int; q text; oldq text; label text; fy text; fn text; pid uuid;
begin
foreach ledger in array array[false,true] loop
if ledger then
insert into external_org_bindings(org_id,external_tier,site_url,secret_ref,config,activated_at,status)
values('28940000-0000-0000-0000-000000000001','erpnext','https://example.test','test','{"company":"S26"}',now(),'active');
end if;
foreach prices in array array[false,true] loop
update organizations set hide_prices_from_requesters=prices where id='28940000-0000-0000-0000-000000000001';
for u in select * from s26_callers loop
perform set_config('request.jwt.claims',jsonb_build_object('sub',u.id,'role','authenticated')::text,true);
execute 'set local role authenticated';
for n in 0..3 loop
q:=format('select get_project_finances(%L::uuid) as payload',case when n=0 then null::uuid else md5('s26-project-'||n)::uuid end);
oldq:=replace(q,'get_project_finances','_s26_old_get_project_finances');
insert into s26_results values(u.label||' ledger='||ledger||' hidden='||prices||' finance project '||n,pg_temp.s26_capture(oldq),pg_temp.s26_capture(q));
end loop;
foreach q in array array[
'select * from project_budget_positions(null) order by project_id',
format('select * from project_budget_positions(array[%L::uuid]) order by project_id',md5('s26-project-1')::uuid),
format('select * from project_budget_positions(array[%L::uuid,%L::uuid]) order by project_id',md5('s26-project-1')::uuid,md5('s26-project-2')::uuid),
'select * from project_budget_positions(array[]::uuid[]) order by project_id',
format('select * from cost_attribution_project_actuals(%L::uuid,null) order by category',md5('s26-project-1')::uuid),
format('select * from equipment_charge_project_actuals(%L::uuid,null) order by category',md5('s26-project-1')::uuid)] loop
oldq:=replace(replace(replace(q,'project_budget_positions','_s26_old_project_budget_positions'),
 'cost_attribution_project_actuals','_s26_old_cost_attribution_project_actuals'),
 'equipment_charge_project_actuals','_s26_old_equipment_charge_project_actuals');
insert into s26_results values(u.label||' ledger='||ledger||' hidden='||prices||' '||q,pg_temp.s26_capture(oldq),pg_temp.s26_capture(q));
end loop;
-- L1/L2: the scoped wrappers, every caller x project (in scope, out of scope, another organisation) x fiscal year (null, 2026, 2025, none).
-- The baseline covers every caller; representative callers repeat all cases across the other ledger/price settings.
if (not ledger and not prices) or u.id in (select id from s26_matrix_representatives) then
for n in 1..4 loop
pid:=case when n=4 then md5('s26-foreign-project')::uuid else md5('s26-project-'||n)::uuid end;
foreach fy in array array[null,'2026','2025','2099']::text[] loop
foreach fn in array array['cost_attribution_project_actuals','equipment_charge_project_actuals'] loop
q:=format('select * from %s(%L::uuid,%L) order by category',fn,pid,fy);
oldq:=replace(q,fn,'_s26_old_'||fn);
insert into s26_results values(u.label||' ledger='||ledger||' hidden='||prices||' wrapper '||fn||' project '||n||' fy '||coalesce(fy,'null'),pg_temp.s26_capture(oldq),pg_temp.s26_capture(q));
end loop;
end loop;
end loop;
end if;
execute 'reset role';
end loop;
end loop;
end loop;
end $test$;
set local enable_seqscan=on;
select is(new_result,old_result,'AC-S26-PARITY '||label) from s26_results;
select ok(not exists (
  select 1 from s26_callers u where 32 <> (select count(*) from s26_results r
    where left(r.label, length(u.label||' ledger=false hidden=false wrapper ')) = u.label||' ledger=false hidden=false wrapper ')
), 'AC-S26-COVERAGE every caller has all baseline project, fiscal-year and wrapper cases');
select ok(not exists (
  select 1 from s26_matrix_representatives u cross join unnest(array[false,true]) l(ledger)
  cross join unnest(array[false,true]) p(prices)
  where 32 <> (select count(*) from s26_results r
    where left(r.label, length(u.label||' ledger='||l.ledger||' hidden='||p.prices||' wrapper '))
      = u.label||' ledger='||l.ledger||' hidden='||p.prices||' wrapper ')
), 'AC-S26-COVERAGE representative callers have all project, fiscal-year and wrapper cases in each setting');
select ok(exists(select 1 from s26_results where new_result ? 'rows') and exists(select 1 from s26_results where new_result ? 'state'),
 'AC-S26-PARITY comparison exercises successful reads and errors');
select is((select (new_result#>>'{rows,0,payload,actuals,total}')::numeric from s26_results
 where label='Finance ledger=true hidden=false finance project 3'),3710.30::numeric,   -- 3000.30 snapshot + 560 attributed (40% of 1000 + 400) + 150 hire charge
 'AC-S26-FIXTURE ledger snapshot values are exercised rather than empty readings');
select is((select (new_result#>>'{rows,0,payload,cash_received,buckets,0,amount}')::numeric from s26_results
 where label='Finance ledger=true hidden=false finance project 3'),:s26_project_three_cash::numeric,
 'AC-S26-FIXTURE native and imported cross-project receipts contribute exact cash');
-- L1: the wrapper comparison is non-empty where the caller may read and empty where it may not.
create function pg_temp.s26_rows(l text) returns int language sql as $$
  select jsonb_array_length(new_result->'rows') from s26_results where label=l $$;
select cmp_ok(pg_temp.s26_rows('project_manager ledger=false hidden=false wrapper '||f||' project '||p||' fy '||y),op,0,
 'AC-S26-WRAPPER '||c||' '||f||' project '||p||' fy '||y)
from (values
 ('manager in scope','cost_attribution_project_actuals',1,'null','>'),('manager in scope','cost_attribution_project_actuals',1,'2026','>'),
 ('manager in scope','cost_attribution_project_actuals',1,'2025','>'),('manager in scope','cost_attribution_project_actuals',1,'2099','='),
 ('manager out of scope','cost_attribution_project_actuals',3,'null','='),('manager out of scope','cost_attribution_project_actuals',2,'null','='),
 ('manager other organisation','cost_attribution_project_actuals',4,'null','='),
 ('manager in scope','equipment_charge_project_actuals',1,'null','>'),('manager in scope','equipment_charge_project_actuals',1,'2026','>'),
 ('manager in scope','equipment_charge_project_actuals',1,'2025','>'),('manager in scope','equipment_charge_project_actuals',1,'2099','='),
 ('manager out of scope','equipment_charge_project_actuals',3,'null','='),('manager other organisation','equipment_charge_project_actuals',4,'null','='))v(c,f,p,y,op);
select cmp_ok(pg_temp.s26_rows('administrator ledger=false hidden=false wrapper '||f||' project '||p||' fy null'),op,0,
 'AC-S26-WRAPPER administrator '||f||' project '||p)
from (values('cost_attribution_project_actuals',3,'>'),('equipment_charge_project_actuals',3,'>'),
 ('cost_attribution_project_actuals',4,'='),('equipment_charge_project_actuals',4,'=')) v(f,p,op);
select cmp_ok(pg_temp.s26_rows('foreign ledger=false hidden=false wrapper '||f||' project 4 fy null'),'>',0,'AC-S26-WRAPPER foreign admin reads its own project '||f)
from (values('cost_attribution_project_actuals'),('equipment_charge_project_actuals'))v(f);
select isnt((select new_result from s26_results where label='project_manager ledger=false hidden=false wrapper cost_attribution_project_actuals project 1 fy 2025'),
 (select new_result from s26_results where label='project_manager ledger=false hidden=false wrapper cost_attribution_project_actuals project 1 fy 2026'),
 'AC-S26-WRAPPER fiscal year filters the attributed figure');
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',md5('s26-job-project_manager')::uuid,'role','authenticated')::text,true);
select ok(pg_temp.s26_capture(format('select get_project_finances(%L::uuid) as payload',md5('s26-project-1')::uuid)) ? 'rows',
 'AC-S26-SCOPE manager reads own project');
select is(pg_temp.s26_capture(format('select get_project_finances(%L::uuid) as payload',md5('s26-project-3')::uuid))->>'state','P0002',
 'AC-S26-SCOPE manager cannot read other project (scope mutation oracle)');
select set_config('request.jwt.claims',jsonb_build_object('sub',md5('s26-job-deputy_project_manager')::uuid,'role','authenticated')::text,true);
select ok(pg_temp.s26_capture(format('select get_project_finances(%L::uuid) as payload',md5('s26-project-1')::uuid)) ? 'rows',
 'AC-S26-SCOPE deputy reads named project');
select is(pg_temp.s26_capture(format('select get_project_finances(%L::uuid) as payload',md5('s26-project-2')::uuid))->>'state','P0002',
 'AC-S26-SCOPE deputy cannot read other project');
reset role;
select ok(not has_function_privilege('authenticated','public.cost_attribution_project_actuals_core(uuid,text)','execute')
 and not has_function_privilege('anon','public.cost_attribution_project_actuals_core(uuid,text)','execute'),
 'AC-S26-PRIVATE attribution core stays unavailable to clients');
select ok(not has_function_privilege('authenticated','public.equipment_charge_project_actuals_core(uuid,text)','execute')
 and not has_function_privilege('anon','public.equipment_charge_project_actuals_core(uuid,text)','execute'),
 'AC-S26-PRIVATE equipment core stays unavailable to clients');

\if :s26_heavy
-- The role matrix above covers every role on the money-heavy domain. Grow snapshot volume for the
-- three-role stress proof and timings afterward, so the quadratic frozen oracle runs a bounded number of times.
set local session_replication_role=replica;
insert into erp_actuals_snapshot(org_id,project_id,account,fiscal_year,net,as_of,snapshot_id,created_at)
select '28940000-0000-0000-0000-000000000001',md5('s26-project-'||n)::uuid,'S26-'||c,'2026',
(n*100.01)::numeric,'2026-11-30',md5('s26-generation')::uuid,'2026-11-30'
from generate_series(13,:s26_projects)n cross join unnest(enum_range(null::budget_category))c;
set local session_replication_role=origin;
create temp table s26_timings(label text,run int,ms numeric);
grant all on s26_timings to authenticated;
create temp table s26_stress_results(label text,old_result jsonb,new_result jsonb);
grant all on s26_stress_results to authenticated;
do $measure$
declare u text; q text; label text; version text; run int; plan_json jsonb;
begin
foreach u in array array['administrator','finance_officer','project_manager'] loop
perform set_config('request.jwt.claims',jsonb_build_object('sub',md5('s26-job-'||u)::uuid,'role','authenticated')::text,true);
execute 'set local role authenticated';
insert into s26_stress_results values(u,
 pg_temp.s26_capture('select * from _s26_old_project_budget_positions(null) order by project_id'),
 pg_temp.s26_capture('select * from project_budget_positions(null) order by project_id'));
foreach label in array array['finance-one','positions-one','positions-all'] loop
foreach version in array array['old','new'] loop
q:=case label when 'finance-one' then format('select %sget_project_finances(%L::uuid)',case version when 'old' then '_s26_old_' else '' end,md5('s26-project-1')::uuid)
when 'positions-one' then format('select * from %sproject_budget_positions(array[%L::uuid])',case version when 'old' then '_s26_old_' else '' end,md5('s26-project-1')::uuid)
else format('select * from %sproject_budget_positions(null)',case version when 'old' then '_s26_old_' else '' end) end;
for run in 1..3 loop
execute 'explain(analyze,buffers,format json) '||q into plan_json;
insert into s26_timings values(u||' '||label||' '||version,run,(plan_json->0->>'Execution Time')::numeric);
end loop;
end loop;
end loop;
execute 'reset role';
end loop;
end $measure$;
select is(new_result,old_result,'AC-S26-STRESS 5000-snapshot whole-list parity '||label) from s26_stress_results;
do $$ declare r record; begin
for r in select label,round(percentile_cont(0.5) within group(order by ms)::numeric,2) median_ms,array_agg(round(ms,2) order by run) runs from s26_timings group by label order by label loop
raise notice 'S26 % median_ms=% runs=%',r.label,r.median_ms,r.runs;
end loop; end $$;
select ok(percentile_cont(0.5) within group(order by ms) < case when label like '%positions-all%' then 300 else 100 end,
 'AC-S26-LATENCY '||label) from s26_timings where label like '% new' group by label order by label;

\endif
-- S26c: the light (field) refusal always runs in both flattened wrappers, even for an organisation with no configuration.
insert into organizations (id,name,default_currency,default_timezone,built_in_roles_enabled) values('28940000-0000-0000-0000-0000000000a1','S26c Light','IDR','UTC',true);
insert into auth.users (id,email) values('28940000-0000-0000-0000-000000000b01','s26c-field@example.com');
insert into profiles (id,org_id,full_name,email,role,status,built_in_role) values
 ('28940000-0000-0000-0000-000000000b01','28940000-0000-0000-0000-0000000000a1','S26c Field','s26c-field@example.com','Engineer','active','field_user');
insert into projects (id,org_id,name,status) values('28940000-0000-0000-0000-0000000000d1','28940000-0000-0000-0000-0000000000a1','S26c P','Ongoing Project');
select set_config('request.jwt.claims',json_build_object('sub','28940000-0000-0000-0000-000000000b01','role','authenticated')::text,true);
set local role authenticated;
select throws_ok($$select * from public.cost_attribution_project_actuals_scoped('28940000-0000-0000-0000-0000000000d1',null)$$,'42501',
 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this','AC-S26-LIGHT a field account is refused by cost_attribution_project_actuals_scoped');
select throws_ok($$select * from public.equipment_charge_project_actuals_scoped('28940000-0000-0000-0000-0000000000d1',null)$$,'42501',
 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this','AC-S26-LIGHT a field account is refused by equipment_charge_project_actuals_scoped');
select throws_ok($$select * from public.cost_attribution_project_actuals('28940000-0000-0000-0000-0000000000d1',null)$$,'42501',
 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this','AC-S26-LIGHT a field account is refused by cost_attribution_project_actuals');
select throws_ok($$select * from public.equipment_charge_project_actuals('28940000-0000-0000-0000-0000000000d1',null)$$,'42501',
 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this','AC-S26-LIGHT a field account is refused by equipment_charge_project_actuals');
reset role;

select * from finish();
rollback;
