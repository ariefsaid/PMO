-- 3288_dp_cost_subcontract.sql — daily profit: the cost of subcontractors, and the shared helpers of the cost of records.
-- The cost of a vendor crew is its validated quantity times the vendor rate of the work date. It is an estimate until the certificate
-- of that work has a live bill. Then the bill before tax is split over the same work dates in proportion to the estimates.
-- Which bills are live is decided in dp_live_bills (3285). A voided bill gives the estimate back, because nothing is stored.
-- Internal functions. Each filters on p_org and no client role may call it.
-- Test: supabase/tests/3288_dp_cost_variable.test.sql. Rollback: rollback/3288_dp_cost_subcontract_down.sql.

-- One record as a cost row. An amount counts only when its currency, the project currency and the organisation currency are the same.
-- Any other amount goes into foreign_amounts. A missing mark stays in both cases. It is stable without settings, so that it becomes a part
-- of the query that calls it.
create function public.dp_cost_entry(p_project uuid, p_day date, p_group text, p_currency text, p_project_currency text, p_org_currency text,
    p_amount numeric default 0, p_estimate numeric default 0, p_pending numeric default 0, p_missing integer default 0) returns public.dp_cost_row
  language sql stable as $$
  select case when p_currency = p_project_currency and p_currency = p_org_currency
    then row(p_project, p_day, p_group, p_amount, 0, p_estimate, p_pending, p_missing, 0, '{}'::jsonb, 1, 0, false)::public.dp_cost_row
    else row(p_project, p_day, p_group, 0, 0, 0, 0, p_missing, (p_amount <> 0 or p_pending <> 0)::integer,
             case when p_amount <> 0 then jsonb_build_object(p_currency, round(p_amount, 2)) else '{}'::jsonb end, 1, 0, false)::public.dp_cost_row end
$$;

-- Cost rows added up to one row per project, day and group. A row without any amount and without any mark is left out.
create function public.dp_cost_fold(p_rows public.dp_cost_row[]) returns setof public.dp_cost_row
  language sql immutable set search_path = public, pg_temp as $$
  with r as (select * from unnest(p_rows) where amount <> 0 or estimate_amount <> 0 or pending_amount <> 0 or missing_count <> 0 or foreign_count <> 0),
  f as (select s.project_id, s.work_date, s.group_key, jsonb_object_agg(s.cur, s.total) as amounts
          from (select r.project_id, r.work_date, r.group_key, e.key as cur, sum(e.value::numeric) as total
                  from r cross join lateral jsonb_each_text(r.foreign_amounts) e group by 1, 2, 3, 4) s group by 1, 2, 3)
  select r.project_id, r.work_date, r.group_key, sum(r.amount), sum(r.unused_amount), sum(r.estimate_amount), sum(r.pending_amount),
         sum(r.missing_count)::integer, sum(r.foreign_count)::integer, coalesce(f.amounts, '{}'::jsonb), sum(r.record_count)::integer, sum(r.hours), bool_or(r.failed)
    from r left join f on f.project_id = r.project_id and f.work_date = r.work_date and f.group_key = r.group_key
   group by r.project_id, r.work_date, r.group_key, f.amounts
$$;

-- The live bills (3285) of the purchases that were not made by the accounting system. The claim lines of 3280 read it.
create function public.dp_bills(p_org uuid, p_projects uuid[])
  returns table (invoice_id uuid, procurement_id uuid, project_id uuid, certificate_id uuid, vendor_id uuid, currency text, is_foreign boolean, is_rental boolean,
                 is_subcontract boolean, bill_day date, pre_tax numeric, payable numeric, payment_day date, has_machine_days boolean, has_fuel_days boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select b.invoice_id, b.procurement_id, b.project_id, b.certificate_id, b.vendor_id, b.currency, b.is_foreign, b.is_rental, b.is_subcontract, b.bill_day, b.pre_tax, b.payable,
         b.payment_day, b.has_machine_days, b.has_fuel_days
    from public.dp_live_bills(p_org, p_projects => p_projects) b where not b.is_posted_elsewhere
$$;

-- The work lines of vendor crews. validated = false: the report waits for approval. A correction that waits is left out, because the report
-- that it corrects still counts. p_vendors null: of every vendor. p_orders null: on every work order.
create function public.dp_vendor_lines(p_org uuid, p_projects uuid[], p_from date, p_to date, p_vendors uuid[] default null, p_orders uuid[] default null)
  returns table (line_id uuid, project_id uuid, work_date date, vendor_id uuid, work_order_id uuid, work_order_line_id uuid, crew_id uuid, validated boolean, quantity numeric, unit text)
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
#variable_conflict use_column
begin
  return query
  select l.id, r.project_id, r.work_date, c.vendor_company_id, r.work_order_id, l.work_order_line_id, c.id, r.status = 'validated', l.quantity, l.unit
    from public.daily_site_reports r
    join public.dsr_progress_lines l on l.report_id = r.id and l.org_id = p_org and l.quantity > 0
    join public.crews c on c.id = coalesce(l.crew_id, r.crew_id) and c.org_id = p_org and c.kind = 'vendor' and (p_vendors is null or c.vendor_company_id = any(p_vendors))
   where r.org_id = p_org and r.project_id = any(p_projects) and r.work_date between p_from and p_to and r.archived_at is null and r.superseded_at is null
     and (p_orders is null or r.work_order_id = any(p_orders))
     and (r.status = 'validated' or (r.status in ('waiting_check', 'submitted', 'returned') and r.supersedes_id is null));  -- mut:dp_sub_correction
end $$;

-- The same lines with the rate of the work date. amount null: no rate, another unit or another currency than the project. The table of
-- vendor rates lets no two rates of one vendor and item share a day. It is stable without settings, so that it becomes a part of the query that calls it.
create function public.dp_vendor_work(p_org uuid, p_projects uuid[], p_from date, p_to date, p_vendors uuid[] default null, p_orders uuid[] default null)
  returns table (line_id uuid, project_id uuid, work_date date, vendor_id uuid, work_order_id uuid, work_order_line_id uuid, crew_id uuid, validated boolean, amount numeric)
  language sql stable as $$
  select w.line_id, w.project_id, w.work_date, w.vendor_id, w.work_order_id, w.work_order_line_id, w.crew_id, w.validated,
         case when x.unit = w.unit and x.currency = p.currency then public.dsr_line_amount(w.quantity, x.rate) end
    from public.dp_vendor_lines(p_org, p_projects, p_from, p_to, p_vendors, p_orders) w
    join public.projects p on p.id = w.project_id and p.org_id = p_org
    left join public.work_order_lines wl on wl.id = w.work_order_line_id and wl.org_id = p_org
    left join public.subcontractor_rate_lines x on x.org_id = p_org and x.vendor_company_id = w.vendor_id and x.boq_item_id = wl.boq_item_id
         and x.effective_from <= w.work_date and coalesce(x.effective_to, 'infinity'::date) >= w.work_date
$$;

-- The validated work that each certificate covers. A certificate names its work in its claims. A certificate without claims covers the work
-- of its vendor on its work order in its period that no other certificate claims. Certificates that cover the same work share one batch.
create function public.dp_certificate_work(p_org uuid, p_certificates uuid[])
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
  ), w as (
    select * from public.dp_vendor_work(p_org, v_projects, v_from, v_to, v_vendors, v_orders) v where v.validated
  )
  select b.id, b.batch, w.line_id, w.work_date, w.amount
    from b join w on w.project_id = b.project_id and w.work_order_id = b.work_order_id and w.vendor_id = b.vendor_company_id and w.work_date between b.period_start and b.period_end
    left join public.subcontract_certificate_claims k on k.org_id = p_org and k.work_order_id = w.work_order_id and k.work_date = w.work_date
         and k.work_order_line_id = w.work_order_line_id and k.crew_id = w.crew_id
   where case when b.claimed then k.certificate_id = b.id else k.id is null end;  -- mut:dp_sub_claim
end $$;

-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_cost_subcontract(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp set plan_cache_mode = force_custom_plan as $$
declare
  -- the purchases that can cost something in the period: one with a payment in it, and one with a certificate of a month that it touches.
  -- Every bill of such a purchase is read, so a share never depends on the period
  v_buys uuid[] := array(
    select y.procurement_id from public.dp_live_payments(p_org, p_projects) y where y.day between p_from and p_to
    union
    select s.procurement_id from public.subcontract_certificates s where s.org_id = p_org and s.project_id = any(p_projects) and s.period_start <= p_to and s.period_end >= p_from
    union
    select i.procurement_id from public.subcontract_certificates s join public.procurement_invoices i on i.certificate_id = s.id and i.org_id = p_org
     where s.org_id = p_org and s.project_id = any(p_projects) and s.period_start <= p_to and s.period_end >= p_from);
begin
  return query
  with pj as (select p.id, p.currency, o.default_currency as org_currency from public.projects p join public.organizations o on o.id = p.org_id where p.org_id = p_org and p.id = any(p_projects)),
  bill as materialized (
    select b.* from (select x.*, bool_or(x.certificate_id is not null) over (partition by x.procurement_id) as certified
                       from public.dp_live_bills(p_org, null, p_projects, v_buys) x where not x.is_posted_elsewhere) b
     where b.is_subcontract or b.certified
  ), work as materialized (
    select * from public.dp_certificate_work(p_org, (select array_agg(distinct b.certificate_id) from bill b where b.certificate_id is not null))
  ), line as materialized (
    select * from public.dp_vendor_work(p_org, p_projects, p_from, p_to)
  ), busy as materialized (   -- the vendors with validated work on a project, on any day, for the bills that no certificate places
    select distinct l.project_id, l.vendor_id from line l where l.validated
    union
    select v.project_id, v.vendor_id          -- and those of them without such work in the period
      from (select array_agg(distinct p.project_id) as projects, array_agg(distinct p.vendor_id) as vendors from public.procurements p
             where p.org_id = p_org and p.id = any(v_buys) and p.vendor_id is not null and (p.project_id, p.vendor_id) not in (select l.project_id, l.vendor_id from line l where l.validated)
               and (p.id in (select b.procurement_id from bill b where b.certificate_id is null) or (p.is_subcontract and p.id not in (select b.procurement_id from bill b)))) u
      cross join lateral public.dp_vendor_lines(p_org, u.projects, '-infinity', 'infinity', u.vendors) v where v.validated
  ), batch as (   -- the live bills of one batch of work replace its estimates with one factor
    select s.batch_id, s.project_id, s.currency, sum(s.pre_tax) as total
      from (select distinct w.batch_id, b.invoice_id, b.project_id, b.currency, b.pre_tax from bill b join work w on w.certificate_id = b.certificate_id where not b.is_foreign) s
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
              from line l where l.amount is null or l.line_id not in (select w.line_id from work w join batch on batch.batch_id = w.batch_id) group by 1, 2) d
      join pj on pj.id = d.project_id
    union all
    select public.dp_cost_entry(t.project_id, s.day, 'subcontractors', t.currency, pj.currency, pj.org_currency, s.part)
      from batch t join batch_day d on d.batch_id = t.batch_id join pj on pj.id = t.project_id
      cross join lateral unnest(d.days, coalesce(public.dp_split_amount(t.total, d.weights), public.dp_split_amount(t.total, array_fill(1::numeric, array[cardinality(d.days)])))) s(day, part)
    union all
    -- a bill without work to place it on counts on its payment day. Without a certificate beside work of the same vendor nothing says
    -- which part of the work it pays, so it is marked and adds no second amount
    select public.dp_cost_entry(b.project_id, coalesce((select min(w.work_date) from work w where w.certificate_id = b.certificate_id), b.payment_day), 'subcontractors', b.currency, pj.currency, pj.org_currency,
             case when h.beside_work then 0 else b.pre_tax end, 0, 0, h.beside_work::integer)
      from bill b join pj on pj.id = b.project_id
      cross join lateral (select b.certificate_id is null and not b.is_foreign and exists (select 1 from busy v where v.project_id = b.project_id and v.vendor_id = b.vendor_id) as beside_work) h
     where not b.has_machine_days and not b.has_fuel_days and (b.is_foreign or b.certificate_id is null or not exists (select 1 from work w where w.certificate_id = b.certificate_id))
    union all
    -- paid without any bill and without work: no amount before tax is known
    select public.dp_cost_entry(p.project_id, min(y.day), 'subcontractors', pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from public.procurements p join pj on pj.id = p.project_id join public.dp_live_payments(p_org, p_projects, v_buys) y on y.procurement_id = p.id
     where p.org_id = p_org and p.is_subcontract and p.origin is distinct from 'erp_link' and not exists (select 1 from bill b where b.procurement_id = p.id)
       and not exists (select 1 from busy v where v.project_id = p.project_id and v.vendor_id = p.vendor_id)
     group by p.id, pj.currency, pj.org_currency
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x where (x.e).work_date between p_from and p_to)) f;
end $$;

revoke all on function public.dp_cost_entry(uuid, date, text, text, text, text, numeric, numeric, numeric, integer), public.dp_cost_fold(public.dp_cost_row[]),
  public.dp_bills(uuid, uuid[]), public.dp_vendor_lines(uuid, uuid[], date, date, uuid[], uuid[]), public.dp_vendor_work(uuid, uuid[], date, date, uuid[], uuid[]), public.dp_certificate_work(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.dp_cost_entry(uuid, date, text, text, text, text, numeric, numeric, numeric, integer), public.dp_cost_fold(public.dp_cost_row[]),
  public.dp_bills(uuid, uuid[]), public.dp_vendor_lines(uuid, uuid[], date, date, uuid[], uuid[]), public.dp_vendor_work(uuid, uuid[], date, date, uuid[], uuid[]), public.dp_certificate_work(uuid, uuid[]) to service_role;
