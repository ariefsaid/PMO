-- 3285_dp_cost_machines.sql — daily profit: the machine cost of a day (REQ-06, REQ-12 to REQ-19, REQ-25, REQ-26).
-- dp_cost_machines gets its body. Three internal reads come with it, each the only place of its rule:
--   dp_live_payments the payments that count, with their day
--   dp_live_bills    the bills that count, with the amount before tax, the payment day and the days that somebody stated
--   dp_machine_days  the cost in force and the home project of each machine on each day
--
-- Where the cost comes from: a rented machine from its rental term, an owned machine from equipment_monthly_costs.
--   month  monthly amount / working days of the month, on each working day. The field records of the day split it by hours over their projects.
--          Without a record the home project carries it as unused capacity. A day without a record and without a home project costs no project.
--   day    one day of rate on a day with a field record, split by hours over the projects of that day.
--   hour   rate times the recorded hours, on the project of the record.
-- A field record is an approved, live usage entry with more than 0 hours, work or standby. A record in days becomes hours with
-- organizations.equipment_working_hours.
--
-- A rental term is an estimate until a live bill covers the machine and the day. The covered machine and days come from dp_bill_covers and
-- from hourly_rental_checks, and a day named by both counts once. Each bill is split over its machines and days in proportion to their
-- estimates, with dp_split_amount, so the parts add up to the bill. Without any estimate it is split equally over its days. Two bills on
-- one day add up, and the estimate goes once. The split always reads every day, machine and project of the bill, so the period and the
-- projects of a read never change a figure.
-- A bill in the currency of the organisation replaces every estimate. A bill in another currency replaces only an estimate that is not in
-- the currency of the organisation, and its amount goes to foreign_amounts.
-- A paid rental purchase without the days that it covers is marked with the goods that the purchase leaves out, in 3289.
--
-- A waiting record by the day or hour gives pending_amount. Without a cost in force it adds to missing_count, and in another currency, or on a
-- project in one, it adds to foreign_count and no amount. A monthly cost is charged without the record, so the record then adds nothing.
--
-- record_count counts machines: one machine counts once for each project, day and group.
-- Test: supabase/tests/3285_dp_cost_machines.test.sql. Rollback: rollback/3285_dp_cost_machines_down.sql.
-- drops: dp_cost_machines(uuid,uuid[],date,date) | "begin return; end" | the empty body of 3271 gives way to the real one

-- ── the payments and the bills that count ───────────────────────────────────────────────────────────
-- A payment that left: paid and not cancelled. One without a date counts on the local day on which it was recorded.
-- p_projects null: of every project. p_purchases null: of every purchase. It is stable without settings, so that it becomes a part of the query that
-- calls it. A subquery as an argument would stop that, so a caller gives a variable.
create function public.dp_live_payments(p_org uuid, p_projects uuid[], p_purchases uuid[] default null)
  returns table (payment_id uuid, procurement_id uuid, invoice_id uuid, number text, currency text, amount numeric, day date)
  language sql stable as $$
  select y.id, y.procurement_id, y.invoice_id, y.pay_number, y.currency, y.amount, coalesce(y.date, public.org_date(p_org, y.created_at))
    from public.payments y join public.procurements p on p.id = y.procurement_id and p.org_id = p_org
   where y.org_id = p_org and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
     and (p_projects is null or p.project_id = any (p_projects)) and (p_purchases is null or p.id = any (p_purchases))
$$;
comment on function public.dp_live_payments(uuid, uuid[], uuid[]) is 'The paid payments of purchases that are not cancelled, with their day.';

-- The one definition of a live bill: not voided, not cancelled, with an amount. Every cost function, the notices and the day read use it.
-- p_projects, p_purchases, p_invoices: null means all. is_foreign: the bill is in another currency than its purchase.
-- is_posted_elsewhere: the accounting system made the purchase, so its cost is not counted here. payment_day: the first payment of the bill,
-- or the first payment of the purchase that names no bill. has_machine_days, has_fuel_days: a person or an hourly check stated the days, and the
-- group carries the bill. One group carries a bill: the work of its certificate, else the machine, else the fuel under a price per litre.
create function public.dp_live_bills(p_org uuid, p_projects uuid[], p_purchases uuid[] default null, p_invoices uuid[] default null)
  returns table (invoice_id uuid, procurement_id uuid, project_id uuid, certificate_id uuid, vendor_id uuid, currency text, is_foreign boolean, is_rental boolean,
                 is_subcontract boolean, is_posted_elsewhere boolean, bill_day date, pre_tax numeric, payable numeric, payment_day date, has_machine_days boolean, has_fuel_days boolean)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_purchases uuid[] := p_purchases;
begin
  if p_invoices is not null then
    v_purchases := array(select i.procurement_id from public.procurement_invoices i where i.org_id = p_org and i.id = any (p_invoices));
  end if;
  -- $1 p_org, $2 p_projects, $3 v_purchases, $4 p_purchases, $5 p_invoices
  return query execute $q$
  with paid as materialized (
    select y.procurement_id, y.invoice_id, min(y.day) as day from public.dp_live_payments($1, $2, $3) y group by 1, 2
  ), covers as materialized (
    select c.invoice_id, bool_or(c.machine) as machine, bool_or(not c.machine) as fuel
      from (select x.invoice_id, x.group_key <> 'fuel' as machine from public.dp_bill_covers x where x.org_id = $1
            union all select h.invoice_id, true from public.hourly_rental_checks h where h.org_id = $1 and h.invoice_id is not null) c group by 1
  )
  select i.id, p.id, p.project_id, i.certificate_id, p.vendor_id, i.currency, i.currency is distinct from p.currency, coalesce(t.is_rental, false), p.is_subcontract,
         p.origin is not distinct from 'erp_link', coalesce(i.invoice_date, public.org_date($1, i.created_at)),
         i.amount - case when i.tax_treatment = 'inclusive' then coalesce(i.tax_amount, 0) else 0 end,                                    -- mut:dp_bill_tax
         i.amount + case when i.tax_treatment = 'inclusive' then 0 else i.tax_amount end - i.withheld_amount,
         coalesce(own.day, whole.day), i.certificate_id is null and coalesce(c.machine, false),                                              -- mut:dp_bill_one_group
         i.certificate_id is null and coalesce(c.fuel and not c.machine, false)
           and exists (select 1 from public.daily_profit_settings s where s.org_id = $1 and s.fuel_method = 'price')                     -- mut:dp_goods_cover_method
    from public.procurements p
    join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = $1
    left join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = $1
    left join paid own on own.procurement_id = p.id and own.invoice_id = i.id
    left join paid whole on whole.procurement_id = p.id and whole.invoice_id is null
    left join covers c on c.invoice_id = i.id
   where p.org_id = $1 and ($2 is null or p.project_id = any ($2)) and ($4 is null or p.id = any ($4))
     and ($5 is null or i.id = any ($5))
     and i.voided_at is null and i.erp_cancelled_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.amount is not null and i.amount <> 'NaN'::numeric
$q$ using p_org, p_projects, v_purchases, p_purchases, p_invoices;  -- mut:dp_bill_live
end $$;
comment on function public.dp_live_bills(uuid, uuid[], uuid[], uuid[]) is 'The bills that are not voided and not cancelled, with the amount before recoverable tax, the payment day and the stated days.';

-- ── the cost in force and the home project, per machine and day ─────────────────────────────────────
-- Days before the in-service date, and from the archive date of the organisation on, are left out. p_assets null means every machine.
-- whole_month: one monthly amount is in force on every working day of the calendar month, so its last working day carries the remainder.
create function public.dp_machine_days(p_org uuid, p_assets uuid[], p_from date, p_to date)
  returns table (asset_id uuid, day date, rented boolean, is_working boolean, working_days integer, is_last boolean, whole_month boolean,
                 basis text, rate numeric, currency text, home_project_id uuid)
  language sql stable security definer set search_path = public, pg_temp as $$
  with cal as materialized (
    select * from public.org_working_days(p_org, date_trunc('month', p_from::timestamp)::date,
                                          (date_trunc('month', p_to::timestamp) + interval '1 month - 1 day')::date)
  ),
  asset as materialized (
    select a.id, a.ownership = 'rented' as rented, coalesce(a.in_service_on, '-infinity'::date) as first_day,
           coalesce((a.archived_at at time zone coalesce(o.default_timezone, 'UTC'))::date, 'infinity'::date) as gone_on
      from public.equipment_assets a join public.organizations o on o.id = a.org_id
     where a.org_id = p_org and (p_assets is null or a.id = any (p_assets))
  ),
  cost as materialized (
    select t.asset_id, t.basis, t.rate, t.currency, t.rented_from as from_day, coalesce(t.rented_to, 'infinity'::date) as to_day, true as rented
      from public.equipment_rental_terms t join asset a on a.id = t.asset_id and a.rented where t.org_id = p_org
    union all
    -- a row ends at the latest on the day before the next row starts, and before the first rent of a machine that was owned until then
    select c.asset_id, 'month', c.amount, c.currency, c.starts_on,
           least(coalesce(c.ends_on, 'infinity'::date), coalesce(lead(c.starts_on) over (partition by c.asset_id order by c.starts_on) - 1, 'infinity'::date),
                 coalesce((select min(t.rented_from) from public.equipment_rental_terms t where t.asset_id = a.id and t.org_id = p_org and a.rented) - 1, 'infinity'::date)), false  -- mut:dp_owned_before_rent
      from public.equipment_monthly_costs c join asset a on a.id = c.asset_id where c.org_id = p_org and c.archived_at is null
  ),
  home as materialized (
    select h.asset_id, h.project_id, h.starts_on as from_day, lead(h.starts_on) over (partition by h.asset_id order by h.starts_on) as next_day
      from public.equipment_home_projects h join asset a on a.id = h.asset_id where h.org_id = p_org
  ),
  days as (
    select a.id as asset_id, c.day, coalesce(k.rented, a.rented) as rented, c.is_working, c.working_days_in_month, c.is_last_working_day, k.basis, k.rate, k.currency, h.project_id,
           count(*) filter (where c.is_working and k.basis = 'month')
             over (partition by a.id, date_trunc('month', c.day::timestamp), k.basis, k.rate, k.currency) = c.working_days_in_month as whole_month
      from asset a
      join cal c on c.day >= a.first_day and c.day < a.gone_on  -- mut:dp_machine_span
      left join cost k on k.asset_id = a.id and c.day between k.from_day and k.to_day
      left join home h on h.asset_id = a.id and c.day >= h.from_day and (h.next_day is null or c.day < h.next_day)
  )
  select d.asset_id, d.day, d.rented, d.is_working, d.working_days_in_month, d.is_last_working_day, d.whole_month, d.basis, d.rate, d.currency, d.project_id
    from days d where d.day between p_from and p_to
$$;
comment on function public.dp_machine_days(uuid, uuid[], date, date) is 'The cost in force and the home project of each machine on each day of its service. The machine cost and the left-out list read it.';

revoke all on function public.dp_live_payments(uuid, uuid[], uuid[]), public.dp_live_bills(uuid, uuid[], uuid[], uuid[]) from public, anon, authenticated;
revoke all on function public.dp_machine_days(uuid, uuid[], date, date) from public, anon, authenticated;
grant execute on function public.dp_live_payments(uuid, uuid[], uuid[]), public.dp_live_bills(uuid, uuid[], uuid[], uuid[]), public.dp_machine_days(uuid, uuid[], date, date) to service_role;

-- ── the cost ────────────────────────────────────────────────────────────────────────────────────────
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
    select u.asset_id, u.day, array_agg(u.project_id order by u.project_id) as projects, array_agg(u.hours order by u.project_id) as hours
      from used u where u.approved group by 1, 2
  ),
  costed as materialized (                         -- each machine and day with the cost of the day
    select d.*, w.projects, w.hours, case d.basis when 'month' then m.day_cost when 'day' then d.rate end as day_cost
      from days d
      left join worked w on w.asset_id = d.asset_id and w.day = d.day
      left join month_part m on d.basis = 'month' and m.rate = d.rate and m.working_days = d.working_days and m.is_last = d.is_last and m.whole_month = d.whole_month
  ),
  shares as materialized (                         -- many machines and days have the same cost and hours, so each split is made once
    select k.day_cost, k.hours, public.dp_split_amount(k.day_cost, k.hours) as parts
      from (select distinct c.day_cost, c.hours from costed c where cardinality(c.projects) > 1 and c.day_cost is not null) k
  ),
  -- who carries a machine on a day: the projects of its records, else its home project (null: nobody), with the cost from the term
  place as materialized (
    select d.asset_id, d.day, d.rented, d.basis, d.currency, d.projects is null as unused, s.project_id, coalesce(s.hours, 0) as hours,
           case when d.projects is null then 1 else s.hours / sum(s.hours) over (partition by d.asset_id, d.day) end as share,
           case d.basis when 'month' then case when d.is_working then coalesce(x.parts[s.i], d.day_cost) end
                        when 'day' then case when d.projects is not null then coalesce(x.parts[s.i], d.day_cost) end
                        when 'hour' then case when d.projects is not null then round(d.rate * s.hours, 2) end end as cost,
           d.basis is null and (d.projects is not null or (d.is_working and s.project_id is not null)) as missing
      from costed d
      left join shares x on cardinality(d.projects) > 1 and x.day_cost = d.day_cost and x.hours = d.hours
      cross join lateral (select u.project_id, u.hours, u.i::integer as i from unnest(d.projects, d.hours) with ordinality u(project_id, hours, i)
                          union all select d.home_project_id, null, null where d.projects is null) s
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
      from place p left join bill_day b on b.asset_id = p.asset_id and b.day = p.day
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
  mine as (                                        -- only amounts in the currency of the organisation, on a project in that currency, count
    select l.*, coalesce(l.currency, $7) = $7 and j.currency = $7 as counts, coalesce(l.currency, $7) as amount_currency
      from line l join public.projects j on j.id = l.project_id and j.org_id = $1
     where l.project_id = any ($8) and l.day between $9 and $10
  ),
  other as (
    select o.project_id, o.day, o.group_key, jsonb_object_agg(o.amount_currency, o.amount) as amounts
      from (select m.project_id, m.day, m.group_key, m.amount_currency, sum(m.amount) as amount
              from mine m where not m.counts and m.amount is not null group by 1, 2, 3, 4) o group by 1, 2, 3
  )
  select m.project_id, m.day, m.group_key,
         coalesce(sum(m.amount) filter (where m.counts), 0),
         coalesce(sum(m.amount) filter (where m.counts and m.unused and m.group_key = 'machines_monthly'), 0),
         coalesce(sum(m.amount) filter (where m.counts and m.estimate), 0),
         coalesce(sum(m.pending) filter (where m.counts), 0),
         (count(*) filter (where m.missing))::integer,
         (count(distinct m.asset_id) filter (where not m.counts and m.amount is not null) + count(*) filter (where not m.counts and m.pending <> 0))::integer,
         coalesce(o.amounts, '{}'::jsonb), count(distinct m.asset_id)::integer, sum(m.hours), false
    from mine m left join other o on o.project_id = m.project_id and o.day = m.day and o.group_key = m.group_key
   group by m.project_id, m.day, m.group_key, o.amounts
$q$ using p_org, v_bills, v_day_hours, v_assets, v_from, v_to, v_currency, p_projects, p_from, p_to;
end $$;
