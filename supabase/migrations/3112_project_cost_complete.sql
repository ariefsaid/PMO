-- 3112 (#3801): project cost without an accounting system left some spending out, and two figures counted money twice.
-- 1. Paid staff expense claims are project cost, in the four readers that must agree: project_finance_actuals, project_pmo_spent_position,
--    project_pmo_paid_by_category and project_pmo_positions. The approval routing added those claims itself, so it now adds approved claims only.
--    The work order cost page takes them out of the unassigned rest for the same reason.
-- 2. project_pmo_paid_by_category missed issued stock (2240), so the budget table differed from the project total.
-- 3. The hire charge named its year by calendar year, so an organisation with another fiscal year read no charge in a year view. It now uses the real fiscal year.
-- 4. A site cash plan counted an advance and the approved claim that settles it. 5. A rental extension lost its work order and discipline.
-- Tests: 3112_project_cost_complete.test.sql. Rollback: rollback/3112_project_cost_complete_down.sql.
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "select v.id, v.setting_key, v.version, v.asset_id, e.project_id, date_trunc('month', e.work_date)::date, v.charge_category," | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "to_char(e.work_date, 'YYYY')," | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "coalesce(sum(e.quantity) filter (where e.kind = 'work'), 0)," | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "coalesce(sum(e.quantity) filter (where e.kind = 'standby'), 0)," | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "+ coalesce(sum(e.quantity) filter (where e.kind = 'standby'), 0) * coalesce(v.standby_rate, 0), 2)," | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "count(*)::int, max(e.approved_at), v.rate_unit" | the year is the fiscal year of the month, not the calendar year
-- drops: equipment_hire_charges(uuid,jsonb,uuid) | "to_char(e.work_date, 'YYYY'), v.work_rate, v.standby_rate, v.rate_unit" | the year is the fiscal year of the month, not the calendar year
-- drops: project_finance_actuals(uuid) | "if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: project_finance_actuals(uuid) | "where p.id = p_project_id and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: project_pmo_spent_position(uuid) | "and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: project_pmo_spent_position(uuid) | "where p.id = p_project_id and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: project_pmo_paid_by_category(uuid,date,date) | "and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: project_pmo_paid_by_category(uuid,date,date) | "where p.id = p_project_id and p.org_id = public.auth_org_id()" | the same check, asked once per statement
-- drops: spend_route_project_figures_core(uuid[]) | "where pr.org_id = public.auth_org_id() and pr.project_id = pp.project_id" | without an accounting system the recorded spending already holds the paid claims
-- drops: spend_route_project_figures_core(uuid[]) | "select coalesce(sum(greatest(0, c.amount)) filter (where c.currency = pp.budget_currency), 0) as amount," | without an accounting system the recorded spending already holds the paid claims
-- drops: spend_route_project_figures_core(uuid[]) | "where c.org_id = public.auth_org_id() and c.project_id = pp.project_id" | without an accounting system the recorded spending already holds the paid claims
-- drops: spend_approval_line_figures(uuid[]) | "sum(greatest(0, c.amount)) as amount," | without an accounting system the recorded spending already holds the paid claims
-- drops: work_order_cost_amounts_unrounded(uuid) | "and (a.source <> 'expense_claim' or v_erp)" | the paid claims are now inside the project actual
-- drops: imprest_drawn(uuid,date,budget_category) | "select coalesce(sum(case c.kind when 'claim' then c.amount else public.expense_advance_outstanding(c.id) end), 0)" | an advance no longer counts the part an approved claim already counts
-- drops: extend_rental_procurement(uuid,uuid,date,date,jsonb) | "'purchase_type_id', v_o.purchase_type_id, 'rental_from', p_from, 'rental_to', p_to, 'extends_procurement_id', p_original);" | the extension keeps the work order and the discipline

-- Paid staff expense claims of projects, one row per project and category. An advance is cash in custody, not cost (DD-EXP-1).
-- A claim in another currency makes its category unknown, never relabelled. _core has no role check: the two callers below hold it.
create function public.project_paid_claims_core(p_projects uuid[], p_from date, p_to date)
  returns table(project_id uuid, category public.budget_category, amount numeric, as_of timestamptz)
  language sql stable set search_path = public, pg_temp as $$
  select c.project_id, c.budget_category,
         case when bool_or(c.currency is distinct from p.currency) then null::numeric else sum(c.amount) end,
         max(coalesce(c.paid_on::timestamp at time zone 'UTC', c.paid_at))
    from public.expense_claims c
    join public.projects p on p.id = c.project_id and p.org_id = c.org_id
   where c.org_id = (select public.auth_org_id()) and c.project_id = any (p_projects)
     and c.kind = 'claim' and c.status = 'Paid'
     and (c.paid_on is null or ((p_from is null or c.paid_on >= p_from) and (p_to is null or c.paid_on <= p_to)))
   group by c.project_id, c.budget_category
$$;
revoke all on function public.project_paid_claims_core(uuid[], date, date) from public, anon, authenticated;
grant execute on function public.project_paid_claims_core(uuid[], date, date) to service_role;

-- A signed-in caller: the same people who read the project's money (project_pmo_spent_position, project_finance_actuals). It gives totals, never a claim.
create function public.project_paid_claims_scoped(p_projects uuid[], p_from date, p_to date)
  returns table(project_id uuid, category public.budget_category, amount numeric, as_of timestamptz)
  language sql stable security definer set search_path = public, pg_temp as $$
  select k.* from public.project_paid_claims_core(
           array(select x.id from unnest(p_projects) as x(id) where public.project_money_in_scope(x.id)), p_from, p_to) k   -- mut:claims_scope
   where public.assert_not_light() and (select public.is_active_member())
     and coalesce((select public.auth_role()) in ('Admin', 'Executive', 'Finance', 'Project Manager'), false)   -- mut:claims_role
$$;
revoke all on function public.project_paid_claims_scoped(uuid[], date, date) from public, anon;
grant execute on function public.project_paid_claims_scoped(uuid[], date, date) to authenticated, service_role;

create function public.project_paid_claims(p_projects uuid[], p_from date, p_to date)
  returns table(project_id uuid, category public.budget_category, amount numeric, as_of timestamptz)
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if public.money_read_is_internal() then
    return query select * from public.project_paid_claims_core(p_projects, p_from, p_to);
  else
    return query select * from public.project_paid_claims_scoped(p_projects, p_from, p_to);
  end if;
end $$;
revoke all on function public.project_paid_claims(uuid[], date, date) from public, anon;
grant execute on function public.project_paid_claims(uuid[], date, date) to authenticated, service_role;

CREATE OR REPLACE FUNCTION public.equipment_hire_charges(p_org_id uuid, p_draft jsonb DEFAULT NULL::jsonb, p_project_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(setting_id uuid, setting_key uuid, version integer, asset_id uuid, project_id uuid, month date, category budget_category, fiscal_year text, work_units numeric, standby_units numeric, work_rate numeric, standby_rate numeric, amount numeric, entry_count integer, as_of timestamp with time zone, rate_unit text)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  -- 3112: the fiscal year is the accounting system's own where one keeps the calendar (its names and dates are on the binding),
  -- else PMO's start month (1043). With neither, the calendar year.
  return query
  with years as materialized (
    select e.value->>'name' as name, (e.value->>'start')::date as start_date, (e.value->>'end')::date as end_date
      from public.external_org_bindings b
      cross join lateral jsonb_array_elements(case when jsonb_typeof(b.statement_calendar) = 'array' then b.statement_calendar else '[]'::jsonb end) e(value)
     where b.org_id = p_org_id and public.org_reads_erp_ledger()
       and (e.value->>'start') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' and (e.value->>'end') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
  )
  select h.id, h.setting_key, h.version, h.asset_id, h.project_id, h.month, h.charge_category, coalesce(fy.name, y.name),   -- mut:hire_fiscal_year
         h.work_units, h.standby_units, h.work_rate, h.standby_rate, h.amount, h.entry_count, h.as_of, h.rate_unit
    from (
  select v.id, v.setting_key, v.version, v.asset_id, e.project_id, date_trunc('month', e.work_date)::date as month, v.charge_category,
         coalesce(sum(e.quantity) filter (where e.kind = 'work'), 0) as work_units,
         coalesce(sum(e.quantity) filter (where e.kind = 'standby'), 0) as standby_units,
         v.work_rate, v.standby_rate,
         round(coalesce(sum(e.quantity) filter (where e.kind = 'work'), 0) * v.work_rate
             + coalesce(sum(e.quantity) filter (where e.kind = 'standby'), 0) * coalesce(v.standby_rate, 0), 2) as amount,  -- once per row
         count(*)::int as entry_count, max(e.approved_at) as as_of, v.rate_unit
    from public.equipment_settings_effective(p_org_id, p_draft) v
    join public.equipment_usage_entries e
      on e.org_id = p_org_id and e.asset_id = v.asset_id and e.status = 'Approved' and e.archived_at is null
     and e.work_date between v.window_from and v.window_to
     and e.unit = v.rate_unit                       -- a charge never counts an entry in another unit than its rate
   where v.basis = 'hire_rate' and (p_project_id is null or e.project_id = p_project_id)
     and not exists (select 1 from public.equipment_accounting_periods c
                      where c.org_id = p_org_id and e.work_date >= c.effective_on
                        and (c.effective_until is null or e.work_date < c.effective_until))
   group by v.id, v.setting_key, v.version, v.asset_id, e.project_id, date_trunc('month', e.work_date), v.charge_category,
            v.work_rate, v.standby_rate, v.rate_unit
    ) h
    cross join lateral public.pmo_fiscal_year_for_date(h.month, coalesce((select o.fiscal_year_start_month from public.organizations o
                 where o.id = p_org_id and not exists (select 1 from years)), 1)) y
    left join lateral (select k.name from years k where h.month between k.start_date and k.end_date order by k.start_date desc limit 1) fy on true
  ;
end $function$;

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

CREATE OR REPLACE FUNCTION public.spend_route_project_figures_core(p_project_ids uuid[])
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
    select pp.* from public.project_budget_positions(p_project_ids) pp where (select ok from g)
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

CREATE OR REPLACE FUNCTION public.spend_approval_line_figures(p_project_ids uuid[])
 RETURNS TABLE(project_id uuid, category budget_category, figures jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  if p_project_ids = '{}' then return; end if;   -- mut:no_projects_no_work
  return query
  with g as materialized (
    select public.is_active_member() and public.holds_spend_approval_authority(public.auth_role()) as ok,
           public.auth_org_id() as org_id,
           public.org_reads_erp_ledger() as erp
  ), v as materialized (
    select bv.project_id, bv.currency from public.budget_versions bv, g
     where g.ok and bv.org_id = g.org_id and bv.project_id = any (p_project_ids) and bv.status = 'Active'
  ), reserved as (
    -- Reserved (ADR-0034). The request being decided is 'Requested', so it is never in its own sum. DD-APR-5: each
    -- request counts at least zero, so a negative row that predates the CHECKs cannot make room on the line.
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, pr.total_value,
             coalesce((select sum(i.amount) from public.procurement_items i where i.procurement_id = pr.id), 0))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Approved','Vendor Quoted','Quote Selected')
     group by pr.project_id, pr.budget_category
  ), open_orders as (
    -- Open orders: what the order total holds beyond recorded spending (0560, 0858).
    select pr.project_id, pr.budget_category as category,
           sum(greatest(0, public.procurement_open_commitment(pr))) as amount,
           bool_or(pr.currency is distinct from v.currency) as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Ordered','Received','Vendor Invoiced','Paid')
     group by pr.project_id, pr.budget_category
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(greatest(0, c.amount)) filter (where g.erp or c.status = 'Approved'), 0) as amount,   -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join v on v.project_id = c.project_id, g
     where c.org_id = g.org_id and c.budget_category is not null
       and c.kind = 'claim' and c.status in ('Approved','Paid')
       and not (g.erp and exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
                and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))
     group by c.project_id, c.budget_category
  ), keys as (
    select k.project_id, k.category from reserved k
    union select k.project_id, k.category from open_orders k
    union select k.project_id, k.category from claims k
  )
  select k.project_id, k.category,
         jsonb_build_object('other_used', coalesce(r.amount, 0) + coalesce(o.amount, 0) + coalesce(c.amount, 0),
                            'foreign', coalesce(r.foreign_amount, false) or coalesce(o.foreign_amount, false)
                                       or coalesce(c.foreign_amount, false))
    from keys k
    left join reserved r on r.project_id = k.project_id and r.category = k.category
    left join open_orders o on o.project_id = k.project_id and o.category = k.category
    left join claims c on c.project_id = k.project_id and c.category = k.category
  ;
end $function$;

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts_unrounded(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_fin jsonb;
  v_actual numeric;
  v_currency text;
  v_erp boolean;
begin
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') and not public.wo_cost_engineer_read(p_project_id)) then   -- mut:rr_eng_cost
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  v_fin := public.get_project_finances(p_project_id)->'actuals';
  v_actual := (v_fin->>'total')::numeric;
  v_currency := v_fin->>'currency';
  v_erp := public.org_reads_erp_ledger();

  return query
  with purchase as (
    select p.*, public.procurement_paid_pre_tax(p) as paid
      from public.procurements p
     where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(p.id)
       and exists (select 1 from public.payments x where x.org_id = v_org and x.procurement_id = p.id
                    and x.status = 'Paid' and coalesce(x.erp_docstatus, 1) <> 2 and x.erp_cancelled_at is null)
  ), linked as (
    select pay.procurement_id, pay.invoice_id, sum(pay.amount) as paid,
           bool_or(pay.amount is null or pay.amount::text in ('NaN', 'Infinity', '-Infinity')
                   or pay.currency is distinct from pr.currency) as unreadable
      from public.payments pay join purchase pr on pr.id = pay.procurement_id and pr.org_id = pay.org_id
     where pay.invoice_id is not null and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2
       and pay.erp_cancelled_at is null
     group by pay.procurement_id, pay.invoice_id
  ), bill_amounts as (
    select i.id, i.procurement_id,
           coalesce(i.work_order_id, po.work_order_id, gr.work_order_id, rq.work_order_id) as work_order_id,
           case when i.work_order_id is not null then i.discipline_id
                when po.work_order_id is not null then po.discipline_id
                when gr.work_order_id is not null then gr.discipline_id else rq.discipline_id end as discipline_id,
           i.invoice_date, i.vi_number, i.currency as bill_currency,
           case when l.unreadable or pr.paid is null
                  or i.currency is distinct from pr.currency or i.amount is null
                  or i.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                      - coalesce(i.withheld_amount, 0)) > 0
                then round(l.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                     / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                         - coalesce(i.withheld_amount, 0)), 2)
                else l.paid end as cost
      from linked l join purchase pr on pr.id = l.procurement_id
      join public.procurement_invoices i on i.id = l.invoice_id and i.procurement_id = pr.id and i.org_id = v_org
      left join public.purchase_orders po on po.id = i.po_id and po.procurement_id = pr.id and po.org_id = v_org
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.procurement_receipts x where x.org_id = v_org and x.procurement_id = pr.id and i.po_id is not null and x.po_id = i.po_id
      ) gr on true
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1 then min(x.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct x.discipline_id) = 1 then min(x.discipline_id::text)::uuid end as discipline_id
          from public.purchase_requests x where x.org_id = v_org and x.procurement_id = pr.id
      ) rq on true
  ), bill_totals as (
    select b.procurement_id, case when count(*) filter (where b.cost is null) > 0 then null else sum(b.cost) end as cost
      from bill_amounts b group by b.procurement_id
  ), remainders as (
    select pr.id, pr.paid, pr.currency, coalesce(pr.code, pr.title) as reference,
           case when pr.paid is null then null when bt.procurement_id is not null and bt.cost is null then pr.paid
                else pr.paid - coalesce(bt.cost, 0) end as cost,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.work_order_id end as work_order_id,
           case when bt.procurement_id is not null and bt.cost is null then null else docs.discipline_id end as discipline_id
      from purchase pr left join bill_totals bt on bt.procurement_id = pr.id
      left join lateral (
        select case when bool_and(d.work_order_id is not null) and count(distinct d.work_order_id) = 1 then min(d.work_order_id::text)::uuid end as work_order_id,
               case when count(distinct d.discipline_id) = 1 then min(d.discipline_id::text)::uuid end as discipline_id
          from (
            select po.work_order_id, po.discipline_id from public.purchase_orders po
             where po.org_id = v_org and po.procurement_id = pr.id
            union all
            select gr.work_order_id, gr.discipline_id from public.procurement_receipts gr
             where gr.org_id = v_org and gr.procurement_id = pr.id
            union all
            select rq.work_order_id, rq.discipline_id from public.purchase_requests rq
             where rq.org_id = v_org and rq.procurement_id = pr.id
               and not exists (select 1 from public.purchase_orders po where po.org_id = v_org and po.procurement_id = pr.id)
               and not exists (select 1 from public.procurement_receipts gr where gr.org_id = v_org and gr.procurement_id = pr.id)
          ) d
      ) docs on true
  ), rate_entries as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           v.id as setting_id, date_trunc('month', e.work_date)::date as month,
           e.quantity * case when e.kind = 'standby' then coalesce(v.standby_rate, 0) else v.work_rate end as raw_cost
      from public.equipment_settings_effective(v_org, null) v
      join public.equipment_usage_entries e on e.org_id = v_org and e.asset_id = v.asset_id
        and e.project_id = p_project_id and e.status = 'Approved' and e.archived_at is null
        and e.work_date between v.window_from and v.window_to and e.unit = v.rate_unit
     where v.basis = 'hire_rate'
       and v_currency = (select default_currency from public.organizations where id = v_org)
       and exists (select 1 from jsonb_array_elements(v_fin->'categories') c
                    where c->>'category' = v.charge_category::text and (c->>'mapped')::boolean)
  ), rate_grouped as (
    select e.*, sum(e.raw_cost) over (partition by e.setting_id, e.month) as group_raw,
           round(sum(e.raw_cost) over (partition by e.setting_id, e.month), 2) as group_total
      from rate_entries e
  ), rate_shares as (
    select e.*, case when e.raw_cost is null then null when e.group_raw > 0 then e.group_total * 100 * e.raw_cost / e.group_raw else 0 end as exact_cents
      from rate_grouped e
  ), rate_ranked as (
    select e.*, floor(e.exact_cents) as whole_cents,
           row_number() over (partition by e.setting_id, e.month order by e.exact_cents - floor(e.exact_cents) desc, e.id) as remainder_rank,
           sum(floor(e.exact_cents)) over (partition by e.setting_id, e.month) as floor_total
      from rate_shares e
  ), rate_allocated as (
    select e.*, (e.whole_cents + case when e.remainder_rank <= e.group_total * 100 - e.floor_total then 1 else 0 end) / 100 as cost
      from rate_ranked e
  ), equipment as (
    select e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit,
           case when v_currency = (select default_currency from public.organizations where id = v_org)
                then sum(e.cost) end as cost
      from rate_allocated e
     group by e.id, e.work_order_id, e.discipline_id, e.work_date, e.quantity, e.unit
  ), claim_rows as (
    -- 1263 (#2732, DD-SCWO-4): expense claims that NAME a work order. An unattributed claim adds no line and keeps its
    -- existing treatment. Approved or Paid counts at its amount; in PMO mode it is added to the project figure (it is not
    -- in the PMO-mode actual), in ledger mode only once its approval posting is pushed (so the ledger is never counted twice).
    select c.id, c.work_order_id, c.discipline_id, coalesce((select min(l.expense_date) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = c.org_id), public.native_org_date(c.org_id, c.created_at)) as on_date,
           c.claim_number, c.currency, c.amount,
           c.status in ('Approved', 'Paid') and (not v_erp or exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed')) as counted
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = p_project_id and c.kind = 'claim' and c.work_order_id is not null
  ), allocated as (
    select 'vendor_bill'::text as source, b.id as record_id, p_project_id as project_id, b.work_order_id, b.discipline_id,
           b.invoice_date as occurred_on, b.vi_number as reference, b.bill_currency as currency, b.cost,
           case when b.cost is null and b.work_order_id is not null then 'unresolved-direct'
                when b.cost is null then 'outside-basis' when b.work_order_id is null then 'unassigned' else 'counted' end::text as reason,
           null::numeric as quantity, null::text as quantity_unit
      from bill_amounts b where not v_erp
    union all
    select 'purchase_balance', r.id, p_project_id, r.work_order_id, r.discipline_id, null::date, r.reference, r.currency, r.cost,
           case when r.work_order_id is null then 'unassigned' else 'counted' end, null::numeric, null::text
      from remainders r where not v_erp and (r.cost is null or r.cost <> 0)
    union all
    select 'equipment_usage', e.id, p_project_id, e.work_order_id, e.discipline_id, e.work_date, null::text, v_currency, e.cost,
           'counted'::text, e.quantity, e.unit
      from equipment e
    union all
    select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.amount,
           'counted'::text, null::numeric, null::text
      from claim_rows k where k.counted
    union all
    select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from public.stock_issue_cost_lines(p_project_id) s
  ), allocated_sum as (
    select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis')
       and (a.source <> 'expense_claim' or v_erp   -- 3112: v_actual holds the paid claims, so they are allocated, not left over   -- mut:claims_wo_once
            or exists (select 1 from public.expense_claims pc where pc.id = a.record_id and pc.status = 'Paid'))
  )
  select x.source, x.record_id, x.project_id, x.work_order_id, x.discipline_id, x.occurred_on,
         x.reference, x.currency, x.cost::text, x.reason, x.quantity, x.quantity_unit, null::uuid from allocated x
  union all
  select 'project_actuals', p_project_id, p_project_id, null::uuid, null::uuid, null::date, null::text, v_currency,
         case when v_actual is null or a.cost is null then null else (v_actual - a.cost)::text end,
         case when v_erp then 'split-when-custom' else 'unassigned' end, null::numeric, null::text, null::uuid
    from allocated_sum a
   where v_actual is null or a.cost is null or v_actual <> a.cost
  union all
  select u.source, u.record_id, u.project_id, u.work_order_id, u.discipline_id, u.occurred_on, u.reference,
         u.currency, null::text,
         case when u.reason = 'counted' then 'outside-basis' else u.reason end,
         u.quantity, u.quantity_unit, u.person_id
    from public.work_order_cost_amounts_unpriced(p_project_id) u
   where not exists (select 1 from allocated a where a.source = u.source and a.record_id = u.record_id)
  union all
  select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency,
         null::text, 'not-posted', null::numeric, null::text, null::uuid
    from claim_rows k where not k.counted
  union all
  select 'other_revenue', md5(p_project_id::text || ':' || coalesce(w.currency, '?'))::uuid,
         p_project_id, null::uuid, null::uuid, null::date, null::text, w.currency,
         case when count(*) filter (where w.net is null or w.recovery is null
                   or w.net::text in ('NaN', 'Infinity', '-Infinity')
                   or w.recovery::text in ('NaN', 'Infinity', '-Infinity')) > 0 then null
              else sum(w.net + w.recovery)::text end,
         'other-revenue', null::numeric, null::text, null::uuid
    from public.sales_invoice_work_billed w
    join public.sales_invoices i on i.id = w.id and i.org_id = w.org_id
   where i.org_id = v_org and i.project_id = p_project_id and i.billing_kind = 'other'
     and i.status in ('Submitted', 'Unpaid', 'Paid') and coalesce(i.erp_docstatus, 1) <> 2
     and i.erp_cancelled_at is null and i.paired_erp_invoice_id is null and not w.is_down_payment
   group by w.currency;
end $function$;

CREATE OR REPLACE FUNCTION public.imprest_drawn(p_float uuid, p_month date, p_category budget_category)
 RETURNS numeric
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select coalesce(sum(case c.kind when 'claim' then c.amount
                  -- 3112: an approved claim against an advance is spending already; until it is paid the advance still shows it as out.
                  else greatest(public.expense_advance_outstanding(c.id)
                         - coalesce((select sum(s.amount) from public.expense_claims s
                                      where s.advance_id = c.id and s.status = 'Approved' and s.imprest_float_id is not null), 0), 0) end), 0)   -- mut:imprest_once
    from public.expense_claims c
   where c.imprest_float_id = p_float and c.imprest_month = p_month and c.budget_category = p_category
     and c.status in ('Approved','Paid')
$function$;

CREATE OR REPLACE FUNCTION public.extend_rental_procurement(p_id uuid, p_original uuid, p_from date, p_to date, p_items jsonb DEFAULT NULL::jsonb)
 RETURNS procurements
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare v_org uuid := public.auth_org_id(); v_o public.procurements%rowtype; v_items jsonb; v_header jsonb;
begin
  perform public.assert_not_light(); -- retained from 1480's apply-time field-account guard
  if auth.uid() is null or v_org is null or not coalesce(public.is_active_member(), false) then
    raise exception 'Procurement creation is not permitted' using errcode = '42501';
  end if;
  if p_id is null or p_original is null or p_from is null or p_to is null then
    raise exception 'PTYPE_INVALID: an extension needs the rental and a new period' using errcode = '22023';
  end if;
  select * into v_o from public.procurements where id = p_original and org_id = v_org and exists (select 1 from public.procurements_masked m where m.id = p_original);
  if not found then raise exception 'PTYPE_EXT_NOT_FOUND: the rental to extend is not available' using errcode = '23503'; end if;
  if p_items is null and public.order_receiving_line_blind(p_original) then
    raise exception 'RGO_BLIND_COPY: Enter your own request quantities; a blind receiver cannot copy ordered quantities.' using errcode='42501';
  end if;
  -- 2702: a line without a rate takes it from the original line it names; the naming key is not passed on
  if jsonb_typeof(p_items) = 'array' then
    if exists (select 1 from jsonb_array_elements(p_items) x
                where jsonb_typeof(x) = 'object' and not (x ? 'rate')
                  and not exists (select 1 from public.procurement_items i
                                   where i.id::text = x->>'original_line_id' and i.procurement_id = p_original and i.org_id = v_org)) then
      raise exception 'PTYPE_INVALID: each carried-over line needs a rate or the line it continues' using errcode = '22023';
    end if;
    select coalesce(jsonb_agg(case when jsonb_typeof(x) <> 'object' then x
                                   when x ? 'rate' then x - 'original_line_id'
                                   else (x - 'original_line_id') || jsonb_build_object('rate',
                                          (select i.rate from public.procurement_items i
                                            where i.id::text = x->>'original_line_id' and i.procurement_id = p_original and i.org_id = v_org)) end   -- mut:ext_fill_rate
                              order by o), '[]'::jsonb)
      into p_items from jsonb_array_elements(p_items) with ordinality as t(x, o);
  end if;
  v_items := coalesce(p_items, (
    select coalesce(jsonb_agg(jsonb_build_object('id', md5(p_id::text || i.id::text)::uuid, 'name', i.name,
                                                  'description', i.description, 'quantity', i.quantity, 'rate', i.rate)
                              order by i.id), '[]'::jsonb)
      from public.procurement_items i where i.procurement_id = p_original and i.org_id = v_org));
  v_header := jsonb_build_object('title', v_o.title || ' (' || p_from || ' – ' || p_to || ')', 'project_id', v_o.project_id,
      'vendor_id', v_o.vendor_id, 'budget_category', v_o.budget_category, 'is_subcontract', v_o.is_subcontract,
      'purchase_type_id', v_o.purchase_type_id, 'rental_from', p_from, 'rental_to', p_to, 'extends_procurement_id', p_original)
      || jsonb_strip_nulls(jsonb_build_object(   -- 3112: a cancelled work order or a retired discipline takes no new cost
           'work_order_id', (select w.id from public.work_orders w where w.id = v_o.work_order_id and w.org_id = v_org and w.status <> 'Cancelled'),
           'discipline_id', (select d.id from public.cost_disciplines d where d.id = v_o.discipline_id and d.org_id = v_org and d.archived_at is null)));   -- mut:rental_wo
  return public.create_procurement_with_items(p_id, v_header, v_items);
end $function$;
