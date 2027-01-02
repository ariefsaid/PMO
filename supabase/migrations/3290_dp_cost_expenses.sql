-- 3290_dp_cost_expenses.sql — daily profit: the cost of expense claims. An approved or paid claim costs on the expense date of each line.
-- The handover of an advance is never a cost: the claim that spends it is. A claim that waits for approval is shown apart.
-- A line can name the purchase that it paid (3280). It adds nothing when that purchase has a counted cost on any day up to today.
-- A claim whose lines do not add up to its amount is marked on the day of its approval, because the rest has no expense date.
-- Internal functions. Each filters on p_org and no client role may call it.
-- Tests: supabase/tests/3288_dp_cost_variable.test.sql and 3280_claim_line_purchase.test.sql. Rollback: rollback/3290_dp_cost_expenses_down.sql.

-- Which of these purchases have a counted cost on a day up to p_until. A purchase has its cost from
--   goods        the first day with an amount in the goods rule (3289)
--   fuel items   under a price per litre from the receipt, the payment or the bill, because the litres cost money
--   a bill       that names days of fuel from the first of them, and of a machine from the first on which a project carries the machine
--   subcontract  the first day on which validated work of its vendor on its project costs money (3288)
--   certificate  the first day of the work of a live bill, or without work the payment day of that bill
--   other bills  of a subcontract the payment day. Beside work of the vendor such a bill adds no amount, and the work is the cost
--   stock        the posted stock receipt. The issue costs the project, and nobody can tell which purchase an issued item came from
-- Only an amount in the currency of the organisation, on a project in that currency, counts.
create function public.dp_purchases_with_cost(p_org uuid, p_purchases uuid[], p_until date) returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_currency text; v_price boolean; v_fuel uuid[];
begin
  select o.default_currency, coalesce(s.fuel_method = 'price', false), coalesce(s.fuel_item_ids, '{}') into v_currency, v_price, v_fuel
    from public.organizations o left join public.daily_profit_settings s on s.org_id = o.id where o.id = p_org;
  return query
  with buy as materialized (
    select p.id, p.project_id, p.is_subcontract, p.vendor_id,
           v_price and (select bool_and(coalesce(i.stock_item_id = any (v_fuel), false)) from public.procurement_items i where i.procurement_id = p.id and i.org_id = p_org) as litres  -- mut:dp_line_litres
      from public.procurements p join public.projects j on j.id = p.project_id and j.org_id = p_org and j.currency = v_currency where p.org_id = p_org and p.id = any (p_purchases)
  ), bill as materialized (
    select b.* from public.dp_live_bills(p_org, null, p_purchases) b where b.currency = v_currency and b.pre_tax <> 0  -- mut:dp_line_currency
  ), machine as materialized (
    select b.procurement_id, c.asset_id, c.cover_from as from_day, c.cover_to as to_day from bill b join public.dp_bill_covers c on c.invoice_id = b.invoice_id and c.org_id = p_org and c.asset_id is not null where b.has_machine_days
    union all select b.procurement_id, h.asset_id, h.period_from, h.period_to from bill b join public.hourly_rental_checks h on h.invoice_id = b.invoice_id and h.org_id = p_org where b.has_machine_days
  ), work as materialized (
    select w.project_id, w.vendor_id, min(w.work_date) filter (where w.amount <> 0) as cost_day
      from public.dp_vendor_work(p_org, array(select buy.project_id from buy where buy.is_subcontract), '-infinity', 'infinity', array(select buy.vendor_id from buy where buy.is_subcontract)) w
     where w.validated group by 1, 2
  ), placed as materialized (
    select w.certificate_id, min(w.work_date) as day from public.dp_certificate_work(p_org, array(select b.certificate_id from bill b where b.certificate_id is not null)) w group by 1
  ), carried as (
    select g.procurement_id as id from public.dp_goods_cost(p_org, array(select buy.project_id from buy), p_purchases, '-infinity', p_until) g left join buy on buy.id = g.procurement_id
     group by g.procurement_id having sum((g.entry).amount) <> 0 or bool_or(buy.litres)  -- mut:dp_line_goods
    union all
    select buy.id from buy join work w on w.project_id = buy.project_id and w.vendor_id = buy.vendor_id where buy.is_subcontract and w.cost_day <= p_until  -- mut:dp_line_work
    union all
    select b.procurement_id from bill b join buy on buy.id = b.procurement_id left join placed on placed.certificate_id = b.certificate_id
     where least(case when b.has_fuel_days then (select min(k.cover_from) from public.dp_bill_covers k where k.invoice_id = b.invoice_id and k.org_id = p_org and k.group_key = 'fuel') end,
                 case when b.is_posted_elsewhere then null when b.certificate_id is not null then coalesce(placed.day, b.payment_day) when b.has_machine_days or b.has_fuel_days then null
                      when buy.is_subcontract then case when b.is_foreign or not exists (select 1 from work w where w.project_id = buy.project_id and w.vendor_id = buy.vendor_id) then b.payment_day end  -- mut:dp_line_beside_work
                      when buy.litres then b.bill_day end) <= p_until  -- mut:dp_line_bill_day
    union all
    select m.procurement_id from machine m join public.dp_machine_days(p_org, array(select x.asset_id from machine x), (select min(x.from_day) from machine x), p_until) d on d.asset_id = m.asset_id and d.day between m.from_day and m.to_day
      join public.projects j on j.org_id = p_org and j.currency = v_currency and (j.id = d.home_project_id or j.id in (select e.project_id from public.equipment_usage_entries e  -- mut:dp_line_rental_place
        where e.org_id = p_org and e.asset_id = d.asset_id and e.work_date = d.day and e.status = 'Approved' and e.archived_at is null and e.quantity > 0))
    union all
    select d.procurement_id from public.stock_documents d where d.org_id = p_org and d.procurement_id = any (p_purchases) and d.kind = 'receive' and d.status = 'Posted' and d.occurred_on <= p_until  -- mut:dp_line_stock
  )
  select distinct c.id from carried c;
end $$;
comment on function public.dp_purchases_with_cost(uuid, uuid[], date) is 'Which of these purchases have a counted cost in daily profit on a day up to the given day.';

-- The claim lines of these projects and days whose purchase carries the spending up to today, also while the claim waits.
create function public.dp_lines_paid_by_purchase(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof uuid
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_lines uuid[]; v_buys uuid[];
begin
  select array_agg(l.id), array_agg(distinct l.procurement_id) into v_lines, v_buys from public.expense_claims c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org
     join public.procurements b on b.id = l.procurement_id and b.org_id = p_org and b.project_id = c.project_id   -- mut:dp_line_project: a purchase of another project carries no cost here
   where c.org_id = p_org and c.project_id = any (p_projects) and c.kind = 'claim' and c.status in ('Approved', 'Paid', 'Submitted') and l.expense_date between p_from and p_to;
  if v_lines is null then return; end if;
  return query
  select l.id from public.expense_claim_lines l
   where l.id = any (v_lines) and l.procurement_id in (select b from public.dp_purchases_with_cost(p_org, v_buys, public.org_today(p_org)) b);
end $$;
comment on function public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) is 'The claim lines that add nothing to daily profit, because the purchase that they name has a counted cost on any day up to today.';
revoke all on function public.dp_purchases_with_cost(uuid, uuid[], date), public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_purchases_with_cost(uuid, uuid[], date), public.dp_lines_paid_by_purchase(uuid, uuid[], date, date) to service_role;

-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with claim as (
    select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, p.currency as project_currency, o.default_currency as org_currency,
           public.org_date(p_org, coalesce(c.approved_at, c.created_at)) as approved_on
      from public.expense_claims c join public.projects p on p.id = c.project_id and p.org_id = p_org join public.organizations o on o.id = p_org
     where c.org_id = p_org and c.project_id = any(p_projects) and c.kind = 'claim' and c.status in ('Approved', 'Paid', 'Submitted')  -- mut:dp_expense_advance
  ), entry as (
    select public.dp_cost_entry(c.project_id, l.expense_date, 'expenses', c.currency, c.project_currency, c.org_currency,
             case when c.counts then l.amount else 0 end, 0, case when c.counts then 0 else l.amount end) as e
      from claim c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org where l.expense_date between p_from and p_to
       and l.id <> all (array(select public.dp_lines_paid_by_purchase(p_org, p_projects, p_from, p_to)))  -- mut:dp_line_linked
    union all
    select public.dp_cost_entry(c.project_id, c.approved_on, 'expenses', c.currency, c.project_currency, c.org_currency, p_missing => 1)
      from claim c where c.counts and c.approved_on between p_from and p_to
       and c.amount is distinct from (select coalesce(sum(l.amount), 0) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = p_org)
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f;
end $$;
