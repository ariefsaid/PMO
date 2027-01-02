-- 3326_project_finance_actuals_in_steps.sql — the project cost by category is read in steps. No figure, no refusal and no right changes.
--   The stock, claim, labour and hire reads ran inside the statement of the purchases, on top of its plan (4 MB).
--   Highest private memory of a connection: from 13.5 MB to 9.5 MB. The project finances read this function, and go from 21 MB to 17 MB.
-- Proven by supabase/tests/3326_project_finance_actuals_in_steps.test.sql. Reverse: rollback/3326_project_finance_actuals_in_steps_down.sql.
-- drops: project_finance_actuals(uuid) | "select pr.budget_category as category," | the rows come from arrays
-- drops: project_finance_actuals(uuid) | "and pr.id not in (select s.purchase_id from public.purchases_costed_as_stock(array(select paid.procurement_id from paid_procurements paid)) s)" | the rows come from arrays
-- drops: project_finance_actuals(uuid) | "case when (select charge_in_project_currency from target_project) then q.amount end as amount" | the rows come from arrays
-- drops: project_finance_actuals(uuid) | "from public.equipment_charge_project_actuals(p_project_id, null) q" | the rows come from arrays

create or replace function public.project_finance_actuals(p_project_id uuid)
 RETURNS TABLE(category budget_category, mapped boolean, has_rows boolean, actuals_to_date numeric, actuals_as_of timestamp with time zone, source_sum numeric, tagged_to_date numeric, attributed_to_date numeric, equipment_charge_to_date numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_role public.user_role := public.auth_role();
  -- 3326: what each read gives, one array for each column
  p_id uuid[]; p_category public.budget_category[]; p_amount numeric[]; p_as_of timestamptz[];
  k_category public.budget_category[]; k_amount numeric[]; k_as_of timestamptz[];
  q_category public.budget_category[]; q_n bigint[]; q_as_of timestamptz[]; q_amount numeric[];
  v_stocked uuid[]; v_charge_in_project_currency boolean;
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
  -- 3326: one statement for each step. In one statement every read below added its memory to the plan of the whole.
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
    select pr.id, pr.budget_category as category,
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
  )
  select (select charge_in_project_currency from target_project), array_agg(r.id), array_agg(r.category), array_agg(r.amount), array_agg(r.actuals_as_of)
    into v_charge_in_project_currency, p_id, p_category, p_amount, p_as_of from paid_rows r;
  v_stocked := array(select s.purchase_id from public.purchases_costed_as_stock(p_id) s);
  select array_agg(x.category), array_agg(x.amount), array_agg(x.as_of) into k_category, k_amount, k_as_of from (
    select 'Materials'::public.budget_category,s.amount,s.occurred_on::timestamp at time zone 'UTC' from public.stock_issue_cost_lines(p_project_id) s
    union all
    select k.category, k.amount, k.as_of from public.project_paid_claims(array[p_project_id], null, null) k   -- mut:claims_finance
    union all
    select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], null, null) k where k.as_of is not null   -- mut:labour_finance
  ) x(category, amount, as_of);
  select array_agg(q.category), array_agg(q.n), array_agg(q.as_of), array_agg(q.amount) into q_category, q_n, q_as_of, q_amount
      from public.equipment_charge_project_actuals(p_project_id, null) q;

  return query
  with paid_rows as (
    select p.category, p.amount, p.as_of as actuals_as_of from unnest(p_id, p_category, p_amount, p_as_of) as p(id, category, amount, as_of)
     where p.id <> all (v_stocked)
    union all
    select k.category, k.amount, k.as_of from unnest(k_category, k_amount, k_as_of) as k(category, amount, as_of)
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
           case when v_charge_in_project_currency then q.amount end as amount
      from unnest(q_category, q_n, q_as_of, q_amount) as q(category, n, as_of, amount)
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
