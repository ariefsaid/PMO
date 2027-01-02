-- 3288_dp_cost_subcontract.sql — daily profit: the cost of subcontractors, and the shared helpers of the cost of records.
-- The cost of a vendor crew is its validated quantity times the vendor rate of the work date. It is an estimate until the certificate
-- of that work has a live bill. Then the bill before tax is split over the same work dates in proportion to the estimates.
-- A bill is live when it is not cancelled, not voided and has an amount. A voided bill gives the estimate back, because nothing is stored.
-- Internal functions. Each filters on p_org and no client role may call it.
-- Test: supabase/tests/3288_dp_cost_variable.test.sql. Rollback: rollback/3288_dp_cost_subcontract_down.sql.

-- One record as a cost row. An amount counts only when its currency, the project currency and the organisation currency are the same.
-- Any other amount goes into foreign_amounts. A missing mark stays in both cases.
create function public.dp_cost_entry(p_project uuid, p_day date, p_group text, p_currency text, p_project_currency text, p_org_currency text,
    p_amount numeric default 0, p_estimate numeric default 0, p_pending numeric default 0, p_missing integer default 0) returns public.dp_cost_row
  language sql immutable set search_path = public, pg_temp as $$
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

-- The live bills of the purchases of these projects: the one definition of a live bill, its amount before tax and its payment day.
-- is_foreign: the bill is in another currency than its purchase. payment_day: the first paid payment of the bill, or the first paid
-- payment of the purchase that names no bill. has_machine_days, has_fuel_days: a person or an hourly check stated the days that it covers.
create function public.dp_bills(p_org uuid, p_projects uuid[])
  returns table (invoice_id uuid, procurement_id uuid, project_id uuid, certificate_id uuid, vendor_id uuid, currency text, purchase_currency text, is_foreign boolean,
                 is_rental boolean, is_subcontract boolean, bill_day date, pre_tax numeric, payable numeric, payment_day date, has_machine_days boolean, has_fuel_days boolean)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, p.id, p.project_id, i.certificate_id, p.vendor_id, i.currency, p.currency, i.currency is distinct from p.currency,
         coalesce(t.is_rental, false), p.is_subcontract, coalesce(i.invoice_date, public.org_date(p_org, i.created_at)),
         case when i.tax_treatment = 'inclusive' then i.amount - i.tax_amount else i.amount end,
         i.amount + case when i.tax_treatment = 'inclusive' then 0 else i.tax_amount end - i.withheld_amount,
         coalesce(min(pd.day) filter (where pd.invoice_id = i.id), min(pd.day) filter (where pd.invoice_id is null)),
         exists (select 1 from public.hourly_rental_checks h where h.invoice_id = i.id and h.org_id = p_org)
           or exists (select 1 from public.dp_bill_covers c where c.invoice_id = i.id and c.org_id = p_org and c.group_key <> 'fuel'),
         exists (select 1 from public.dp_bill_covers c where c.invoice_id = i.id and c.org_id = p_org and c.group_key = 'fuel')
    from public.procurements p
    join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p_org
    left join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p_org
    left join lateral (select y.invoice_id, coalesce(y.date, public.org_date(p_org, y.created_at)) as day from public.payments y
                        where y.procurement_id = p.id and y.org_id = p_org and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null) pd on true
   where p.org_id = p_org and p.project_id = any(p_projects) and p.origin is distinct from 'erp_link'
     and i.voided_at is null and i.erp_cancelled_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.amount is not null  -- mut:dp_bill_live
   group by i.id, p.id, t.is_rental
$$;

-- The quantities of vendor crews with the rate of the work date. validated = false: the report waits for approval. A correction that waits
-- is left out, because the report that it corrects still counts. amount null: no rate, another unit or another currency than the project.
create function public.dp_vendor_work(p_org uuid, p_projects uuid[], p_from date, p_to date)
  returns table (line_id uuid, project_id uuid, work_date date, vendor_id uuid, work_order_id uuid, work_order_line_id uuid, crew_id uuid, validated boolean, amount numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select l.id, r.project_id, r.work_date, c.vendor_company_id, r.work_order_id, l.work_order_line_id, c.id, r.status = 'validated',
         case when rc.unit = l.unit and rc.currency = p.currency then public.dsr_line_amount(l.quantity, rc.rate) end
    from public.daily_site_reports r
    join public.projects p on p.id = r.project_id and p.org_id = p_org
    join public.dsr_progress_lines l on l.report_id = r.id and l.org_id = p_org and l.quantity > 0
    join public.crews c on c.id = coalesce(l.crew_id, r.crew_id) and c.org_id = p_org and c.kind = 'vendor'
    left join public.work_order_lines wl on wl.id = l.work_order_line_id and wl.org_id = p_org
    left join lateral (select x.unit, x.currency, x.rate from public.subcontractor_rate_lines x
                        where x.org_id = p_org and x.vendor_company_id = c.vendor_company_id and x.boq_item_id = wl.boq_item_id
                          and x.effective_from <= r.work_date and coalesce(x.effective_to, 'infinity'::date) >= r.work_date
                        order by x.version desc limit 1) rc on true
   where r.org_id = p_org and r.project_id = any(p_projects) and r.work_date between p_from and p_to and r.archived_at is null and r.superseded_at is null
     and (r.status = 'validated' or (r.status in ('waiting_check', 'submitted', 'returned') and r.supersedes_id is null))  -- mut:dp_sub_correction
$$;

-- The validated work that each certificate covers. A certificate names its work in its claims. A certificate without claims covers the work
-- of its vendor on its work order in its period that no other certificate claims. Certificates that cover the same work share one batch.
create function public.dp_certificate_work(p_org uuid, p_certificates uuid[])
  returns table (certificate_id uuid, batch_id uuid, line_id uuid, work_date date, amount numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  with c as (
    select s.*, exists (select 1 from public.subcontract_certificate_claims k where k.certificate_id = s.id and k.org_id = p_org) as claimed
      from public.subcontract_certificates s where s.org_id = p_org and s.id = any(p_certificates)
  ), b as (
    select c.*, case when c.claimed then c.id else min(c.id::text) over (partition by c.claimed, c.vendor_company_id, c.work_order_id, c.period_start)::uuid end as batch from c
  ), w as (
    select * from public.dp_vendor_work(p_org, (select array_agg(distinct c.project_id) from c), (select min(c.period_start) from c), (select max(c.period_end) from c)) v where v.validated
  )
  select b.id, b.batch, w.line_id, w.work_date, w.amount
    from b join w on w.project_id = b.project_id and w.work_order_id = b.work_order_id and w.vendor_id = b.vendor_company_id and w.work_date between b.period_start and b.period_end
    left join public.subcontract_certificate_claims k on k.org_id = p_org and k.work_order_id = w.work_order_id and k.work_date = w.work_date
         and k.work_order_line_id = w.work_order_line_id and k.crew_id = w.crew_id
   where case when b.claimed then k.certificate_id = b.id else k.id is null end  -- mut:dp_sub_claim
$$;

-- drops: dp_cost_subcontract(uuid,uuid[],date,date) | "begin return; end" | the empty body gives way to the real one
create or replace function public.dp_cost_subcontract(p_org uuid, p_projects uuid[], p_from date, p_to date) returns setof public.dp_cost_row
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return query
  with pj as (select p.id, p.currency, o.default_currency as org_currency from public.projects p join public.organizations o on o.id = p.org_id where p.org_id = p_org and p.id = any(p_projects)),
  bill as materialized (
    select b.* from (select x.*, bool_or(x.certificate_id is not null) over (partition by x.procurement_id) as certified from public.dp_bills(p_org, p_projects) x) b
     where b.is_subcontract or b.certified
  ), work as materialized (
    select * from public.dp_certificate_work(p_org, (select array_agg(distinct b.certificate_id) from bill b where b.certificate_id is not null))
  ), line as (
    select * from public.dp_vendor_work(p_org, p_projects, p_from, p_to)
  ), batch as (   -- the live bills of one batch of work replace its estimates with one factor
    select s.batch_id, s.project_id, s.currency, sum(s.pre_tax) as total
      from (select distinct w.batch_id, b.invoice_id, b.project_id, b.currency, b.pre_tax from bill b join work w on w.certificate_id = b.certificate_id where not b.is_foreign) s
     group by s.batch_id, s.project_id, s.currency
  ), batch_day as (
    select d.batch_id, array_agg(d.work_date order by d.work_date) as days, array_agg(d.estimate order by d.work_date) as weights
      from (select u.batch_id, u.work_date, sum(coalesce(u.amount, 0)) as estimate from (select distinct w.batch_id, w.line_id, w.work_date, w.amount from work w) u group by 1, 2) d group by 1
  ), entry as (
    -- work without a live bill: an estimate. Work without a rate: a mark, which a bill does not take away
    select public.dp_cost_entry(l.project_id, l.work_date, 'subcontractors', pj.currency, pj.currency, pj.org_currency,
             case when l.validated then coalesce(l.amount, 0) else 0 end, case when l.validated then coalesce(l.amount, 0) else 0 end,
             case when l.validated then 0 else coalesce(l.amount, 0) end, (l.amount is null)::integer) as e
      from line l join pj on pj.id = l.project_id
     where l.amount is null or not exists (select 1 from work w join batch on batch.batch_id = w.batch_id where w.line_id = l.line_id)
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
      cross join lateral (select b.certificate_id is null and not b.is_foreign and exists (select 1 from public.dp_vendor_work(p_org, array[b.project_id], '-infinity', 'infinity') v
                                                                   where v.validated and v.vendor_id = b.vendor_id) as beside_work) h
     where not b.has_machine_days and not b.has_fuel_days and (b.is_foreign or b.certificate_id is null or not exists (select 1 from work w where w.certificate_id = b.certificate_id))
    union all
    -- paid without any bill and without work: no amount before tax is known
    select public.dp_cost_entry(p.project_id, min(coalesce(y.date, public.org_date(p_org, y.created_at))), 'subcontractors', pj.currency, pj.currency, pj.org_currency, p_missing => 1)
      from public.procurements p join pj on pj.id = p.project_id
      join public.payments y on y.procurement_id = p.id and y.org_id = p_org and y.status = 'Paid' and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
     where p.org_id = p_org and p.is_subcontract and p.origin is distinct from 'erp_link' and not exists (select 1 from bill b where b.procurement_id = p.id)
       and not exists (select 1 from public.dp_vendor_work(p_org, array[p.project_id], '-infinity', 'infinity') v where v.validated and v.vendor_id = p.vendor_id)
     group by p.id, pj.currency, pj.org_currency
  )
  select f.* from public.dp_cost_fold((select array_agg(x.e) from entry x where (x.e).work_date between p_from and p_to)) f;
end $$;

revoke all on function public.dp_cost_entry(uuid, date, text, text, text, text, numeric, numeric, numeric, integer), public.dp_cost_fold(public.dp_cost_row[]),
  public.dp_bills(uuid, uuid[]), public.dp_vendor_work(uuid, uuid[], date, date), public.dp_certificate_work(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.dp_cost_entry(uuid, date, text, text, text, text, numeric, numeric, numeric, integer), public.dp_cost_fold(public.dp_cost_row[]),
  public.dp_bills(uuid, uuid[]), public.dp_vendor_work(uuid, uuid[], date, date), public.dp_certificate_work(uuid, uuid[]) to service_role;
