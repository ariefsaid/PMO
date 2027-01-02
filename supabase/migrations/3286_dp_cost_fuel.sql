-- 3286_dp_cost_fuel.sql — daily profit: the fuel cost of a day (REQ-24 to REQ-26). dp_cost_fuel gets its body.
-- One method for each organisation, daily_profit_settings.fuel_method. No row means 'stock'.
--   stock  the posted issues, returns and work order counts of the items in fuel_item_ids, at stock cost, on the day of the document.
--          The same documents as stock_issue_cost_lines_core_set (3074), without its start date and without its ledger gate. Litres on usage
--          entries cost nothing. This is not an estimate. The fuel items of a purchase that never enters stock come with it: their share
--          of the receipt, the bill or the payment, as dp_direct_goods (3289) gives it, and that part is an estimate until the bill.
--   price  fuel_litres of approved, live usage entries times the price in force on the work date. An estimate until a live bill with a
--          fuel cover spans the day. Stock issues of fuel items cost nothing. Litres without a price add missing_count, also while the entry waits.
--          An entry that waits with a price in another currency, or on a project in one, adds foreign_count and no amount.
-- A fuel bill belongs to the project of its purchase. It is split over the covered days in proportion to the estimate, with dp_split_amount,
-- or equally when there is no estimate. Two bills on one day add up, and the estimate goes once. The currency rule is that of 3285.
-- record_count counts stock documents or usage entries with litres. hours is 0.
-- Test: supabase/tests/3286_dp_cost_fuel.test.sql. Rollback: rollback/3286_dp_cost_fuel_down.sql.
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "begin return; end" | the empty body of 3271 gives way to the real one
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
    from public.dp_live_bills(p_org, p_projects) b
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
  ),
  other as (
    select o.project_id, o.day, jsonb_object_agg(o.amount_currency, o.amount) as amounts
      from (select m.project_id, m.day, m.amount_currency, sum(m.amount) as amount
              from mine m where not m.counts and m.amount is not null group by 1, 2, 3) o group by 1, 2
  )
  select m.project_id, m.day, 'fuel'::text, coalesce(sum(m.amount) filter (where m.counts), 0), 0::numeric,
         coalesce(sum(m.amount) filter (where m.counts and m.estimate), 0), coalesce(sum(m.pending) filter (where m.counts), 0),
         (count(*) filter (where m.missing))::integer, (count(*) filter (where not m.counts and (m.amount is not null or m.pending <> 0)))::integer,
         coalesce(o.amounts, '{}'::jsonb),
         (count(*) filter (where m.record))::integer, 0::numeric, false
    from mine m left join other o on o.project_id = m.project_id and o.day = m.day group by m.project_id, m.day, o.amounts
$q$ using p_org, p_projects, v_from, v_to, v_bills, v_currency, p_from, p_to;
end $$;
