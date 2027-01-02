-- 3222_labour_in_project_cost.sql — approved labour is project cost, once, in every reader (ADR-0120, amendment).
--   The labour term stands beside the paid claims term of 3112 in the four primitives, only where no ledger is read:
--   project_finance_actuals, project_pmo_spent_position, project_pmo_paid_by_category, project_pmo_positions.
--   Every other reader of project cost takes its figure from these four. A project in another currency than the organisation has no
--   known labour cost, so its project cost is unknown, as with a purchase in another currency.
--   get_project_finances: actuals.labour states the labour inside the total. The key is absent while labour is not counted.
--   get_finance_budget_review: labour joins spent without a ledger.
--   get_budget_projection does not change: without a ledger it leaves purchases out too.
-- Proven by supabase/tests/3222_labour_in_project_cost.test.sql. Reverse: rollback/3222_labour_in_project_cost_down.sql.
-- drops: get_finance_budget_review() | "else coalesce(cm.total, 0::numeric) end as spent," | the same line with the labour term
-- drops: get_finance_budget_review() | "case when p.ledger_owned then coalesce(c.actual_complete, false) else true end as actual_complete," | the same line with the labour term
-- drops: get_finance_budget_review() | "case when p.ledger_owned then coalesce(a.actual_coverage_count, 0) else 1 end as actual_coverage_count," | the same line with the labour term

CREATE OR REPLACE FUNCTION public.project_finance_actuals(p_project_id uuid)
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
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = (select public.auth_org_id())
                  and (public.money_read_is_internal() or public.project_money_in_scope(p.id))) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;

  -- Ledger readers keep the existing mapped snapshot and attribution calculation row for row.
  if public.org_reads_erp_ledger() then
    return query select * from public.project_mapped_actuals(p_project_id, null);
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
     where p.id = p_project_id and p.org_id = (select public.auth_org_id())
  ), paid_procurements as (
    select pay.procurement_id, max(coalesce(pay.date::timestamp at time zone 'UTC', pay.created_at)) as actuals_as_of,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from pr.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from target_project p join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id
      join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
     where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), invoiced as (                                 -- with paid_procurements: procurement_paid_pre_tax(pr), one row per purchase
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from pr.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from target_project p join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id
      join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
     where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  ), paid_rows as (
    select pr.budget_category as category,
           case when pr.currency is distinct from p.currency or pp.bad > 0 then null::numeric
                when pp.amount = 0 then 0::numeric
                when iv.bad > 0 then null::numeric
                when iv.payable > 0 then round(pp.amount * iv.pre_tax / iv.payable, 2)
                else pp.amount end as amount,
           pp.actuals_as_of
      from paid_procurements pp
      join public.procurements pr on pr.id = pp.procurement_id
      join target_project p on pr.project_id = p.id and pr.org_id = p.org_id
      left join invoiced iv on iv.procurement_id = pr.id
     where pr.origin is distinct from 'erp_link'
       and pr.id not in (select s.purchase_id from public.purchases_costed_as_stock(array(select paid.procurement_id from paid_procurements paid)) s)
    union all
    select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s
    union all
    select k.category, k.amount, k.as_of from public.project_paid_claims(array[p_project_id], null, null) k   -- mut:claims_finance
    union all
    select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], null, null) k where k.as_of is not null   -- mut:labour_finance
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
      from public.equipment_charge_project_actuals(p_project_id, null) q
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

CREATE OR REPLACE FUNCTION public.project_pmo_spent_position(p_project_id uuid)
 RETURNS TABLE(amount numeric, complete boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_amount numeric;
begin
  if not exists (
    select 1 from public.projects p
     where p.id = p_project_id
       and p.org_id = (select public.auth_org_id())
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
       and public.is_active_member()
       and (public.money_read_is_internal() or public.project_money_in_scope(p.id))
  ) then
    return;
  end if;
  with target_project as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project_id and p.org_id = (select public.auth_org_id())
  ), paid_rows as (
    select case when pr.currency = p.currency then public.procurement_paid_pre_tax(pr) end as paid
      from target_project p
      join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id
     where pr.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(pr.id)
       and exists (select 1 from public.payments pay
                    where pay.procurement_id = pr.id and pay.org_id = pr.org_id and pay.status = 'Paid'
                      and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null)
    union all select s.amount from public.stock_issue_cost_lines(p_project_id) s
    union all select k.amount from public.project_paid_claims(array[p_project_id], null, null) k   -- mut:claims_spent
    union all select k.amount from public.project_labour_cost(array[p_project_id], null, null) k   -- mut:labour_spent
  ), charges as (
    select case when (select charge_in_project_currency from target_project) then q.amount end as charged
      from public.equipment_charge_project_actuals(p_project_id, null) q
  )
  select case when exists (select 1 from paid_rows r where r.paid is null)
                or exists (select 1 from charges c where c.charged is null) then null::numeric
              else coalesce((select sum(r.paid) from paid_rows r), 0) + coalesce((select sum(c.charged) from charges c), 0) end
    into v_amount;
  return query select v_amount, v_amount is not null;
end $function$;

CREATE OR REPLACE FUNCTION public.project_pmo_paid_by_category(p_project_id uuid, p_from date, p_to date)
 RETURNS TABLE(category budget_category, amount numeric, n integer, as_of timestamp with time zone)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  -- The same role/org guard as project_pmo_spent_position (0700): a restricted role reads no row.
  if not exists (
    select 1 from public.projects p
     where p.id = p_project_id
       and p.org_id = (select public.auth_org_id())
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
       and public.is_active_member()
       and (public.money_read_is_internal() or public.project_money_in_scope(p.id))
  ) then
    return;
  end if;
  return query
  with target_project as (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join public.organizations o on o.id = p.org_id
     where p.id = p_project_id and p.org_id = (select public.auth_org_id())
  ), paid_rows as (
    select pr.budget_category as category,
           case when pr.currency = p.currency then public.procurement_paid_pre_tax_between(pr, p_from, p_to) end as paid,
           (select max(pay.date)::timestamptz from public.payments pay
             where pay.procurement_id = pr.id and pay.org_id = pr.org_id and pay.status = 'Paid'
               and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
               and (p_from is null or pay.date >= p_from) and (p_to is null or pay.date <= p_to)) as as_of
      from target_project p
      join public.procurements pr on pr.project_id = p.id and pr.org_id = p.org_id
     where pr.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(pr.id)   -- 3112: its cost is the issue of the stock, as in project_finance_actuals (2240)   -- mut:stock_by_category
       -- A purchase belongs to the window when a paid payment falls in it, or when one has no date to place.
       and exists (select 1 from public.payments pay
                    where pay.procurement_id = pr.id and pay.org_id = pr.org_id and pay.status = 'Paid'
                      and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
                      and (pay.date is null
                           or ((p_from is null or pay.date >= p_from) and (p_to is null or pay.date <= p_to))))
  ), charges as (
    select q.category, case when (select charge_in_project_currency from target_project) then q.amount end as charged,
           q.as_of
      from public.equipment_charge_project_actuals_between(p_project_id, p_from, p_to) q
  ), terms as (
    select r.category, r.paid as amount, r.as_of from paid_rows r
    union all
    select c.category, c.charged, c.as_of from charges c
    union all
    select 'Materials'::public.budget_category, s.amount, s.occurred_on::timestamp at time zone 'UTC'
      from public.stock_issue_cost_lines(p_project_id) s
     where (p_from is null or s.occurred_on >= p_from) and (p_to is null or s.occurred_on <= p_to)
    union all
    select k.category, k.amount, k.as_of from public.project_paid_claims(array[p_project_id], p_from, p_to) k   -- mut:claims_by_category
    union all
    select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], p_from, p_to) k where k.as_of is not null   -- mut:labour_by_category
  )
  select t.category,
         case when bool_or(t.amount is null) then null::numeric else sum(t.amount) end,
         count(*)::int,
         max(t.as_of)
    from terms t
   group by t.category;
end $function$;

CREATE OR REPLACE FUNCTION public.project_pmo_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, spent numeric, spent_complete boolean, committed numeric, committed_complete boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  with g as materialized (                         -- the guards of both per-project functions, evaluated once
    select public.auth_org_id() as org_id,
           public.is_active_member() as active
     where not public.org_reads_erp_ledger()
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')
  ), proj as materialized (
    select p.id, p.org_id, p.currency, p.currency = o.default_currency as charge_in_project_currency
      from public.projects p join g on p.org_id = g.org_id
      join public.organizations o on o.id = p.org_id
     where (p_project_ids is null or p.id = any (p_project_ids))
       and ((select public.money_read_is_internal()) or (select not public.actor_money_scoped())
            or p.id in (select public.actor_money_projects()))
  ), purchase as materialized (
    select pr.id, pr.project_id, pr.org_id, pr.currency, pr.origin, pr.status::text as status, pr.total_value,
           proj.currency as project_currency
      from proj join public.procurements pr on pr.project_id = proj.id and pr.org_id = proj.org_id
  ), purchase_money as materialized (              -- one row per purchase: itself, its live payments and its live invoices
    select m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency,
           sum(m.payments) > 0 as has_payment,
           sum(m.pay_bad) as pay_bad, coalesce(sum(m.pay_amount), 0) as pay_amount,
           sum(m.inv_bad) as inv_bad, sum(m.pre_tax) as pre_tax, sum(m.payable) as payable
      from (
        select pr.*, 0 as payments, 0 as pay_bad, null::numeric as pay_amount, 0 as inv_bad, null::numeric as pre_tax, null::numeric as payable
          from purchase pr
        union all
        select pr.*, 1,
               case when pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                      or pay.currency is distinct from pr.currency then 1 else 0 end,
               pay.amount, 0, null::numeric, null::numeric
          from purchase pr join public.payments pay on pay.procurement_id = pr.id and pay.org_id = pr.org_id
         where pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
        union all
        select pr.*, 0, 0, null::numeric,
               case when i.currency is distinct from pr.currency
                      or i.amount::text in ('NaN','Infinity','-Infinity') then 1 else 0 end,
               case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end,
               i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                 - coalesce(i.withheld_amount, 0)
          from purchase pr join public.procurement_invoices i on i.procurement_id = pr.id and i.org_id = pr.org_id
         where i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
      ) m
     group by m.id, m.project_id, m.currency, m.origin, m.status, m.total_value, m.project_currency
  ), purchase_paid as materialized (               -- procurement_paid_pre_tax(pr) for every purchase; 0 when nothing is paid
    select m.*,
           case when m.pay_bad > 0 then null::numeric
                when m.pay_amount = 0 then 0::numeric
                when m.inv_bad > 0 then null::numeric
                when m.payable > 0 then round(m.pay_amount * m.pre_tax / m.payable, 2)
                else m.pay_amount end as paid
      from purchase_money m
  ), as_stock as materialized (
    select s.purchase_id from public.purchases_costed_as_stock(array(select x.id from purchase_paid x where x.has_payment)) s
  ), rows_by_project as (
    -- every project once, so a project with nothing still answers
    select proj.id as project_id, null::numeric as spent, false as spent_unknown, null::numeric as committed, false as committed_unknown
      from proj
    union all
    -- spent (project_pmo_spent_position): pre-tax paid purchases that carry a payment
    select pr.project_id, x.amount, x.amount is null, null::numeric, false
      from purchase_paid pr
      cross join lateral (select case when pr.currency = pr.project_currency then pr.paid end as amount) x
     where pr.has_payment and pr.origin is distinct from 'erp_link' and pr.id not in (select a.purchase_id from as_stock a)
    union all
    -- issued materials: one read of the issued, returned and counted stock of all the projects
    select s.project_id, x.amount, x.amount is null, null::numeric, false
      from public.stock_issue_cost_lines_set(array(select p2.id from proj p2)) s
      join proj on proj.id = s.project_id
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where not ((select public.actor_is_light()) is not false or not (select g.active from g))
    union all
    -- a refused caller is still refused: it takes the read of each project, which refuses it
    select proj.id, x.amount, x.amount is null, null::numeric, false
      from proj cross join lateral public.stock_issue_cost_lines(proj.id) s
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where (select public.actor_is_light()) is not false or not (select g.active from g)
    union all
    -- 3112: paid staff expense claims
    select k.project_id, k.amount, k.amount is null, null::numeric, false
      from public.project_paid_claims(array(select p3.id from proj p3), null, null) k   -- mut:claims_positions
    union all
    -- 3222: approved labour, one read for all the projects
    select k.project_id, k.amount, k.amount is null, null::numeric, false
      from public.project_labour_cost(array(select p4.id from proj p4), null, null) k   -- mut:labour_positions
    union all
    -- the internal hire charge, priced in the organisation's currency
    select c.project_id, c.amount, not proj.charge_in_project_currency or c.amount is null, null::numeric, false
      from public.equipment_charge_org_actuals(null) c join proj on proj.id = c.project_id
    union all
    -- committed (project_pmo_commitment_position over project_committed_spend, PMO basis): the open commitment of the
    -- committed-status purchases, in the project currency
    select pr.project_id, null::numeric, false,
           case when pr.currency is distinct from pr.project_currency then null
                when pr.status in ('Cancelled','Rejected') then 0::numeric
                when pr.origin = 'erp_link' then coalesce(pr.total_value, 0)::numeric
                when pr.paid is null then coalesce(pr.total_value, 0)::numeric
                else greatest(0::numeric, coalesce(pr.total_value, 0) - pr.paid) end,
           not (coalesce(pr.currency = pr.project_currency, false) and pr.total_value is not null
                and pr.total_value::text not in ('NaN','Infinity','-Infinity'))
      from purchase_paid pr
     where pr.status = any (public.committed_procurement_statuses())
  ), totals as (
    select r.project_id,
           case when bool_or(coalesce(r.spent_unknown, false)) then null::numeric else coalesce(sum(r.spent), 0) end as spent,
           coalesce(sum(r.committed), 0) as committed,
           not bool_or(r.committed_unknown) as committed_complete
      from rows_by_project r
     group by r.project_id
  )
  select t.project_id,
         case when g.active then t.spent end,
         case when g.active then t.spent is not null end,
         t.committed,
         t.committed_complete
    from totals t cross join g
  ;
end $function$;

CREATE OR REPLACE FUNCTION public.get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role(); v_org uuid := public.auth_org_id();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = v_org and si.project_id = p_project_id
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
    where v.org_id = v_org and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), gl as (
    select * from public.project_finance_actuals(p_project_id)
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
     where si.org_id = v_org and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as materialized (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = v_org and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = v_org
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
  ), native_invoice_allocations as materialized (
    select a.incoming_payment_id, a.cash_amount, a.currency, ni.pmo_native, ni.status,
           ni.erp_docstatus, ni.erp_cancelled_at, ni.currency as invoice_currency
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (a.pmo_native and a.status in ('Unpaid','Paid') and a.erp_docstatus is null
                                       and a.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from a.invoice_currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from native_invoice_allocations a
      join receipt_scope r on r.id = a.incoming_payment_id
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
  ), receipt_reasons as (
    select rr.receipt_id, array_agg(distinct rr.reason order by rr.reason) as reasons
      from receipt_reason_rows rr group by rr.receipt_id
  ), receipt_classified as (
    select rf.*,
           coalesce(rr.reasons, array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
      left join receipt_reasons rr on rr.receipt_id = rf.id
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
      -- 3222: labour inside `total` and inside the category Labor, stated on its own. No key while labour is not counted.
      || coalesce((select jsonb_build_object('labour', jsonb_build_object('from', k.count_from, 'amount', round(k.amount, 2)::text, 'hours', k.hours::text,
                                                                           'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null))
                     from public.project_labour_cost(array[p.id], null, null) k), '{}'::jsonb)   -- mut:labour_key
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;

CREATE OR REPLACE FUNCTION public.get_finance_budget_review()
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  with flag as materialized (                         -- 0656: the org's ledger basis is read once, not once per project
    select public.org_reads_erp_ledger() as erp,
           public.holds_spend_approval_authority(public.auth_role()) as holds
  ),
  project_scope as (
    select p.id, p.org_id, p.name, p.status::text as status, p.currency, p.client_id,
      o.default_currency,
      f.erp as ledger_owned
    from public.projects p
    join public.organizations o on o.id = p.org_id
    cross join flag f
  ),
  active_budget as (
    select p.id,
      case
        when count(li.id) filter (where li.budgeted_amount is null
          or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
        else coalesce(sum(li.budgeted_amount), 0::numeric)
      end as budget,
      (select v.currency
         from public.budget_versions v
        where v.org_id = p.org_id and v.project_id = p.id and v.status = 'Active'
        order by v.version desc, v.created_at desc, v.id desc
        limit 1) as budget_currency
    from project_scope p
    left join public.budget_versions v
      on v.org_id = p.org_id and v.project_id = p.id and v.status = 'Active'
    left join public.budget_line_items li
      on li.org_id = v.org_id and li.budget_version_id = v.id
    group by p.id, p.org_id
  ),
  active_budget_categories as (
    select distinct p.id, li.category
    from project_scope p
    join active_budget b on b.id = p.id and b.budget > 0
    join public.budget_versions v
      on v.org_id = p.org_id and v.project_id = p.id and v.status = 'Active'
    join public.budget_line_items li
      on li.org_id = v.org_id and li.budget_version_id = v.id
  ),
  mapped_actual_rows as (                             -- 0656: one org-wide read (row for row the per-project one), only on a ledger basis
    select x.project_id as id, x.category, x.mapped, x.actuals_to_date, x.actuals_as_of
    from public.project_mapped_actuals_all(null) x
    join active_budget b on b.id = x.project_id and b.budget > 0
    where (select erp from flag)
  ),
  erp_actuals as (
    select id,
      max(actuals_as_of) as actual_as_of,
      count(*) filter (where mapped and actuals_to_date is not null)::int as actual_coverage_count,
      count(*) filter (where mapped)::int as actual_coverage_total,
      case
        when count(*) filter (where mapped) = 0
          or count(*) filter (where mapped and actuals_to_date is null) > 0 then null::numeric
        else sum(actuals_to_date) filter (where mapped)
      end as source_total
    from mapped_actual_rows
    group by id
  ),
  erp_completeness as (                               -- every Active-budget category mapped and read
    select required.id,
      coalesce(
        count(required.category) > 0
        and count(ok.category) = count(required.category)
        and (select holds from flag),
        false
      ) as actual_complete
    from active_budget_categories required
    left join (select id, category from mapped_actual_rows where mapped and actuals_to_date is not null) ok
      on ok.id = required.id and ok.category = required.category
    group by required.id
  ),
  committed as (                                      -- 0656: PMO-basis spend, one pass (was a subquery per project)
    select pr.project_id, sum(pr.total_value) as total
    from public.procurements pr
    where pr.status::text = any(public.committed_procurement_statuses())
      and not (select erp from flag)
    group by pr.project_id
  ),
  labour as materialized (                            -- 3222: approved labour, one read for all the projects, only without a ledger
    select k.project_id, k.amount, k.amount is null as unknown
    from public.project_labour_cost(array(select b.id from active_budget b where b.budget > 0), null, null) k   -- mut:labour_home
    where not (select erp from flag) and exists (select 1 from active_budget b where b.budget > 0)
  ),
  review_basis as (
    select p.id, p.org_id, p.client_id, p.name, p.status, p.currency,
      b.budget, b.budget_currency,
      case when p.ledger_owned then
        case when coalesce(c.actual_complete, false) and a.source_total is not null
          then a.source_total else null::numeric end
      else case when not coalesce(lb.unknown, false) then coalesce(cm.total, 0::numeric) + coalesce(lb.amount, 0::numeric) end end as spent,
      case when p.ledger_owned then coalesce(c.actual_complete, false) else not coalesce(lb.unknown, false) end as actual_complete,
      case when p.ledger_owned then coalesce(a.actual_coverage_count, 0) else case when lb.unknown then 0 else 1 end end as actual_coverage_count,
      case when p.ledger_owned then coalesce(a.actual_coverage_total, 0) else 1 end as actual_coverage_total,
      case when p.ledger_owned then a.actual_as_of else null::timestamptz end as actual_as_of,
      case when p.ledger_owned then p.default_currency else p.currency end as actual_currency,
      p.ledger_owned
    from project_scope p
    join active_budget b on b.id = p.id and b.budget > 0
    left join erp_actuals a on a.id = p.id
    left join erp_completeness c on c.id = p.id
    left join committed cm on cm.project_id = p.id
    left join labour lb on lb.project_id = p.id
  ),
  review_rows as (
    select b.id, b.name,
      coalesce(nullif(btrim(c.short_name), ''), c.name) as client_name,
      b.status, b.currency, b.budget, b.budget_currency, b.spent,
      case when b.actual_complete and b.spent is not null
        and b.spent::text not in ('NaN','Infinity','-Infinity')
        and b.budget > 0
        and b.currency = b.budget_currency
        and b.currency = b.actual_currency
        then b.spent - b.budget else null::numeric end as variance,
      b.actual_currency, b.actual_complete, b.actual_coverage_count,
      b.actual_coverage_total, b.actual_as_of, b.ledger_owned
    from review_basis b
    left join public.companies c on c.id = b.client_id and c.org_id = b.org_id
  )
  select coalesce((
    select json_agg(row_to_json(r) order by r.variance desc nulls last, r.id)
    from review_rows r
  ), '[]'::json);
$function$;
