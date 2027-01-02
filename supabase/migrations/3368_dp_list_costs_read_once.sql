-- 3368_dp_list_costs_read_once.sql — daily profit: the costs of bills, stock, machines, fuel and claims read their rows once. No figure, no right and no
-- caller changes. The project list asks these functions for every project and day of the period.
--   dp_placed_work       (new)  the work of vendor crews with the certificates that cover it. dp_cost_subcontract read the vendor lines once for the period and once for
--                        the certificates. Now it reads them once, and dp_certificate_work (3288) keeps the rule of a certificate from the same place.
--   dp_currency_sum      (new)  adds up amounts by currency. dp_cost_fold, dp_cost_fuel and dp_cost_machines read all their rows a second time for the amounts in
--                        another currency. Now they collect them while they add up the rest.
--   dp_cost_subcontract  (3288) reads the bills and payments of its own purchases, and not those of goods. A day outside the period builds no row.
--   dp_goods_cost        (3289) reads the receipt lines once, and works out a share of fuel only for a purchase with a fuel item. The purchases are a set in the plan,
--                        because the planner weighs each value of a long list.
--   dp_cost_materials    (3289) reads the bills of the purchases that can get a mark, and not those of goods a second time.
--   dp_cost_machines     (3285) a machine with one place on a day needs no list of places. The hours of a day are added up once.
--   dp_cost_expenses     (3290) asks the local day of an approval only for a claim whose lines do not add up.
-- Both new functions are internal: no client role may call them. No index and no table is added.
-- Test: supabase/tests/3368_daily_profit_list_costs.test.sql. Rollback: rollback/3368_dp_list_costs_read_once_down.sql.
-- drops: dp_cost_fold(public.dp_cost_row[]) | "with r as (select * from unnest(p_rows) where amount <> 0 or estimate_amount <> 0 or pending_amount <> 0 or missing_count <> 0 or foreign_count <> 0)," | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "f as (select s.project_id, s.work_date, s.group_key, jsonb_object_agg(s.cur, s.total) as amounts" | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "from (select r.project_id, r.work_date, r.group_key, e.key as cur, sum(e.value::numeric) as total" | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "from r cross join lateral jsonb_each_text(r.foreign_amounts) e where r.foreign_amounts <> '{}'::jsonb group by 1, 2, 3, 4) s group by 1, 2, 3)" | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "sum(r.missing_count)::integer, sum(r.foreign_count)::integer, coalesce(f.amounts, '{}'::jsonb), sum(r.record_count)::integer, sum(r.hours), bool_or(r.failed)" | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "from r left join f on f.project_id = r.project_id and f.work_date = r.work_date and f.group_key = r.group_key" | the same sums in one pass
-- drops: dp_cost_fold(public.dp_cost_row[]) | "group by r.project_id, r.work_date, r.group_key, f.amounts" | the same sums in one pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | ")," | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "other as (" | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "select o.project_id, o.day, jsonb_object_agg(o.amount_currency, o.amount) as amounts" | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "from (select m.project_id, m.day, m.amount_currency, sum(m.amount) as amount" | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "from mine m where not m.counts and m.amount is not null group by 1, 2, 3) o group by 1, 2" | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "coalesce(o.amounts, '{}'::jsonb)," | the other currencies are collected in the same pass
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "from mine m left join other o on o.project_id = m.project_id and o.day = m.day group by m.project_id, m.day, o.amounts" | the other currencies are collected in the same pass
-- drops: dp_certificate_work(uuid,uuid[]) | "declare v_projects uuid[]; v_from date; v_to date; v_vendors uuid[]; v_orders uuid[];" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "select array_agg(distinct s.project_id), min(s.period_start), max(s.period_end), array_agg(distinct s.vendor_company_id), array_agg(distinct s.work_order_id)" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "into v_projects, v_from, v_to, v_vendors, v_orders from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates);" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "if v_projects is null then return; end if;" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "return query" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "with c as (" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "select s.*, exists (select 1 from public.subcontract_certificate_claims k where k.certificate_id = s.id and k.org_id = p_org) as claimed" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates)" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "), b as (" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "select c.*, case when c.claimed then c.id else min(c.id::text) over (partition by c.claimed, c.vendor_company_id, c.work_order_id, c.period_start)::uuid end as batch from c" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "), w as materialized (" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "select * from public.dp_vendor_work(p_org, v_projects, v_from, v_to, v_vendors, v_orders) v where v.validated" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | ")" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "select b.id, b.batch, w.line_id, w.work_date, w.amount" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "from b join w on w.project_id = b.project_id and w.work_order_id = b.work_order_id and w.vendor_id = b.vendor_company_id and w.work_date between b.period_start and b.period_end" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "left join public.subcontract_certificate_claims k on k.org_id = p_org and k.work_order_id = w.work_order_id and k.work_date = w.work_date" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "and k.work_order_line_id = w.work_order_line_id and k.crew_id = w.crew_id" | the same rule, in dp_placed_work
-- drops: dp_certificate_work(uuid,uuid[]) | "where case when b.claimed then k.certificate_id = b.id else k.id is null end;" | the same rule, in dp_placed_work
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "select y.procurement_id from public.dp_live_payments(p_org, p_projects) y where y.day between p_from and p_to" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "), work as materialized (" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "select * from public.dp_certificate_work($1, (select array_agg(distinct b.certificate_id) from bill b where b.certificate_id is not null))" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "), line as materialized (" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "select * from public.dp_vendor_work($1, $2, $4, $5)" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "from (select distinct w.batch_id, b.invoice_id, b.project_id, b.currency, b.pre_tax from bill b join work w on w.certificate_id = b.certificate_id where not b.is_foreign) s" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "from line l where l.amount is null or l.line_id not in (select w.line_id from work w join batch on batch.batch_id = w.batch_id) group by 1, 2) d" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "cross join lateral unnest(d.days, coalesce(public.dp_split_amount(t.total, d.weights), public.dp_split_amount(t.total, array_fill(1::numeric, array[cardinality(d.days)])))) s(day, part)" | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "select public.dp_cost_entry(b.project_id, coalesce((select min(w.work_date) from work w where w.certificate_id = b.certificate_id), b.payment_day), 'subcontractors', b.currency, pj.currency, pj.org_currency," | the same lines, bills and payments, read once
-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "where not b.has_machine_days and not b.has_fuel_days and (b.is_foreign or b.certificate_id is null or not exists (select 1 from work w where w.certificate_id = b.certificate_id))" | the same lines, bills and payments, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "with bill as materialized (select * from public.dp_live_bills($1, null, $2))," | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "exists (select 1 from public.procurement_receipt_lines l where l.receipt_id = r.id and l.org_id = $1) as lined" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "where r.org_id = $1 and r.procurement_id = any($2) and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "where p.org_id = $1 and p.id = any($2) and not coalesce(g.elsewhere, false)" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "join public.procurement_receipt_lines l on l.receipt_id = r.id and l.org_id = $1 join item i on i.id = l.item_id where b.route = 'lines'" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "cross join lateral (select case when b.route = 'lines' then c.quantity else i.quantity end as quantity) q group by b.id" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "select b.id as buy_id, b.project_id, r.day, r.currency, b.project_currency, b.org_currency, r.amount, r.estimate, r.missing, f.share, round(r.amount * f.share, 2) as fuel_amount, round(r.estimate * f.share, 2) as fuel_estimate" | the same records, read once
-- drops: dp_goods_cost(uuid,uuid[],uuid[],date,date) | "from raw r join buy b on b.id = r.buy_id join fuel_share f on f.buy_id = b.id where r.day between $4 and $5" | the same records, read once
-- drops: dp_cost_materials(uuid,uuid[],date,date) | "v_buys uuid[] := array(select distinct y.procurement_id from public.dp_live_payments(p_org, p_projects) y where y.day between p_from and p_to);" | only the purchases that can get a mark
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "select u.asset_id, u.day, array_agg(u.project_id order by u.project_id) as projects, array_agg(u.hours order by u.project_id) as hours" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "select d.*, w.projects, w.hours, case d.basis when 'month' then m.day_cost when 'day' then d.rate end as day_cost" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "select d.asset_id, d.day, d.rented, d.basis, d.currency, d.projects is null as unused, s.project_id, coalesce(s.hours, 0) as hours," | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "case when d.projects is null then 1 else s.hours / sum(s.hours) over (partition by d.asset_id, d.day) end as share," | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "case d.basis when 'month' then case when d.is_working then coalesce(x.parts[s.i], d.day_cost) end" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "when 'day' then case when d.projects is not null then coalesce(x.parts[s.i], d.day_cost) end" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "when 'hour' then case when d.projects is not null then round(d.rate * s.hours, 2) end end as cost," | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "d.basis is null and (d.projects is not null or (d.is_working and s.project_id is not null)) as missing" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from costed d" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "cross join lateral (select u.project_id, u.hours, u.i::integer as i from unnest(d.projects, d.hours) with ordinality u(project_id, hours, i)" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "union all select d.home_project_id, null, null where d.projects is null) s" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from place p left join bill_day b on b.asset_id = p.asset_id and b.day = p.day" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "select l.*, coalesce(l.currency, $7) = $7 and j.currency = $7 as counts, coalesce(l.currency, $7) as amount_currency" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from line l join public.projects j on j.id = l.project_id and j.org_id = $1" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "where l.project_id = any ($8) and l.day between $9 and $10" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "other as (" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "select o.project_id, o.day, o.group_key, jsonb_object_agg(o.amount_currency, o.amount) as amounts" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from (select m.project_id, m.day, m.group_key, m.amount_currency, sum(m.amount) as amount" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from mine m where not m.counts and m.amount is not null group by 1, 2, 3, 4) o group by 1, 2, 3" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "coalesce(o.amounts, '{}'::jsonb), count(distinct m.asset_id)::integer, sum(m.hours), false" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "from mine m left join other o on o.project_id = m.project_id and o.day = m.day and o.group_key = m.group_key" | the same places and sums, in one pass
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "group by m.project_id, m.day, m.group_key, o.amounts" | the same places and sums, in one pass
-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, coalesce(c.approved_at, c.created_at) as approved_at, p.currency as project_currency, o.default_currency as org_currency," | the local day is asked last
-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "public.org_date(p_org, coalesce(c.approved_at, c.created_at)) as approved_on" | the local day is asked last
-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "from claim c where c.counts and c.approved_on between p_from and p_to" | the local day is asked last

-- Amounts by currency, added up: the parts are objects such as {"USD": 12.50}. No part gives an empty object. A cost function collects the parts while it adds
-- up its rows, so that it does not read all its rows a second time for the few in another currency.
create function public.dp_currency_sum(p_parts jsonb[]) returns jsonb
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(jsonb_object_agg(s.currency, s.amount), '{}'::jsonb)
    from (select e.key as currency, sum(e.value::numeric) as amount from unnest(p_parts) p(part) cross join lateral jsonb_each_text(p.part) e group by 1) s
$$;

create or replace function public.dp_cost_fold(p_rows public.dp_cost_row[]) returns setof public.dp_cost_row
  language sql immutable set search_path = public, pg_temp as $$
  select r.project_id, r.work_date, r.group_key, sum(r.amount), sum(r.unused_amount), sum(r.estimate_amount), sum(r.pending_amount),
         sum(r.missing_count)::integer, sum(r.foreign_count)::integer,
         case when bool_or(r.foreign_amounts <> '{}'::jsonb) then public.dp_currency_sum(array_agg(r.foreign_amounts) filter (where r.foreign_amounts <> '{}'::jsonb)) else '{}'::jsonb end,
         sum(r.record_count)::integer, sum(r.hours), bool_or(r.failed)
    from unnest(p_rows) r where r.amount <> 0 or r.estimate_amount <> 0 or r.pending_amount <> 0 or r.missing_count <> 0 or r.foreign_count <> 0
   group by r.project_id, r.work_date, r.group_key
$$;

create or replace function public.dp_cost_fuel(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_currency text; v_method text; v_items uuid[]; v_bills uuid[]; v_from date; v_to date;
begin
  select o.default_currency, coalesce(s.fuel_method, 'stock'), coalesce(s.fuel_item_ids, '{}') into v_currency, v_method, v_items
    from public.organizations o left join public.daily_profit_settings s on s.org_id = o.id where o.id = p_org;

  if v_method = 'stock' then
    return query
    select f.* from public.dp_cost_fold(array(
      select row(j.id, d.occurred_on, 'fuel'::text, case when j.currency = v_currency then -sum(l.value_delta) else 0 end, 0, 0, 0, 0,
                 case when j.currency = v_currency then 0 else count(distinct d.id)::integer end,
                 case when j.currency = v_currency then '{}'::jsonb else jsonb_build_object(v_currency, -sum(l.value_delta)) end,
                 count(distinct d.id)::integer, 0, false)::public.dp_cost_row
        from public.stock_documents d
        join public.stock_ledger l on l.document_id = d.id and l.org_id = p_org and l.item_id = any (v_items)  -- mut:dp_fuel_items
        left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = p_org
        join public.projects j on j.org_id = p_org and j.id = any (p_projects)
         and j.id = case when d.kind in ('issue', 'return') then d.project_id when d.kind = 'count' then wo.project_id end
       where d.org_id = p_org and d.status = 'Posted' and d.occurred_on between p_from and p_to
       group by j.id, j.currency, d.occurred_on
      union all
      -- fuel that a purchase brought straight to the project (3289). Goods leave the same share out
      select g::public.dp_cost_row from public.dp_direct_goods(p_org, p_projects, p_from, p_to, true) g where g.group_key = 'fuel'            -- mut:dp_fuel_direct
    )) f;
    return;
  end if;

  select coalesce(array_agg(b.invoice_id), '{}'), least(p_from, min(c.cover_from)), greatest(p_to, max(c.cover_to)) into v_bills, v_from, v_to
    from public.dp_live_bills(p_org, p_projects, null, array(     -- only the bills that state fuel days in the period
           select x.invoice_id from public.dp_bill_covers x where x.org_id = p_org and x.group_key = 'fuel' and x.cover_from <= p_to and x.cover_to >= p_from)) b  -- mut:dp_fuel_bills
    join public.dp_bill_covers c on c.invoice_id = b.invoice_id and c.org_id = p_org and c.group_key = 'fuel' and c.cover_from <= p_to and c.cover_to >= p_from
   where b.has_fuel_days;

  -- $1 p_org, $2 p_projects, $3 v_from, $4 v_to, $5 v_bills, $6 v_currency, $7 p_from, $8 p_to
  return query execute $q$
  with price as materialized (
    select f.starts_on, lead(f.starts_on) over (order by f.starts_on) as next_start, f.price_per_litre, f.currency
      from public.fuel_prices f where f.org_id = $1 and f.archived_at is null
  ),
  burn as materialized (
    select e.project_id, e.work_date as day, e.status = 'Approved' as approved, f.currency, round(e.fuel_litres * f.price_per_litre, 2) as amount
      from public.equipment_usage_entries e
      left join price f on e.work_date >= f.starts_on and (f.next_start is null or e.work_date < f.next_start)
     where e.org_id = $1 and e.project_id = any ($2) and e.work_date between $3 and $4
       and e.status in ('Approved', 'Submitted') and e.archived_at is null and e.fuel_litres > 0
  ),
  bill as materialized (
    select l.invoice_id, l.currency, l.pre_tax, l.project_id, c.cover_from, c.cover_to
      from public.dp_live_bills($1, $2, null, $5) l
      join public.dp_bill_covers c on c.invoice_id = l.invoice_id and c.org_id = $1 and c.group_key = 'fuel'
  ),
  estimate as (select b.project_id, b.day, sum(b.amount) as amount from burn b where b.approved group by 1, 2),
  covered as materialized (
    select b.invoice_id, b.project_id, b.currency, b.pre_tax, g.d::date as day, coalesce(e.amount, 0) as estimate,
           sum(coalesce(e.amount, 0)) over (partition by b.invoice_id) as bill_estimate
      from bill b
      cross join lateral generate_series(b.cover_from::timestamp, b.cover_to::timestamp, interval '1 day') g(d)
      left join estimate e on e.project_id = b.project_id and e.day = g.d::date
  ),
  split as (
    select c.invoice_id, c.project_id, c.currency, array_agg(c.day order by c.day) as days,
           public.dp_split_amount(c.pre_tax, array_agg(case when c.bill_estimate > 0 then c.estimate else 1 end order by c.day)) as parts  -- mut:dp_fuel_weight
      from covered c group by c.invoice_id, c.project_id, c.currency, c.pre_tax
  ),
  bill_day as (select c.project_id, c.day, bool_or(c.currency = $6) as own_currency from covered c group by 1, 2),
  line as (
    select b.project_id, b.day, case when b.approved and not r.replaced then b.amount end as amount, b.currency, true as estimate,
           case when not b.approved and not r.replaced then b.amount else 0 end as pending,
           not r.replaced and b.amount is null as missing, b.approved as record
      from burn b left join bill_day v on v.project_id = b.project_id and v.day = b.day
      cross join lateral (select v.day is not null and (v.own_currency or b.currency is distinct from $6) as replaced) r
    union all
    select s.project_id, u.day, u.part, s.currency, false, 0, false, false
      from split s cross join lateral unnest(s.days, s.parts) u(day, part) where u.part <> 0
  ),
  mine as (
    select l.*, coalesce(l.currency, $6) = $6 and j.currency = $6 as counts, coalesce(l.currency, $6) as amount_currency
      from line l join public.projects j on j.id = l.project_id and j.org_id = $1 where l.day between $7 and $8
  )
  select m.project_id, m.day, 'fuel'::text, coalesce(sum(m.amount) filter (where m.counts), 0), 0::numeric,
         coalesce(sum(m.amount) filter (where m.counts and m.estimate), 0), coalesce(sum(m.pending) filter (where m.counts), 0),
         (count(*) filter (where m.missing))::integer, (count(*) filter (where not m.counts and (m.amount is not null or m.pending <> 0)))::integer,
         case when bool_or(not m.counts and m.amount is not null) then public.dp_currency_sum(array_agg(jsonb_build_object(m.amount_currency, m.amount)) filter (where not m.counts and m.amount is not null)) else '{}'::jsonb end,
         (count(*) filter (where m.record))::integer, 0::numeric, false
    from mine m group by m.project_id, m.day
$q$ using p_org, p_projects, v_from, v_to, v_bills, v_currency, p_from, p_to;
end $$;

-- The work of vendor crews with the certificates that cover it, read once. A line of the asked projects and days always comes back, with
-- certificate_id null when no certificate covers it, and once for each certificate that does. Work that a certificate covers comes back on every day
-- of that certificate. p_projects null: only the work of the certificates, of their vendors and on their orders.
-- A certificate names its work in its claims. A certificate without claims covers the work of its vendor on its work order in its period that no
-- other certificate claims. Certificates that cover the same work share one batch.
-- It is stable without settings, so that it becomes a part of the query that calls it. So a caller gives variables, as for dp_live_payments (3285).
create function public.dp_placed_work(p_org uuid, p_projects uuid[], p_from date, p_to date, p_certificates uuid[])
  returns table (certificate_id uuid, batch_id uuid, line_id uuid, project_id uuid, work_date date, vendor_id uuid, validated boolean, amount numeric)
  language sql stable as $$
  with c as (
    select s.id, s.project_id, s.work_order_id, s.vendor_company_id, s.period_start, s.period_end,
           exists (select 1 from public.subcontract_certificate_claims k where k.certificate_id = s.id and k.org_id = p_org) as claimed
      from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates)
  ), b as materialized (
    select c.*, case when c.claimed then c.id else min(c.id::text) over (partition by c.claimed, c.vendor_company_id, c.work_order_id, c.period_start)::uuid end as batch from c
  ), claim as materialized (
    select k.certificate_id, k.id, k.work_order_id, k.work_date, k.work_order_line_id, k.crew_id from public.subcontract_certificate_claims k
     where k.org_id = p_org and k.work_order_id in (select b.work_order_id from b)
  ), reach as materialized (   -- the projects, days, vendors and orders to read
    select array_cat(p_projects, array_agg(distinct b.project_id)) as projects, least(p_from, min(b.period_start)) as from_day, greatest(p_to, max(b.period_end)) as to_day,
           case when p_projects is null then array_agg(distinct b.vendor_company_id) end as vendors, case when p_projects is null then array_agg(distinct b.work_order_id) end as orders from b
  )
  select b.id, b.batch, w.line_id, w.project_id, w.work_date, w.vendor_id, w.validated, w.amount
    from reach cross join lateral public.dp_vendor_work(p_org, reach.projects, reach.from_day, reach.to_day, reach.vendors, reach.orders) w
    left join claim k on k.work_order_id = w.work_order_id and k.work_date = w.work_date and k.work_order_line_id = w.work_order_line_id and k.crew_id = w.crew_id
    left join b on w.validated and b.project_id = w.project_id and b.work_order_id = w.work_order_id and b.vendor_company_id = w.vendor_id and w.work_date between b.period_start and b.period_end
         and case when b.claimed then k.certificate_id = b.id else k.id is null end                                        -- mut:dp_sub_claim
   where b.id is not null or (w.project_id = any(p_projects) and w.work_date between p_from and p_to)
$$;

-- The validated work that each certificate covers, for the callers that need nothing else.
create or replace function public.dp_certificate_work(p_org uuid, p_certificates uuid[])
  returns table (certificate_id uuid, batch_id uuid, line_id uuid, work_date date, amount numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  if coalesce(cardinality(p_certificates), 0) = 0 then return; end if;
  return query select w.certificate_id, w.batch_id, w.line_id, w.work_date, w.amount from public.dp_placed_work(p_org, null, null, null, p_certificates) w;
end $$;

create or replace function public.dp_cost_subcontract(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  -- the purchases that belong to this group: a subcontract, and any other with a bill that names a certificate. No other purchase adds a row here
  v_own uuid[] := array(
    select p.id from public.procurements p where p.org_id = p_org and p.project_id = any(p_projects) and p.is_subcontract
    union
    select i.procurement_id from public.procurement_invoices i join public.procurements p on p.id = i.procurement_id and p.org_id = p_org and p.project_id = any(p_projects)
     where i.org_id = p_org and i.certificate_id is not null);                                                             -- mut:dp_sub_own
  -- the purchases that can cost something in the period: one with a payment in it, and one with a certificate of a month that it touches.
  -- Every bill of such a purchase is read, so a share never depends on the period
  v_buys uuid[] := array(
    select y.procurement_id from public.dp_live_payments(p_org, p_projects, v_own) y where y.day between p_from and p_to
    union
    select s.procurement_id from public.subcontract_certificates s where s.org_id = p_org and s.project_id = any(p_projects) and s.period_start <= p_to and s.period_end >= p_from
    union
    select i.procurement_id from public.subcontract_certificates s join public.procurement_invoices i on i.certificate_id = s.id and i.org_id = p_org
     where s.org_id = p_org and s.project_id = any(p_projects) and s.period_start <= p_to and s.period_end >= p_from);
begin
  -- $1 p_org, $2 p_projects, $3 v_buys, $4 p_from, $5 p_to
  return query execute $q$
  with pj as (select p.id, p.currency, o.default_currency as org_currency from public.projects p join public.organizations o on o.id = p.org_id where p.org_id = $1 and p.id = any($2)),
  bill as materialized (
    select b.* from (select x.*, bool_or(x.certificate_id is not null) over (partition by x.procurement_id) as certified
                       from public.dp_live_bills($1, $2, $3) x where not x.is_posted_elsewhere) b
     where b.is_subcontract or b.certified
  ), placed as materialized (   -- the work of the period and the work of the certificates, read once                       -- mut:dp_sub_one_read
    select w.* from (select array_agg(distinct b.certificate_id) as ids from bill b where b.certificate_id is not null) c cross join lateral public.dp_placed_work($1, $2, $4, $5, c.ids) w
  ), work as not materialized (
    select p.certificate_id, p.batch_id, p.line_id, p.work_date, p.amount from placed p where p.certificate_id is not null
  ), paper as materialized (   -- each certificate with work, its batch and its first day
    select w.certificate_id, w.batch_id, min(w.work_date) as first_day from work w group by 1, 2
  ), line as not materialized (
    select p.* from placed p where p.project_id = any($2) and p.work_date between $4 and $5
  ), busy as materialized (   -- the vendors with validated work on a project, on any day, for the bills that no certificate places
    select distinct l.project_id, l.vendor_id from line l where l.validated
    union
    select v.project_id, v.vendor_id          -- and those of them without such work in the period
      from (select array_agg(distinct p.project_id) as projects, array_agg(distinct p.vendor_id) as vendors from public.procurements p
             where p.org_id = $1 and p.id = any($3) and p.vendor_id is not null and (p.project_id, p.vendor_id) not in (select l.project_id, l.vendor_id from line l where l.validated)
               and (p.id in (select b.procurement_id from bill b where b.certificate_id is null) or (p.is_subcontract and p.id not in (select b.procurement_id from bill b)))) u
      cross join lateral public.dp_vendor_lines($1, u.projects, '-infinity', 'infinity', u.vendors) v where v.validated
  ), batch as (   -- the live bills of one batch of work replace its estimates with one factor
    select s.batch_id, s.project_id, s.currency, sum(s.pre_tax) as total
      from (select distinct w.batch_id, b.invoice_id, b.project_id, b.currency, b.pre_tax from bill b join paper w on w.certificate_id = b.certificate_id where not b.is_foreign) s
     group by s.batch_id, s.project_id, s.currency
  ), batch_day as (
    select d.batch_id, array_agg(d.work_date order by d.work_date) as days, array_agg(d.estimate order by d.work_date) as weights
      from (select u.batch_id, u.work_date, sum(coalesce(u.amount, 0)) as estimate from (select distinct w.batch_id, w.line_id, w.work_date, w.amount from work w) u group by 1, 2) d group by 1
  ), entry as (
    -- work without a live bill: an estimate. Work without a rate: a mark, which a bill does not take away. The lines of a day are added up
    -- first, and each of them stays one record
    select case when pj.currency = pj.org_currency
                then row(d.project_id, d.work_date, 'subcontractors', d.done, 0, d.done, d.waiting, d.unpriced, 0, '{}'::jsonb, d.records, 0, false)::public.dp_cost_row
                else row(d.project_id, d.work_date, 'subcontractors', 0, 0, 0, 0, d.unpriced, d.priced,
                         case when d.done <> 0 then jsonb_build_object(pj.currency, d.done) else '{}'::jsonb end, d.records, 0, false)::public.dp_cost_row end as e
      from (select l.project_id, l.work_date, coalesce(sum(l.amount) filter (where l.validated), 0) as done, coalesce(sum(l.amount) filter (where not l.validated), 0) as waiting,
                   count(*) filter (where l.amount is null)::integer as unpriced, count(*) filter (where l.amount <> 0)::integer as priced,
                   count(*) filter (where l.amount is null or l.amount <> 0)::integer as records
              from (select x.line_id, x.project_id, x.work_date, x.validated, x.amount from line x where x.certificate_id is null
                    union all                                -- a line under two certificates is one record, and one live bill takes its estimate away
                    select distinct x.line_id, x.project_id, x.work_date, x.validated, x.amount from line x where x.certificate_id is not null
                       and (x.amount is null or (x.batch_id not in (select batch.batch_id from batch)
                            and x.line_id not in (select w.line_id from work w join batch on batch.batch_id = w.batch_id)))) l group by 1, 2) d
      join pj on pj.id = d.project_id
    union all
    select public.dp_cost_entry(t.project_id, s.day, 'subcontractors', t.currency, pj.currency, pj.org_currency, s.part)
      from batch t join batch_day d on d.batch_id = t.batch_id join pj on pj.id = t.project_id
      cross join lateral unnest(d.days, coalesce(public.dp_split_amount(t.total, d.weights), public.dp_split_amount(t.total, array_fill(1::numeric, array[cardinality(d.days)])))) s(day, part) where s.day between $4 and $5
    union all
    -- a bill without work to place it on counts on its payment day. Without a certificate beside work of the same vendor nothing says
    -- which part of the work it pays, so it is marked and adds no second amount
    select public.dp_cost_entry(b.project_id, coalesce((select w.first_day from paper w where w.certificate_id = b.certificate_id), b.payment_day), 'subcontractors', b.currency, pj.currency, pj.org_currency,
             case when h.beside_work then 0 else b.pre_tax end, 0, 0, h.beside_work::integer)
      from bill b join pj on pj.id = b.project_id
      cross join lateral (select b.certificate_id is null and not b.is_foreign and exists (select 1 from busy v where v.project_id = b.project_id and v.vendor_id = b.vendor_id) as beside_work) h
     where not b.has_machine_days and not b.has_fuel_days and (b.is_foreign or b.certificate_id is null or not exists (select 1 from paper w where w.certificate_id = b.certificate_id))
    union all
    -- paid without any bill and without work: no amount before tax is known
    select public.dp_cost_entry(p.project_id, min(y.day), 'subcontractors', pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from public.procurements p join pj on pj.id = p.project_id join public.dp_live_payments($1, $2, $3) y on y.procurement_id = p.id
     where p.org_id = $1 and p.is_subcontract and p.origin is distinct from 'erp_link' and not exists (select 1 from bill b where b.procurement_id = p.id)
       and not exists (select 1 from busy v where v.project_id = p.project_id and v.vendor_id = p.vendor_id)
     group by p.id, pj.currency, pj.org_currency
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x where (x.e).work_date between $4 and $5)) f
$q$ using p_org, p_projects, v_buys, p_from, p_to;
end $$;

create or replace function public.dp_goods_cost(p_org uuid, p_projects uuid[], p_purchases uuid[], p_from date, p_to date) returns table (procurement_id uuid, entry public.dp_cost_row)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare
  v_fuel uuid[] := coalesce((select s.fuel_item_ids from public.daily_profit_settings s where s.org_id = p_org), '{}');
  v_buys uuid[] := public.dp_goods_purchases(p_org, p_projects, p_purchases);
begin
  -- $1 p_org, $2 v_buys, $3 v_fuel, $4 p_from, $5 p_to
  return query execute $q$
  with near as materialized (select unnest($2) as id),   -- a set, because the plan weighs each value of a long list
  bill as materialized (select * from public.dp_live_bills($1, null, $2)),
  received as materialized (   -- the lines of the receipts, read once. They say how a purchase came and what came
    select l.receipt_id, l.item_id, l.quantity from public.procurement_receipts r join public.procurement_receipt_lines l on l.receipt_id = r.id and l.org_id = $1
     where r.org_id = $1 and r.procurement_id in (select near.id from near)
  ),
  receipt as materialized (
    select r.id, r.procurement_id, r.status = 'Complete' as complete, coalesce(r.receipt_date, public.org_date($1, r.created_at)) as day,
           r.id in (select l.receipt_id from received l) as lined
      from public.procurement_receipts r
     where r.org_id = $1 and r.procurement_id in (select near.id from near) and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null
  ), came_by as materialized (
    select r.procurement_id, bool_or(r.lined) as lined, bool_or(r.complete) as complete, min(r.day) as first_day,
           (array_agg(r.id order by r.day desc, r.id) filter (where r.complete))[1] as last_complete from receipt r group by 1
  ), billing as materialized (
    select b.procurement_id, bool_or(not b.is_foreign) as billed, bool_or(b.is_foreign) as foreign_billed, sum(b.pre_tax) filter (where not b.is_foreign) as pre_tax,
           sum(b.payable) filter (where not b.is_foreign) as payable, coalesce(bool_and(m.invoice_id is not null) filter (where not b.is_foreign), true) as matched,
           bool_or(b.certificate_id is not null or b.has_machine_days or b.has_fuel_days) as elsewhere
      from bill b left join (select distinct l.invoice_id from public.procurement_bill_match_lines l where l.org_id = $1 and l.invoice_id in (select x.invoice_id from bill x)) m on m.invoice_id = b.invoice_id
     group by 1
  ), buy as materialized (
    select p.id, p.project_id, p.currency, pj.currency as project_currency, o.default_currency as org_currency,
           case when c.procurement_id is null then 'payment' when c.lined then 'lines' when c.complete then 'complete' else 'partial' end as route,  -- mut:dp_goods_route
           c.first_day, c.last_complete, coalesce(g.billed, false) as billed, coalesce(g.foreign_billed, false) as foreign_billed, coalesce(g.matched, true) as matched, g.pre_tax, g.payable
      from public.procurements p
      join public.projects pj on pj.id = p.project_id and pj.org_id = $1
      join public.organizations o on o.id = $1
      left join came_by c on c.procurement_id = p.id
      left join billing g on g.procurement_id = p.id
     where p.org_id = $1 and p.id in (select near.id from near) and not coalesce(g.elsewhere, false)
  ), item as materialized (
    select i.id, i.procurement_id, coalesce(i.quantity, 0) as quantity, coalesce(i.rate, 0) as rate, coalesce(i.stock_item_id = any($3), false) as is_fuel
      from public.procurement_items i join buy on buy.id = i.procurement_id where i.org_id = $1
  ), came as materialized (   -- what came, by receipt and item. Complete receipts without lines: the whole order on the last complete day
    select b.id as buy_id, r.id as receipt_id, r.day, i.id as item_id, i.rate, l.quantity from buy b join receipt r on r.procurement_id = b.id
      join received l on l.receipt_id = r.id join item i on i.id = l.item_id where b.route = 'lines'
    union all
    select b.id, r.id, r.day, i.id, i.rate, i.quantity from buy b join receipt r on r.id = b.last_complete left join item i on i.procurement_id = b.id where b.route = 'complete'
  ), came_item as materialized (select c.item_id, sum(c.quantity) as quantity from came c where c.item_id is not null group by 1
  ), fuel_share as materialized (   -- only of a purchase with a fuel item. Any other has no share                       -- mut:dp_goods_fuel_buy
    select b.id as buy_id, coalesce(sum(q.quantity * i.rate) filter (where i.is_fuel) / nullif(sum(q.quantity * i.rate), 0), case when bool_and(i.is_fuel) then 1 else 0 end, 0) as share
      from buy b left join item i on i.procurement_id = b.id left join came_item c on c.item_id = i.id
      cross join lateral (select case when b.route = 'lines' then c.quantity else i.quantity end as quantity) q where b.id in (select f.procurement_id from item f where f.is_fuel) group by b.id
  ), billed as materialized (   -- the billed quantity of each item, split into the part that came and the part above it. Earlier bills take the quantity first
    select m.invoice_id, m.item_id, m.quantity, i.rate, coalesce(nullif(i.rate, 0), nullif(m.rate, 0), 1) as weight_rate, b.procurement_id, b.bill_day, b.pre_tax, coalesce(a.quantity, 0) as came,
           greatest(least(coalesce(a.quantity, 0) - (sum(m.quantity) over w - m.quantity), m.quantity), 0) as within
      from buy join bill b on b.procurement_id = buy.id and not b.is_foreign join public.procurement_bill_match_lines m on m.invoice_id = b.invoice_id and m.org_id = $1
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
      from buy b join public.dp_live_payments($1, null, $2) y on y.procurement_id = b.id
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
    select b.id as buy_id, b.project_id, r.day, r.currency, b.project_currency, b.org_currency, r.amount, r.estimate, r.missing, s.share, round(r.amount * s.share, 2) as fuel_amount, round(r.estimate * s.share, 2) as fuel_estimate
      from raw r join buy b on b.id = r.buy_id left join fuel_share f on f.buy_id = b.id cross join lateral (select coalesce(f.share, 0) as share) s where r.day between $4 and $5
  ), entry as (
    select q.buy_id, public.dp_cost_entry(q.project_id, q.day, 'materials', q.currency, q.project_currency, q.org_currency, q.amount - q.fuel_amount, q.estimate - q.fuel_estimate, 0, case when q.share < 1 then q.missing else 0 end) as e from part q where q.share < 1
    union all
    select q.buy_id, public.dp_cost_entry(q.project_id, q.day, 'fuel', q.currency, q.project_currency, q.org_currency, q.fuel_amount, q.fuel_estimate, 0, case when q.share = 1 then q.missing else 0 end) from part q where q.share > 0
  )
  select x.buy_id, x.e from entry x
$q$ using p_org, v_buys, v_fuel, p_from, p_to;
end $$;

create or replace function public.dp_cost_machines(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_currency text; v_day_hours numeric; v_scope uuid[]; v_bills uuid[]; v_assets uuid[]; v_from date; v_to date;
begin
  select o.default_currency, coalesce(o.equipment_working_hours, 8) into v_currency, v_day_hours from public.organizations o where o.id = p_org;

  -- the machines with a record on, or a home at, one of the projects
  select array_agg(distinct s.asset_id) into v_scope from (
    select e.asset_id from public.equipment_usage_entries e
     where e.org_id = p_org and e.project_id = any (p_projects) and e.work_date between p_from and p_to
       and e.status in ('Approved', 'Submitted') and e.archived_at is null
    union all
    select h.asset_id from (select x.asset_id, x.project_id, x.starts_on, lead(x.starts_on) over (partition by x.asset_id order by x.starts_on) as next_day
                              from public.equipment_home_projects x where x.org_id = p_org) h
     where h.project_id = any (p_projects) and h.starts_on <= p_to and (h.next_day is null or h.next_day > p_from)) s;

  -- the live bills that cover them in the period, then every machine and day of those bills
  v_bills := array(select b.invoice_id from public.dp_live_bills(p_org, null, null, array(
    select c.invoice_id from public.dp_bill_covers c
     where c.org_id = p_org and c.asset_id = any (v_scope) and c.cover_from <= p_to and c.cover_to >= p_from
    union
    select k.invoice_id from public.hourly_rental_checks k
     where k.org_id = p_org and k.asset_id = any (v_scope) and k.invoice_id is not null and k.period_from <= p_to and k.period_to >= p_from)) b where b.has_machine_days);
  select coalesce(array_agg(distinct s.asset_id), '{}'), least(p_from, min(s.from_day)), greatest(p_to, max(s.to_day)) into v_assets, v_from, v_to from (
    select a.id as asset_id, p_from as from_day, p_to as to_day from unnest(v_scope) a(id)
    union all select c.asset_id, c.cover_from, c.cover_to from public.dp_bill_covers c where c.org_id = p_org and c.invoice_id = any (v_bills) and c.asset_id is not null
    union all select k.asset_id, k.period_from, k.period_to from public.hourly_rental_checks k where k.org_id = p_org and k.invoice_id = any (v_bills)) s;

  -- $1 p_org, $2 v_bills, $3 v_day_hours, $4 v_assets, $5 v_from, $6 v_to, $7 v_currency, $8 p_projects, $9 p_from, $10 p_to
  return query execute $q$
  with bill as materialized (select b.invoice_id, b.currency, b.pre_tax from public.dp_live_bills($1, null, null, $2) b),
  used as materialized (                           -- one row per machine, day, project and status
    select e.asset_id, e.work_date as day, e.project_id, e.status = 'Approved' as approved,
           sum(case when e.unit = 'days' then e.quantity * $3 else e.quantity end) as hours
      from public.equipment_usage_entries e
     where e.org_id = $1 and e.asset_id = any ($4) and e.work_date between $5 and $6
       and e.status in ('Approved', 'Submitted') and e.archived_at is null and e.quantity > 0  -- mut:dp_zero_hours
     group by 1, 2, 3, 4
  ),
  days as materialized (select * from public.dp_machine_days($1, $4, $5, $6)),
  month_part as materialized (                     -- the part of a day is the same for each machine with the same amount
    select k.*, public.dp_month_part(k.rate, k.working_days, k.is_last, k.whole_month) as day_cost
      from (select distinct d.rate, d.working_days, d.is_last, d.whole_month from days d where d.basis = 'month') k
  ),
  worked as materialized (
    select u.asset_id, u.day, array_agg(u.project_id order by u.project_id) as projects, array_agg(u.hours order by u.project_id) as hours, sum(u.hours) as total
      from used u where u.approved group by 1, 2
  ),
  costed as materialized (                         -- each machine and day with the cost of the day
    select d.asset_id, d.day, d.rented, d.is_working, d.basis, d.rate, d.currency, d.home_project_id, w.projects, w.hours, w.total, case d.basis when 'month' then m.day_cost when 'day' then d.rate end as day_cost
      from days d
      left join worked w on w.asset_id = d.asset_id and w.day = d.day
      left join month_part m on d.basis = 'month' and m.rate = d.rate and m.working_days = d.working_days and m.is_last = d.is_last and m.whole_month = d.whole_month
  ),
  shares as materialized (                         -- many machines and days have the same cost and hours, so each split is made once
    select k.day_cost, k.hours, public.dp_split_amount(k.day_cost, k.hours) as parts
      from (select distinct c.day_cost, c.hours from costed c where cardinality(c.projects) > 1 and c.day_cost is not null) k
  ),
  seat as not materialized (                       -- each machine and day, once for each project of its records. Nearly every one has one place, which needs no list
    select d.*, coalesce(d.projects[1], d.home_project_id) as project_id, d.hours[1] as part_hours, 1 as i from costed d where d.projects is null or cardinality(d.projects) = 1
    union all
    select d.*, u.project_id, u.hours, u.i::integer from costed d cross join lateral unnest(d.projects, d.hours) with ordinality u(project_id, hours, i) where cardinality(d.projects) > 1
  ),
  -- who carries a machine on a day: the projects of its records, else its home project (null: nobody), with the cost from the term
  place as materialized (
    select d.asset_id, d.day, d.rented, d.basis, d.currency, d.projects is null as unused, d.project_id, coalesce(d.part_hours, 0) as hours,
           case when d.projects is null then 1 else d.part_hours / d.total end as share,
           case d.basis when 'month' then case when d.is_working then coalesce(x.parts[d.i], d.day_cost) end
                        when 'day' then case when d.projects is not null then coalesce(x.parts[d.i], d.day_cost) end
                        when 'hour' then case when d.projects is not null then round(d.rate * d.part_hours, 2) end end as cost,
           d.basis is null and (d.projects is not null or (d.is_working and d.project_id is not null)) as missing
      from seat d
      left join shares x on cardinality(d.projects) > 1 and x.day_cost = d.day_cost and x.hours = d.hours
  ),
  covered as materialized (                        -- each bill, machine and day once, whichever source names it
    select s.invoice_id, s.asset_id, g.d::date as day, min(s.group_key) as group_key
      from (select c.invoice_id, c.asset_id, c.cover_from as from_day, c.cover_to as to_day, c.group_key from public.dp_bill_covers c
             where c.org_id = $1 and c.invoice_id = any ($2) and c.asset_id is not null
            union all
            select k.invoice_id, k.asset_id, k.period_from, k.period_to, 'machines_day_hour' from public.hourly_rental_checks k
             where k.org_id = $1 and k.invoice_id = any ($2)) s
      cross join lateral generate_series(s.from_day::timestamp, s.to_day::timestamp, interval '1 day') g(d)
     group by 1, 2, 3  -- mut:dp_cover_once
  ),
  billed as (                                      -- the places of a bill, with their estimates and the estimate of the whole bill
    select v.invoice_id, v.group_key, p.asset_id, p.day, p.project_id, p.share, case when p.rented then coalesce(p.cost, 0) else 0 end as estimate,
           sum(case when p.rented then coalesce(p.cost, 0) else 0 end) over (partition by v.invoice_id) as bill_estimate
      from covered v join place p on p.asset_id = v.asset_id and p.day = v.day
  ),
  split as materialized (
    select b.invoice_id, array_agg(b.asset_id order by b.day, b.asset_id, b.project_id) as assets, array_agg(b.day order by b.day, b.asset_id, b.project_id) as days,
           array_agg(b.project_id order by b.day, b.asset_id, b.project_id) as projects, array_agg(b.group_key order by b.day, b.asset_id, b.project_id) as groups,
           array_agg(case when b.bill_estimate > 0 then b.estimate else b.share end order by b.day, b.asset_id, b.project_id) as weights  -- mut:dp_bill_weight
      from billed b group by 1
  ),
  part as materialized (
    select u.asset_id, u.day, u.project_id, u.group_key, l.currency, u.part
      from split s join bill l on l.invoice_id = s.invoice_id
      cross join lateral unnest(s.assets, s.days, s.projects, s.groups, public.dp_split_amount(l.pre_tax, s.weights)) u(asset_id, day, project_id, group_key, part)
  ),
  bill_day as materialized (                       -- is the estimate of this machine and day replaced
    select v.asset_id, v.day, min(v.group_key) as group_key, bool_or(l.currency = $7) as own_currency
      from covered v join bill l on l.invoice_id = v.invoice_id group by 1, 2
  ),
  cell as materialized (
    select p.*, p.rented and b.day is not null and (b.own_currency or p.currency is distinct from $7) as replaced, b.group_key as bill_group,
           case p.basis when 'month' then 'machines_monthly' when 'day' then 'machines_day_hour' when 'hour' then 'machines_day_hour' end as term_group
      from place p left join bill_day b on b.asset_id = p.asset_id and b.day = p.day where p.project_id = any ($8) and p.day between $9 and $10
  ),
  pending as (                                     -- amount null: no cost in force. A day rate waits only while no approved record of the day has charged it
    select u.asset_id, u.day, u.project_id, d.currency,
           case d.basis when 'hour' then round(d.rate * u.hours, 2)
                        when 'day' then (public.dp_split_amount(d.rate, array_agg(u.hours) over w))[row_number() over w] end as amount
      from used u join days d on d.asset_id = u.asset_id and d.day = u.day
     where not u.approved and (d.basis is null or d.basis = 'hour' or (d.basis = 'day' and not exists (select 1 from worked w where w.asset_id = u.asset_id and w.day = u.day)))
       and not exists (select 1 from bill_day b where b.asset_id = u.asset_id and b.day = u.day and d.rented and (b.own_currency or d.currency is distinct from $7))
    window w as (partition by u.asset_id, u.day order by u.project_id rows between unbounded preceding and unbounded following)
  ),
  line as (
    select c.project_id, c.day, coalesce(c.term_group, case when c.replaced then c.bill_group end, 'machines_monthly') as group_key, c.asset_id,
           case when not c.replaced then c.cost end as amount, c.currency, c.unused, c.rented as estimate, 0::numeric as pending,
           c.missing and not c.replaced as missing, c.hours
      from cell c where c.cost is not null or c.missing
    union all
    select p.project_id, p.day, coalesce(c.term_group, p.group_key), p.asset_id, p.part, p.currency,
           c.unused and coalesce(c.term_group, p.group_key) = 'machines_monthly', false, 0, false, 0
      from part p join cell c on c.asset_id = p.asset_id and c.day = p.day and c.project_id = p.project_id where p.part <> 0
    union all
    select p.project_id, p.day, 'machines_day_hour', null, null, p.currency, false, false, coalesce(p.amount, 0), p.amount is null, 0
      from pending p
  ),
  pj as materialized (select j.id, j.currency = $7 as own_currency from public.projects j where j.org_id = $1 and j.id = any ($8)),
  mine as (                                        -- only amounts in the currency of the organisation, on a project in that currency, count
    select l.*, coalesce(l.currency, $7) = $7 and j.own_currency as counts, coalesce(l.currency, $7) as amount_currency
      from line l join pj j on j.id = l.project_id
     where l.day between $9 and $10
  )
  select m.project_id, m.day, m.group_key,
         coalesce(sum(m.amount) filter (where m.counts), 0),
         coalesce(sum(m.amount) filter (where m.counts and m.unused and m.group_key = 'machines_monthly'), 0),
         coalesce(sum(m.amount) filter (where m.counts and m.estimate), 0),
         coalesce(sum(m.pending) filter (where m.counts), 0),
         (count(*) filter (where m.missing))::integer,
         (count(distinct m.asset_id) filter (where not m.counts and m.amount is not null) + count(*) filter (where not m.counts and m.pending <> 0))::integer,
         case when bool_or(not m.counts and m.amount is not null) then public.dp_currency_sum(array_agg(jsonb_build_object(m.amount_currency, m.amount)) filter (where not m.counts and m.amount is not null)) else '{}'::jsonb end, count(distinct m.asset_id)::integer, sum(m.hours), false
    from mine m group by m.project_id, m.day, m.group_key
$q$ using p_org, v_bills, v_day_hours, v_assets, v_from, v_to, v_currency, p_projects, p_from, p_to;
end $$;

create or replace function public.dp_cost_materials(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  v_price boolean := coalesce((select s.fuel_method = 'price' from public.daily_profit_settings s where s.org_id = p_org), false);
  v_fuel uuid[] := coalesce((select s.fuel_item_ids from public.daily_profit_settings s where s.org_id = p_org), '{}');
  -- the purchases that can get a mark here: a rental, and a purchase with a bill that names days. Goods get none, and dp_goods_cost reads their bills
  v_marked uuid[] := array(
    select p.id from public.procurements p join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p_org and t.is_rental
     where p.org_id = p_org and p.project_id = any(p_projects)
    union
    select i.procurement_id from public.procurement_invoices i
     where i.org_id = p_org and i.id in (select c.invoice_id from public.dp_bill_covers c where c.org_id = p_org
                                         union all select h.invoice_id from public.hourly_rental_checks h where h.org_id = p_org and h.invoice_id is not null));  -- mut:dp_mark_buys
  -- and of those, the purchases whose first payment can lie in the period. Every bill of them is read
  v_buys uuid[] := array(select distinct y.procurement_id from public.dp_live_payments(p_org, p_projects, v_marked) y where y.day between p_from and p_to);
begin
  -- $1 p_org, $2 p_projects, $3 v_buys, $4 v_fuel, $5 p_from, $6 p_to, $7 v_price
  return query execute $q$
  with bill as materialized (select b.* from public.dp_live_bills($1, $2, $3) b where not b.is_posted_elsewhere),
  pj as (select p.id, p.currency, o.default_currency as org_currency from public.projects p join public.organizations o on o.id = p.org_id where p.org_id = $1 and p.id = any($2)),
  entry as (
    -- issues and returns of the project, and counts of its work orders, at stock cost. Stock is valued in the currency of the organisation
    select public.dp_cost_entry(pj.id, d.occurred_on, 'materials', pj.org_currency, pj.currency, pj.org_currency, -sum(l.value_delta)) as e
      from public.stock_documents d
      join public.stock_ledger l on l.document_id = d.id and l.org_id = $1 and l.item_id <> all($4)  -- mut:dp_stock_fuel
      left join public.work_orders wo on wo.id = d.work_order_id and wo.org_id = $1
      join pj on pj.id = case when d.kind = 'count' then wo.project_id else d.project_id end
     where d.org_id = $1 and d.status = 'Posted' and d.kind in ('issue', 'return', 'count') and d.occurred_on between $5 and $6
     group by d.id, pj.id, pj.currency, pj.org_currency
    union all
    select g::public.dp_cost_row from public.dp_direct_goods($1, $2, $5, $6) g where g.group_key = 'materials'
    union all
    -- The one mark of a purchase that the machine or fuel group carries while nobody stated the days that it covers, with no amount: each paid
    -- bill without them on its payment day, and a rental that was paid without any bill on its first payment day
    select public.dp_cost_entry(b.project_id, b.payment_day, case when b.is_rental or b.machine_buy then 'machines_monthly' else 'fuel' end, pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from (select x.*, bool_or(x.has_machine_days) over (partition by x.procurement_id) as machine_buy, bool_or(x.has_fuel_days) over (partition by x.procurement_id) as fuel_buy,
                   bool_or(x.certificate_id is not null) over (partition by x.procurement_id) as certified from bill x) b join pj on pj.id = b.project_id
     where not b.is_subcontract and not b.certified and (b.is_rental or b.machine_buy or (b.fuel_buy and $7)) and not b.has_machine_days and not (b.has_fuel_days and $7)
       and b.payment_day between $5 and $6
    union all
    select public.dp_cost_entry(p.project_id, min(y.day), 'machines_monthly', pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from public.procurements p join pj on pj.id = p.project_id join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = $1 and t.is_rental
      join public.dp_live_payments($1, $2, $3) y on y.procurement_id = p.id
     where p.org_id = $1 and not p.is_subcontract and p.origin is distinct from 'erp_link' and not exists (select 1 from bill b where b.procurement_id = p.id)
     group by p.id, pj.currency, pj.org_currency having min(y.day) between $5 and $6
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f
$q$ using p_org, p_projects, v_buys, v_fuel, p_from, p_to, v_price;
end $$;

create or replace function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with claim as not materialized (
    select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, coalesce(c.approved_at, c.created_at) as approved_at, p.currency as project_currency, o.default_currency as org_currency
      from public.expense_claims c join public.projects p on p.id = c.project_id and p.org_id = p_org join public.organizations o on o.id = p_org
     where c.org_id = p_org and c.project_id = any(p_projects) and c.kind = 'claim' and c.status in ('Approved', 'Paid', 'Submitted')  -- mut:dp_expense_advance
  ), uneven as materialized (                                                      -- the claims near the period whose lines do not add up. Only they need their local day
    select c.* from claim c where c.counts
       and c.approved_at >= p_from - 2 and c.approved_at < p_to + 3      -- no time zone moves a moment by two days
       and c.amount is distinct from (select coalesce(sum(l.amount), 0) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = p_org)
  ), entry as (
    select public.dp_cost_entry(c.project_id, l.expense_date, 'expenses', c.currency, c.project_currency, c.org_currency,
             case when c.counts then l.amount else 0 end, 0, case when c.counts then 0 else l.amount end) as e
      from claim c join public.expense_claim_lines l on l.claim_id = c.id and l.org_id = p_org where l.expense_date between p_from and p_to
       and l.id <> all (array(select public.dp_lines_paid_by_purchase(p_org, p_projects, p_from, p_to)))  -- mut:dp_line_linked
    union all
    select public.dp_cost_entry(c.project_id, c.approved_on, 'expenses', c.currency, c.project_currency, c.org_currency, p_missing => 1)
      from uneven u cross join lateral (select u.*, public.org_date(p_org, u.approved_at) as approved_on offset 0) c where c.approved_on between p_from and p_to  -- mut:dp_claim_day
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f;
end $$;

revoke all on function public.dp_placed_work(uuid, uuid[], date, date, uuid[]), public.dp_currency_sum(jsonb[]) from public, anon, authenticated;
grant execute on function public.dp_placed_work(uuid, uuid[], date, date, uuid[]), public.dp_currency_sum(jsonb[]) to service_role;
