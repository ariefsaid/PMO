-- 3289_dp_cost_materials.sql — daily profit: the cost of materials from stock and of goods bought directly for a project.
-- Goods received into stock cost nothing on receipt. They cost when they are issued, at stock cost. Goods that never enter stock cost on
-- the receipt day at the order rate, as an estimate until the bill. A purchase without any receipt costs on its payment days.
-- A bill that names machine days or fuel days is not goods: the machine and fuel groups carry it.
-- Internal functions. Each filters on p_org and no client role may call it.
-- Test: supabase/tests/3288_dp_cost_variable.test.sql. Rollback: rollback/3289_dp_cost_materials_down.sql.

-- Which of these purchases bring goods straight to a project: no subcontract, no rental, none that the accounting system made, and none whose
-- goods entered stock, because the stock issues carry those. The cost and the records of a day use it.
create function public.dp_goods_purchases(p_org uuid, p_projects uuid[], p_purchases uuid[]) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
begin
  return array(
    select p.id from public.procurements p left join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p_org
     where p.org_id = p_org and p.id = any(p_purchases) and p.project_id = any(p_projects) and not p.is_subcontract and p.origin is distinct from 'erp_link'
       and not coalesce(t.is_rental, false)  -- mut:dp_goods_rental
       and not exists (select 1 from public.stock_documents d where d.org_id = p_org and d.procurement_id = p.id and d.kind = 'receive' and d.status = 'Posted'));  -- mut:dp_goods_into_stock
end $$;

-- The one rule of goods bought directly: what each of these purchases costs, by day and group. 'materials' goes into dp_cost_materials. 'fuel' is
-- the share of the fuel items, under both fuel methods. Every record of a purchase is read, so a share never depends on the period.
-- dp_direct_goods adds the rows up, and dp_lines_paid_by_purchase (3290) asks which purchases have an amount.
create function public.dp_goods_cost(p_org uuid, p_projects uuid[], p_purchases uuid[], p_from date, p_to date) returns table (procurement_id uuid, entry public.dp_cost_row)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_price boolean := coalesce((select s.fuel_method = 'price' from public.daily_profit_settings s where s.org_id = p_org), false);
  v_fuel uuid[] := coalesce((select s.fuel_item_ids from public.daily_profit_settings s where s.org_id = p_org), '{}');
  v_buys uuid[] := public.dp_goods_purchases(p_org, p_projects, p_purchases);
begin
  return query
  with bill as materialized (select * from public.dp_live_bills(p_org, null, null, v_buys)),
  receipt as materialized (
    select r.id, r.procurement_id, r.status = 'Complete' as complete, coalesce(r.receipt_date, public.org_date(p_org, r.created_at)) as day,
           exists (select 1 from public.procurement_receipt_lines l where l.receipt_id = r.id and l.org_id = p_org) as lined
      from public.procurement_receipts r
     where r.org_id = p_org and r.procurement_id = any(v_buys) and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
  ), came_by as materialized (
    select r.procurement_id, bool_or(r.lined) as lined, bool_or(r.complete) as complete, min(r.day) as first_day,
           (array_agg(r.id order by r.day desc, r.id) filter (where r.complete))[1] as last_complete from receipt r group by 1
  ), billing as materialized (
    select b.procurement_id, bool_or(not b.is_foreign) as billed, bool_or(b.is_foreign) as foreign_billed, sum(b.pre_tax) filter (where not b.is_foreign) as pre_tax,
           sum(b.payable) filter (where not b.is_foreign) as payable, coalesce(bool_and(m.invoice_id is not null) filter (where not b.is_foreign), true) as matched,
           bool_or(b.certificate_id is not null or b.has_machine_days or (b.has_fuel_days and v_price)) as elsewhere  -- mut:dp_goods_cover_method
      from bill b left join (select distinct l.invoice_id from public.procurement_bill_match_lines l where l.org_id = p_org and l.invoice_id in (select x.invoice_id from bill x)) m on m.invoice_id = b.invoice_id
     group by 1
  ), buy as materialized (
    select p.id, p.project_id, p.currency, pj.currency as project_currency, o.default_currency as org_currency,
           case when c.procurement_id is null then 'payment' when c.lined then 'lines' when c.complete then 'complete' else 'partial' end as route,  -- mut:dp_goods_route
           c.first_day, c.last_complete, coalesce(g.billed, false) as billed, coalesce(g.foreign_billed, false) as foreign_billed, coalesce(g.matched, true) as matched, g.pre_tax, g.payable
      from public.procurements p
      join public.projects pj on pj.id = p.project_id and pj.org_id = p_org
      join public.organizations o on o.id = p_org
      left join came_by c on c.procurement_id = p.id
      left join billing g on g.procurement_id = p.id
     where p.org_id = p_org and p.id = any(v_buys) and not coalesce(g.elsewhere, false)
  ), item as materialized (
    select i.id, i.procurement_id, coalesce(i.quantity, 0) as quantity, coalesce(i.rate, 0) as rate, coalesce(i.stock_item_id = any(v_fuel), false) as is_fuel
      from public.procurement_items i join buy on buy.id = i.procurement_id where i.org_id = p_org
  ), came as materialized (   -- what came, by receipt and item. Complete receipts without lines: the whole order on the last complete day
    select b.id as buy_id, r.id as receipt_id, r.day, i.id as item_id, i.rate, l.quantity from buy b join receipt r on r.procurement_id = b.id
      join public.procurement_receipt_lines l on l.receipt_id = r.id and l.org_id = p_org join item i on i.id = l.item_id where b.route = 'lines'
    union all
    select b.id, r.id, r.day, i.id, i.rate, i.quantity from buy b join receipt r on r.id = b.last_complete left join item i on i.procurement_id = b.id where b.route = 'complete'
  ), came_item as materialized (select c.item_id, sum(c.quantity) as quantity from came c where c.item_id is not null group by 1
  ), fuel_share as materialized (
    select b.id as buy_id, coalesce(sum(q.quantity * i.rate) filter (where i.is_fuel) / nullif(sum(q.quantity * i.rate), 0), case when bool_and(i.is_fuel) then 1 else 0 end, 0) as share
      from buy b left join item i on i.procurement_id = b.id left join came_item c on c.item_id = i.id
      cross join lateral (select case when b.route = 'lines' then c.quantity else i.quantity end as quantity) q group by b.id
  ), billed as materialized (   -- the billed quantity of each item, split into the part that came and the part above it. Earlier bills take the quantity first
    select m.invoice_id, m.item_id, m.quantity, i.rate, coalesce(nullif(i.rate, 0), nullif(m.rate, 0), 1) as weight_rate, b.procurement_id, b.bill_day, b.pre_tax, coalesce(a.quantity, 0) as came,
           greatest(least(coalesce(a.quantity, 0) - (sum(m.quantity) over w - m.quantity), m.quantity), 0) as within
      from buy join bill b on b.procurement_id = buy.id and not b.is_foreign join public.procurement_bill_match_lines m on m.invoice_id = b.invoice_id and m.org_id = p_org
      join item i on i.id = m.item_id left join came_item a on a.item_id = m.item_id
     where buy.matched and buy.route in ('lines', 'complete')
    window w as (partition by m.item_id order by b.bill_day, b.invoice_id)
  ), bill_part as (
    select x.invoice_id, x.procurement_id, x.pre_tax, x.day, sum(x.weight) as weight from (
      select d.invoice_id, d.procurement_id, d.pre_tax, c.day, d.within * d.weight_rate * c.quantity / d.came as weight from billed d join came c on c.item_id = d.item_id where d.came > 0
      union all select d.invoice_id, d.procurement_id, d.pre_tax, d.bill_day, (d.quantity - d.within) * d.weight_rate from billed d) x group by 1, 2, 3, 4
  ), bill_split as (
    select g.procurement_id, s.day, s.part from (select b.invoice_id, b.procurement_id, b.pre_tax, array_agg(b.day order by b.day) as days, array_agg(b.weight order by b.day) as weights from bill_part b group by 1, 2, 3) g
      cross join lateral unnest(g.days, public.dp_split_amount(g.pre_tax, g.weights)) s(day, part)
  ), open_item as materialized (   -- what came and is on no bill yet, as an estimate on its receipt days
    select c.buy_id, c.item_id, c.rate, array_agg(c.receipt_id order by c.day, c.receipt_id) as receipts, array_agg(c.day order by c.day, c.receipt_id) as days,
           array_agg(c.quantity order by c.day, c.receipt_id) as weights,
           sum(c.quantity) - coalesce(max(d.quantity), 0) as quantity
      from came c join buy on buy.id = c.buy_id left join (select x.item_id, sum(x.quantity) as quantity from billed x group by 1) d on d.item_id = c.item_id
     where c.item_id is not null and (not buy.billed or buy.matched) group by 1, 2, 3
  ), open_split as (
    select o.buy_id, s.receipt_id, s.day, s.part, o.rate from open_item o
      cross join lateral (select round(o.quantity * o.rate, 2) as amount offset 0) a
      cross join lateral unnest(o.receipts, o.days, case when cardinality(o.days) > 1 then public.dp_split_amount(a.amount, o.weights) else array[a.amount] end) s(receipt_id, day, part) where o.quantity > 0
  ), one_factor as (   -- a bill without match lines: all live bills together over all receipt days
    select d.buy_id, s.day, s.part
      from (select q.buy_id, q.pre_tax, array_agg(q.day order by q.day) as days, array_agg(q.value order by q.day) as weights
              from (select c.buy_id, b.pre_tax, c.day, coalesce(sum(c.quantity * c.rate), 0) as value from came c join buy b on b.id = c.buy_id
                     where b.billed and not b.matched and b.route in ('lines', 'complete') group by 1, 2, 3) q group by 1, 2) d
      cross join lateral unnest(d.days, coalesce(public.dp_split_amount(d.pre_tax, d.weights), public.dp_split_amount(d.pre_tax, array_fill(1::numeric, array[cardinality(d.days)])))) s(day, part)
  ), paid as (   -- a payment without the tax: the share of the bill that it names, else of all live bills. Rounded on the running total, so the parts add up
    select y.*, b.id as buy_id, coalesce(own.pre_tax, b.pre_tax) as pre_tax, coalesce(own.payable, b.payable) as payable, not b.billed and b.foreign_billed as no_basis, sum(y.amount) over w as upto
      from buy b join public.dp_live_payments(p_org, null, v_buys) y on y.procurement_id = b.id
      left join bill own on own.invoice_id = y.invoice_id and not own.is_foreign
     where b.route = 'payment'
    window w as (partition by b.id, own.invoice_id, y.currency order by y.day, y.payment_id)
  ), raw as (
    select buy_id, day, currency, case when no_basis or amount is null then 0 when payable > 0 then round(upto * pre_tax / payable, 2) - round((upto - amount) * pre_tax / payable, 2) else round(amount, 2) end as amount,
           0::numeric as estimate, (no_basis or amount is null)::integer as missing from paid
    union all select o.buy_id, o.day, b.currency, o.part, o.part, 0 from open_split o join buy b on b.id = o.buy_id
    union all select s.procurement_id, s.day, b.currency, s.part, 0, 0 from bill_split s join buy b on b.id = s.procurement_id
    union all select f.buy_id, f.day, b.currency, f.part, 0, 0 from one_factor f join buy b on b.id = f.buy_id
    -- goods that came and have no bill and no order price, and an order without items: one mark per receipt
    union all select b.id, c.day, b.currency, 0, 0, 1 from buy b join came c on c.buy_id = b.id left join open_item o on o.buy_id = b.id and o.item_id = c.item_id
               where (not b.billed and c.item_id is null) or (o.quantity > 0 and c.rate = 0) group by b.id, b.currency, c.receipt_id, c.day
    -- a receipt without lines that nothing measures: a mark that stays. With partial receipts only, the bills sit on the first one
    union all select b.id, r.day, b.currency, 0, 0, 1 from buy b join receipt r on r.procurement_id = b.id and not r.lined where b.route in ('lines', 'partial')
    union all select b.id, b.first_day, b.currency, b.pre_tax, 0, 0 from buy b where b.route = 'partial' and b.billed
    union all select x.procurement_id, coalesce(b.first_day, x.payment_day), x.currency, x.pre_tax, 0, 0 from buy b join bill x on x.procurement_id = b.id and x.is_foreign
  ), part as materialized (
    select b.id as buy_id, b.project_id, r.day, r.currency, b.project_currency, b.org_currency, r.amount, r.estimate, r.missing, f.share, round(r.amount * f.share, 2) as fuel_amount, round(r.estimate * f.share, 2) as fuel_estimate
      from raw r join buy b on b.id = r.buy_id join fuel_share f on f.buy_id = b.id where r.day between p_from and p_to
  ), entry as (
    select q.buy_id, public.dp_cost_entry(q.project_id, q.day, 'materials', q.currency, q.project_currency, q.org_currency, q.amount - q.fuel_amount, q.estimate - q.fuel_estimate, 0, case when q.share < 1 then q.missing else 0 end) as e from part q where q.share < 1
    union all
    select q.buy_id, public.dp_cost_entry(q.project_id, q.day, 'fuel', q.currency, q.project_currency, q.org_currency, q.fuel_amount, q.fuel_estimate, 0, case when q.share = 1 then q.missing else 0 end) from part q where q.share > 0
  )
  select x.buy_id, x.e from entry x;
end $$;

-- Goods bought directly, added up. The fuel share is returned only under the method 'stock', and dp_cost_fuel adds it to the stock issues of
-- fuel items. Under 'price' the litres carry it. p_fuel_only reads only the purchases with a fuel item, because no other purchase has a share of fuel.
create function public.dp_direct_goods(p_org uuid, p_projects uuid[], p_from date, p_to date, p_fuel_only boolean default false) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_price boolean := coalesce((select s.fuel_method = 'price' from public.daily_profit_settings s where s.org_id = p_org), false);
  v_fuel uuid[] := coalesce((select s.fuel_item_ids from public.daily_profit_settings s where s.org_id = p_org), '{}');
  v_near uuid[];
begin
  if p_fuel_only and cardinality(v_fuel) = 0 then return; end if;
  -- A purchase costs something only on a day of a receipt, a payment or a bill. So only the purchases with such a day in the period are read
  v_near := array(
    select r.procurement_id from public.procurements p join public.procurement_receipts r on r.procurement_id = p.id and r.org_id = p_org
     where p.org_id = p_org and p.project_id = any(p_projects) and coalesce(r.receipt_date, public.org_date(p_org, r.created_at)) between p_from and p_to
    union select y.procurement_id from public.dp_live_payments(p_org, p_projects) y where y.day between p_from and p_to
    union select i.procurement_id from public.procurements p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p_org
     where p.org_id = p_org and p.project_id = any(p_projects) and coalesce(i.invoice_date, public.org_date(p_org, i.created_at)) between p_from and p_to);
  if p_fuel_only then
    v_near := array(select distinct i.procurement_id from public.procurement_items i where i.org_id = p_org and i.procurement_id = any(v_near) and i.stock_item_id = any(v_fuel));
  end if;
  return query
  select f.* from public.dp_cost_fold(array(select g.entry from public.dp_goods_cost(p_org, p_projects, v_near, p_from, p_to) g
    where case (g.entry).group_key when 'fuel' then not v_price else not p_fuel_only end)) f;  -- mut:dp_goods_fuel_share
end $$;

-- drops: dp_cost_materials(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_cost_materials(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_price boolean := coalesce((select s.fuel_method = 'price' from public.daily_profit_settings s where s.org_id = p_org), false);
  v_fuel uuid[] := coalesce((select s.fuel_item_ids from public.daily_profit_settings s where s.org_id = p_org), '{}');
  -- the purchases whose first payment can lie in the period. Every bill of them is read
  v_buys uuid[] := array(select distinct y.procurement_id from public.dp_live_payments(p_org, p_projects) y where y.day between p_from and p_to);
begin
  return query
  with bill as materialized (select b.* from public.dp_live_bills(p_org, null, p_projects, v_buys) b where not b.is_posted_elsewhere),
  pj as (select p.id, p.currency, o.default_currency as org_currency from public.projects p join public.organizations o on o.id = p.org_id where p.org_id = p_org and p.id = any(p_projects)),
  entry as (
    -- issues and returns of the project, and counts of its work orders, at stock cost. Stock is valued in the currency of the organisation
    select public.dp_cost_entry(pj.id, d.occurred_on, 'materials', pj.org_currency, pj.currency, pj.org_currency, -sum(l.value_delta)) as e
      from public.stock_documents d
      join public.stock_ledger l on l.document_id = d.id and l.org_id = p_org and l.item_id <> all(v_fuel)  -- mut:dp_stock_fuel
      left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = p_org
      join pj on pj.id = case when d.kind = 'count' then wo.project_id else d.project_id end
     where d.org_id = p_org and d.status = 'Posted' and d.kind in ('issue', 'return', 'count') and d.occurred_on between p_from and p_to
     group by d.id, pj.id, pj.currency, pj.org_currency
    union all
    select g::public.dp_cost_row from public.dp_direct_goods(p_org, p_projects, p_from, p_to) g where g.group_key = 'materials'
    union all
    -- The one mark of a purchase that the machine or fuel group carries while nobody stated the days that it covers, with no amount: each paid
    -- bill without them on its payment day, and a rental that was paid without any bill on its first payment day
    select public.dp_cost_entry(b.project_id, b.payment_day, case when b.is_rental or b.machine_buy then 'machines_monthly' else 'fuel' end, pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from (select x.*, bool_or(x.has_machine_days) over (partition by x.procurement_id) as machine_buy, bool_or(x.has_fuel_days) over (partition by x.procurement_id) as fuel_buy,
                   bool_or(x.certificate_id is not null) over (partition by x.procurement_id) as certified from bill x) b join pj on pj.id = b.project_id
     where not b.is_subcontract and not b.certified and (b.is_rental or b.machine_buy or (b.fuel_buy and v_price)) and not b.has_machine_days and not (b.has_fuel_days and v_price)
       and b.payment_day between p_from and p_to
    union all
    select public.dp_cost_entry(p.project_id, min(y.day), 'machines_monthly', pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from public.procurements p join pj on pj.id = p.project_id join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p_org and t.is_rental
      join public.dp_live_payments(p_org, p_projects, v_buys) y on y.procurement_id = p.id
     where p.org_id = p_org and not p.is_subcontract and p.origin is distinct from 'erp_link' and not exists (select 1 from bill b where b.procurement_id = p.id)
     group by p.id, pj.currency, pj.org_currency having min(y.day) between p_from and p_to
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f;
end $$;

revoke all on function public.dp_goods_purchases(uuid, uuid[], uuid[]), public.dp_goods_cost(uuid, uuid[], uuid[], date, date), public.dp_direct_goods(uuid, uuid[], date, date, boolean) from public, anon, authenticated;
grant execute on function public.dp_goods_purchases(uuid, uuid[], uuid[]), public.dp_goods_cost(uuid, uuid[], uuid[], date, date), public.dp_direct_goods(uuid, uuid[], date, date, boolean) to service_role;
