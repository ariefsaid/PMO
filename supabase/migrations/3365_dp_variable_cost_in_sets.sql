-- 3365_dp_variable_cost_in_sets.sql — daily profit: the variable costs look up only what they need. No figure, no right and no caller changes.
--   dp_cost_fold         (3288) only a row with an amount in another currency opens its list of currencies. Nearly every row has none.
--   dp_vendor_lines      (3288) the vendor crews choose the lines. Before, every line of every report was joined, and then the lines of the own crews were dropped.
--   dp_certificate_work  (3288) the work is priced as one set. Before, each line looked up its project, its order line and its rate alone.
--   dp_cost_fuel         (3286) only the bills that state fuel days in the period are read, not every bill of every project.
--   dp_cost_expenses     (3290) the local day of an approval is asked only for a claim near the period, not for every claim of the projects.
-- Test: supabase/tests/3364_daily_profit_list_speed.test.sql, and 3286, 3288 and 3307. Rollback: rollback/3365_dp_variable_cost_in_sets_down.sql.
-- drops: dp_certificate_work(uuid,uuid[]) | "), w as (" | the same set, computed once as a whole
-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "with claim as (" | the same claims, with the time of approval as a limit
-- drops: dp_cost_expenses(uuid,uuid[],date,date) | "select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, p.currency as project_currency, o.default_currency as org_currency," | the same claims, with the time of approval as a limit
-- drops: dp_cost_fold(public.dp_cost_row[]) | "from r cross join lateral jsonb_each_text(r.foreign_amounts) e group by 1, 2, 3, 4) s group by 1, 2, 3)" | the same currencies, without the empty lists
-- drops: dp_cost_fuel(uuid,uuid[],date,date) | "from public.dp_live_bills(p_org, p_projects) b" | only the bills that cover a day of the period
-- drops: dp_vendor_lines(uuid,uuid[],date,date,uuid[],uuid[]) | "select l.id, r.project_id, r.work_date, c.vendor_company_id, r.work_order_id, l.work_order_line_id, c.id, r.status = 'validated', l.quantity, l.unit" | the same lines, chosen by the vendor crew first
-- drops: dp_vendor_lines(uuid,uuid[],date,date,uuid[],uuid[]) | "join public.dsr_progress_lines l on l.report_id = r.id and l.org_id = p_org and l.quantity > 0" | the same lines, chosen by the vendor crew first
-- drops: dp_vendor_lines(uuid,uuid[],date,date,uuid[],uuid[]) | "join public.crews c on c.id = coalesce(l.crew_id, r.crew_id) and c.org_id = p_org and c.kind = 'vendor' and (p_vendors is null or c.vendor_company_id = any(p_vendors))" | the same lines, chosen by the vendor crew first
-- drops: dp_vendor_lines(uuid,uuid[],date,date,uuid[],uuid[]) | "and (r.status = 'validated' or (r.status in ('waiting_check', 'submitted', 'returned') and r.supersedes_id is null));" | the same lines, chosen by the vendor crew first

create or replace function public.dp_cost_fold(p_rows public.dp_cost_row[]) returns setof public.dp_cost_row
  language sql immutable set search_path = public, pg_temp as $$
  with r as (select * from unnest(p_rows) where amount <> 0 or estimate_amount <> 0 or pending_amount <> 0 or missing_count <> 0 or foreign_count <> 0),
  f as (select s.project_id, s.work_date, s.group_key, jsonb_object_agg(s.cur, s.total) as amounts
          from (select r.project_id, r.work_date, r.group_key, e.key as cur, sum(e.value::numeric) as total
                  from r cross join lateral jsonb_each_text(r.foreign_amounts) e where r.foreign_amounts <> '{}'::jsonb group by 1, 2, 3, 4) s group by 1, 2, 3)
  select r.project_id, r.work_date, r.group_key, sum(r.amount), sum(r.unused_amount), sum(r.estimate_amount), sum(r.pending_amount),
         sum(r.missing_count)::integer, sum(r.foreign_count)::integer, coalesce(f.amounts, '{}'::jsonb), sum(r.record_count)::integer, sum(r.hours), bool_or(r.failed)
    from r left join f on f.project_id = r.project_id and f.work_date = r.work_date and f.group_key = r.group_key
   group by r.project_id, r.work_date, r.group_key, f.amounts
$$;

create or replace function public.dp_vendor_lines(p_org uuid, p_projects uuid[], p_from date, p_to date, p_vendors uuid[] default null, p_orders uuid[] default null)
  returns table (line_id uuid, project_id uuid, work_date date, vendor_id uuid, work_order_id uuid, work_order_line_id uuid, crew_id uuid, validated boolean, quantity numeric, unit text)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_crews uuid[] := array(select c.id from public.crews c where c.org_id = p_org and c.kind = 'vendor' and (p_vendors is null or c.vendor_company_id = any(p_vendors)));
begin
  if cardinality(v_crews) = 0 then return; end if;
  return query
  with report as materialized (
  select r.id, r.project_id, r.work_date, r.work_order_id, r.crew_id, r.status = 'validated' as validated
    from public.daily_site_reports r
   where r.org_id = p_org and r.project_id = any(p_projects) and r.work_date between p_from and p_to and r.archived_at is null and r.superseded_at is null
     and (p_orders is null or r.work_order_id = any(p_orders))
     and (r.status = 'validated' or (r.status in ('waiting_check', 'submitted', 'returned') and r.supersedes_id is null))  -- mut:dp_sub_correction
  ), line as (   -- the crew of the line, else the crew of the report. The crew chooses the lines, so the lines of the own crews are not joined
    select l.crew_id, l.id, r.project_id, r.work_date, r.work_order_id, r.validated, l.work_order_line_id, l.quantity, l.unit
      from report r join public.dsr_progress_lines l on l.report_id = r.id and l.org_id = p_org and l.quantity > 0 where l.crew_id = any(v_crews)
    union all
    select r.crew_id, l.id, r.project_id, r.work_date, r.work_order_id, r.validated, l.work_order_line_id, l.quantity, l.unit                -- mut:dp_sub_report_crew
      from report r join public.dsr_progress_lines l on l.report_id = r.id and l.org_id = p_org and l.quantity > 0 where l.crew_id is null and r.crew_id = any(v_crews)
  )
  select x.id, x.project_id, x.work_date, c.vendor_company_id, x.work_order_id, x.work_order_line_id, c.id, x.validated, x.quantity, x.unit
    from line x join public.crews c on c.id = x.crew_id;
end $$;

create or replace function public.dp_certificate_work(p_org uuid, p_certificates uuid[])
  returns table (certificate_id uuid, batch_id uuid, line_id uuid, work_date date, amount numeric)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
declare v_projects uuid[]; v_from date; v_to date; v_vendors uuid[]; v_orders uuid[];
begin
  select array_agg(distinct s.project_id), min(s.period_start), max(s.period_end), array_agg(distinct s.vendor_company_id), array_agg(distinct s.work_order_id)
    into v_projects, v_from, v_to, v_vendors, v_orders from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates);
  if v_projects is null then return; end if;
  return query
  with c as (
    select s.*, exists (select 1 from public.subcontract_certificate_claims k where k.certificate_id = s.id and k.org_id = p_org) as claimed
      from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates)
  ), b as (
    select c.*, case when c.claimed then c.id else min(c.id::text) over (partition by c.claimed, c.vendor_company_id, c.work_order_id, c.period_start)::uuid end as batch from c
  ), w as materialized (   -- the work is priced as one set. Inside the join each line looked up its project, its order line and its rate alone
    select * from public.dp_vendor_work(p_org, v_projects, v_from, v_to, v_vendors, v_orders) v where v.validated
  )
  select b.id, b.batch, w.line_id, w.work_date, w.amount
    from b join w on w.project_id = b.project_id and w.work_order_id = b.work_order_id and w.vendor_id = b.vendor_company_id and w.work_date between b.period_start and b.period_end
    left join public.subcontract_certificate_claims k on k.org_id = p_org and k.work_order_id = w.work_order_id and k.work_date = w.work_date
         and k.work_order_line_id = w.work_order_line_id and k.crew_id = w.crew_id
   where case when b.claimed then k.certificate_id = b.id else k.id is null end;  -- mut:dp_sub_claim
end $$;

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

create or replace function public.dp_cost_expenses(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with claim as not materialized (                                                 -- the day of the approval is asked only where it decides
    select c.id, c.project_id, c.currency, c.amount, c.status in ('Approved', 'Paid') as counts, coalesce(c.approved_at, c.created_at) as approved_at, p.currency as project_currency, o.default_currency as org_currency,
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
       and c.approved_at >= p_from - 2 and c.approved_at < p_to + 3      -- no time zone moves a moment by two days, so the local day is asked only for the claims near the period
       and c.amount is distinct from (select coalesce(sum(l.amount), 0) from public.expense_claim_lines l where l.claim_id = c.id and l.org_id = p_org)
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x)) f;
end $$;
