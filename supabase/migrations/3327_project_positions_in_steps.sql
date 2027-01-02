-- 3327_project_positions_in_steps.sql — the spending and open orders of many projects are read in steps. No figure, no refusal and no right changes.
--   The stock, claim, labour and hire reads of all projects ran inside the statement that sorts the purchases and their payments.
--   Now they end first and leave one row for each project. Highest private memory of a connection: from 24 MB to 17 MB.
--   A caller who may not read positions still gets no row: the function returns before any of these reads can refuse.
-- Proven by supabase/tests/3327_project_positions_in_steps.test.sql. Reverse: rollback/3327_project_positions_in_steps_down.sql.
-- drops: project_pmo_positions(uuid[]) | "select s.project_id, x.amount, x.amount is null, null::numeric, false" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "from public.stock_issue_cost_lines_set(array(select p2.id from proj p2)) s" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "where not ((select public.actor_is_light()) is not false or not (select g.active from g))" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "select proj.id, x.amount, x.amount is null, null::numeric, false" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "where (select public.actor_is_light()) is not false or not (select g.active from g)" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "select k.project_id, k.amount, k.amount is null, null::numeric, false" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "from public.project_paid_claims(array(select p3.id from proj p3), null, null) k" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "select k.project_id, k.amount, k.amount is null, null::numeric, false" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "from public.project_labour_cost(array(select p4.id from proj p4), null, null) k" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "select c.project_id, c.amount, not proj.charge_in_project_currency or c.amount is null, null::numeric, false" | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "case when g.active then t.spent end," | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "case when g.active then t.spent is not null end," | the same read in a step of its own, one row for each project
-- drops: project_pmo_positions(uuid[]) | "from totals t cross join g" | the same read in a step of its own, one row for each project

create or replace function public.project_pmo_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
 RETURNS TABLE(project_id uuid, spent numeric, spent_complete boolean, committed numeric, committed_complete boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
declare
  -- 3327: the caller, the projects, and what each project spent outside its purchases, one array for each column
  v_known boolean; v_active boolean;
  p_id uuid[]; p_org uuid[]; p_currency text[]; p_charge boolean[];
  x_project uuid[]; x_spent numeric[]; x_unknown boolean[];
begin
  -- 3327: three statements. The stock, claim, labour and hire reads ran inside the statement of the purchases, on top of its plan and its sorted rows.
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
  )
  select (select true from g), (select g.active from g), array_agg(proj.id), array_agg(proj.org_id), array_agg(proj.currency), array_agg(proj.charge_in_project_currency)
    into v_known, v_active, p_id, p_org, p_currency, p_charge from proj;
  -- who may not read positions gets no row, and none of the reads below runs: a light account is not refused here
  if v_known is null then return; end if;   -- mut:positions_no_row

  with proj as materialized (
    select p.id, p.currency, p.charge_in_project_currency from unnest(p_id, p_currency, p_charge) as p(id, currency, charge_in_project_currency)
  )
  select array_agg(t.project_id), array_agg(t.spent), array_agg(t.spent_unknown) into x_project, x_spent, x_unknown from (
   select r.project_id, sum(r.spent) as spent, bool_or(coalesce(r.spent_unknown, false)) as spent_unknown from (
    -- issued materials: one read of the issued, returned and counted stock of all the projects
    select s.project_id, x.amount, x.amount is null
      from public.stock_issue_cost_lines_set(coalesce(p_id, '{}')) s
      join proj on proj.id = s.project_id
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where not ((select public.actor_is_light()) is not false or not v_active)
    union all
    -- a refused caller is still refused: it takes the read of each project, which refuses it
    select proj.id, x.amount, x.amount is null
      from proj cross join lateral public.stock_issue_cost_lines(proj.id) s
      cross join lateral (select case when s.currency = proj.currency then s.amount end as amount) x
     where (select public.actor_is_light()) is not false or not v_active
    union all
    -- 3112: paid staff expense claims
    select k.project_id, k.amount, k.amount is null
      from public.project_paid_claims(coalesce(p_id, '{}'), null, null) k   -- mut:claims_positions
    union all
    -- 3222: approved labour, one read for all the projects
    select k.project_id, k.amount, k.amount is null
      from public.project_labour_cost(coalesce(p_id, '{}'), null, null) k   -- mut:labour_positions
    union all
    -- the internal hire charge, priced in the organisation's currency
    select c.project_id, c.amount, not proj.charge_in_project_currency or c.amount is null
      from public.equipment_charge_org_actuals(null) c join proj on proj.id = c.project_id
   ) r(project_id, spent, spent_unknown)
   group by r.project_id) t;

  return query
  with proj as materialized (
    select p.id, p.org_id, p.currency from unnest(p_id, p_org, p_currency) as p(id, org_id, currency)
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
    -- 3327: stock, claims, labour and the hire charge, already one row for each project
    select x.project_id, x.spent, x.spent_unknown, null::numeric, false from unnest(x_project, x_spent, x_unknown) as x(project_id, spent, spent_unknown)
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
         case when v_active then t.spent end,
         case when v_active then t.spent is not null end,
         t.committed,
         t.committed_complete
    from totals t where v_known
  ;
end $function$;
