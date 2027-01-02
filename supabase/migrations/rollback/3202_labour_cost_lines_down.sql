-- reverse 3202_labour_cost_lines.sql: the bodies before it, then labour_cost_lines goes away.
CREATE OR REPLACE FUNCTION public.labour_cost_priced_lines(p_project_id uuid)
 RETURNS TABLE(entry_id uuid, work_order_id uuid, discipline_id uuid, entry_date date, class_id uuid, hours numeric, amount numeric, person_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with org as (select public.auth_org_id() as id),
  proj_days as (
    select distinct t.user_id, e.entry_date
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id, org
     where e.org_id = org.id and t.org_id = org.id and e.project_id = p_project_id and t.status = 'Approved' and e.hours > 0
       and public.labour_cost_enabled(org.id)
  ), ent as (
    select e.id, e.project_id, e.work_order_id, e.discipline_id, e.entry_date, e.hours, t.user_id
      from public.timesheet_entries e join public.timesheets t on t.id = e.timesheet_id
      join proj_days d on d.user_id = t.user_id and d.entry_date = e.entry_date, org
     where e.org_id = org.id and t.org_id = org.id and t.status = 'Approved' and e.hours > 0
  ), rated as (
    select ent.*, r.class_id, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours
      from ent cross join org cross join lateral public.labour_rate_for(org.id, ent.user_id, ent.entry_date) r
  ), cum as (
    select rated.*, coalesce(sum(rated.hours) over (partition by rated.user_id, rated.entry_date
             order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior
      from rated
  ), split as (
    select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours,
           case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours
                          else cum.rate_amount / cum.month_hours end as hourly
      from cum
  )
  select s.id, s.work_order_id, s.discipline_id, s.entry_date, s.class_id, s.hours,
         round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.user_id
    from split s
   where s.project_id = p_project_id
$function$;

CREATE OR REPLACE FUNCTION public.labour_cost_class_lines(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, class_id uuid, quantity numeric, quantity_unit text, amount numeric, worker_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  with org as materialized (select o.id, public.labour_cost_enabled(o.id) as enabled from (select public.auth_org_id() as id) o),
  -- The days of labour_cost_attendance_days, with its rule written in place so that the approved timesheet entries are
  -- matched as one set, not searched again for every day.
  cand as materialized (
    select distinct a.worker_id, a.work_date
      from public.attendance_days a, org
     where a.org_id = org.id and a.project_id = p_project_id and a.status = 'present' and a.approved_at is not null
       and a.timesheet_entry_id is null and org.enabled
  ), booked as (
    select w.id, e.project_id, e.entry_date
      from public.people w
      join public.timesheets t on t.user_id = w.profile_id and t.status = 'Approved'
      join public.timesheet_entries e on e.timesheet_id = t.id and e.hours > 0, org
     where t.org_id = org.id and e.org_id = org.id and w.id in (select c.worker_id from cand c)
       and e.project_id is not null and e.entry_date is not null
  ), days as materialized (
    select a.id, a.org_id, a.worker_id, a.project_id, a.work_order_id, a.crew_id, a.work_date,
           a.hours + coalesce(a.overtime_hours, 0) as hours
      from public.attendance_days a
      join cand c on c.worker_id = a.worker_id and c.work_date = a.work_date, org
     where a.org_id = org.id and a.status = 'present' and a.approved_at is not null and a.timesheet_entry_id is null
       and a.hours + coalesce(a.overtime_hours, 0) > 0
       and (a.worker_id, a.project_id, a.work_date) not in (select b.id, b.project_id, b.entry_date from booked b)
  ), ent as (
    -- Every project's day of a worker who has a day here, because overtime runs across projects. One sort, no self-join.
    select d.* from (select x.*, bool_or(x.project_id = p_project_id) over (partition by x.worker_id, x.work_date) as here
                       from days x) d where d.here
  ), classed as (
    -- labour_class_for, for all the days at once: the newest class assignment in force on each day.
    select distinct on (e.id) e.*, a.class_id
      from ent e
      left join public.labour_class_assignments a on a.worker_id = e.worker_id and a.org_id = e.org_id and a.archived_at is null
       and a.effective_from <= e.work_date and (a.effective_to is null or a.effective_to >= e.work_date)
     order by e.id, a.effective_from desc
  ), looked_up as materialized (
    select ent.*, r.found, r.basis, r.amount as rate_amount, r.overtime_multiplier, r.day_hours, r.month_hours
      from classed ent cross join org
     -- labour_class_rate_for, written in place: one plan for all the days, not one call per day.
      left join lateral (
       select true as found, l.basis, l.amount, l.overtime_multiplier, l.day_hours, l.month_hours from public.labour_cost_rates l
        where l.org_id = org.id and l.subject_kind = 'class' and l.class_id = ent.class_id and l.archived_at is null
          and l.effective_from <= ent.work_date and (l.effective_to is null or l.effective_to >= ent.work_date)
        order by l.effective_from desc limit 1) r on true
  ), rated as (
    select * from looked_up where found
  ), cum as (
    select rated.*, coalesce(sum(rated.hours) over (partition by rated.worker_id, rated.work_date
             order by rated.project_id, rated.id rows between unbounded preceding and 1 preceding), 0) as prior
      from rated
  ), split as (
    select cum.*, greatest(0, least(cum.hours, cum.day_hours - cum.prior)) as regular_hours,
           case cum.basis when 'hourly' then cum.rate_amount when 'daily' then cum.rate_amount / cum.day_hours
                          else cum.rate_amount / cum.month_hours end as hourly
      from cum
  )
  select 'attendance_day'::text, s.id, s.work_order_id, c.discipline_id, s.work_date, s.class_id, s.hours, 'hours'::text,
         round(s.hourly * (s.regular_hours + (s.hours - s.regular_hours) * s.overtime_multiplier), 2), s.worker_id
    from split s left join public.crews c on c.id = s.crew_id
   where s.project_id = p_project_id
  union all
  select 'attendance_day'::text, e.id, e.work_order_id, c.discipline_id, e.work_date, null::uuid, e.hours, 'hours'::text,
         null::numeric, e.worker_id
    from looked_up e left join public.crews c on c.id = e.crew_id
   where e.project_id = p_project_id and e.found is null
  union all
  -- 1722: approved head-count lines (docs/specs/guard-headcount.spec.md FR-HC-005). Priced at count x the daily
  -- equivalent of the class rate in force on the date, no overtime; quantity is PERSON-HOURS (count x the rate's day
  -- length), so labour by class and idle hourly cost read it like any hourly labour row. No person (worker_id null).
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, h.class_id,
         h.head_count * r.day_hours, 'hours'::text,
         round(h.head_count * case r.basis when 'daily' then r.amount when 'hourly' then r.amount * r.day_hours
                                           else r.amount / r.month_hours * r.day_hours end, 2), null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and org.enabled
    left join public.crews c on c.id = h.crew_id
   cross join lateral public.labour_class_rate_for(org.id, h.class_id, h.work_date) r
   where h.approved_at is not null
  union all
  select 'headcount_day'::text, h.id, h.work_order_id, c.discipline_id, h.work_date, null::uuid, null::numeric, 'hours'::text,
         null::numeric, null::uuid
    from public.headcount_days h
    join public.work_orders w on w.id = h.work_order_id and w.project_id = p_project_id
    join org on org.id = h.org_id and org.enabled
    left join public.crews c on c.id = h.crew_id
   where h.approved_at is not null
     and not exists (select 1 from public.labour_class_rate_for(org.id, h.class_id, h.work_date))
$function$;

CREATE OR REPLACE FUNCTION public.labour_attendance_priced_by(p_org uuid, p_worker uuid, p_date date)
 RETURNS TABLE(assignment_id uuid, class_id uuid, rate_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select a.id, a.class_id, r.id
    from public.labour_class_for(p_org, p_worker, p_date) a
   cross join lateral public.labour_class_rate_for(p_org, a.class_id, p_date) r
$function$;

CREATE OR REPLACE FUNCTION public.labour_class_locked(p_org uuid, p_kind text, p_id uuid, p_from date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.labour_cost_attendance_days d
     cross join lateral public.labour_attendance_priced_by(p_org, d.worker_id, d.work_date) x
     where d.org_id = p_org and d.work_date >= p_from
       and case p_kind when 'rate' then x.rate_id = p_id
                       when 'assignment' then x.assignment_id = p_id
                       when 'worker' then d.worker_id = p_id
                       when 'class' then x.class_id = p_id
                       else true end
  ) or exists (
    select 1 from public.headcount_days h
     cross join lateral public.labour_class_rate_for(p_org, h.class_id, h.work_date) r
     where h.org_id = p_org and h.approved_at is not null and h.work_date >= p_from
       and case p_kind when 'rate' then r.id = p_id
                       when 'class' then h.class_id = p_id
                       when 'assignment' then false
                       when 'worker' then false
                       else true end
  )
$function$;

CREATE OR REPLACE FUNCTION public.labour_rate_locked(p_org uuid, p_rate uuid, p_kind text, p_person uuid, p_role text, p_from date)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  select exists (
    select 1 from public.timesheet_entries e
      join public.timesheets t on t.id = e.timesheet_id and t.org_id = p_org and t.status = 'Approved'
     where e.org_id = p_org and e.hours > 0 and e.entry_date >= p_from
       and (case when p_rate is not null then
                   exists (select 1 from public.labour_rate_for(p_org, t.user_id, e.entry_date) x where x.id = p_rate)
                 when p_kind = 'person' then t.user_id = p_person
                 else exists (select 1 from public.profiles pr where pr.id = t.user_id and pr.role::text = p_role) end)
       and (p_rate is not null or exists (select 1 from public.labour_rate_for(p_org, t.user_id, e.entry_date)))
  )
$function$;

CREATE OR REPLACE FUNCTION public.work_order_cost_left_out(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_project_id uuid;
  v_wo_currency text;
  v_proj_currency text;
  v_org_currency text;
  v_erp boolean;
  v_show_prices boolean;
  v_labour_on boolean;
  v_stock_eff date;
  v_fin jsonb;
  v_fin_currency text;
  v_items jsonb;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select w.project_id, w.currency, p.currency
    into v_project_id, v_wo_currency, v_proj_currency
    from public.work_orders w
    join public.projects p on p.id = w.project_id and p.org_id = w.org_id
   where w.id = p_work_order_id and w.org_id = v_org;

  if not found or not public.project_money_in_scope(v_project_id) then   -- mut:pm_scope
    raise exception 'work order not found' using errcode = 'P0002';
  end if;

  v_show_prices := public.actor_may_see_prices_now();   -- mut:hide_prices
  v_erp := public.org_reads_erp_ledger();
  v_labour_on := public.labour_cost_enabled(v_org);
  select s.effective_on into v_stock_eff from public.stock_issue_cost_settings s where s.org_id = v_org;
  select o.default_currency into v_org_currency from public.organizations o where o.id = v_org;
  v_fin := public.get_project_finances(v_project_id)->'actuals';
  v_fin_currency := v_fin->>'currency';

  with proj_purchases as materialized (
    select p.id, p.currency, p.status, p.work_order_id, public.procurement_paid_pre_tax(p) as paid
      from public.procurements p
     where not v_erp
       and p.org_id = v_org and p.project_id = v_project_id
       and p.origin is distinct from 'erp_link'
       and not public.purchase_costs_as_stock(p.id)
  ), paid_purchases as materialized (
    select distinct pay.procurement_id
      from public.payments pay
      join proj_purchases p on p.id = pay.procurement_id
     where pay.org_id = v_org and pay.status = 'Paid'
       and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
  ), linked_pay as (
    select pay.invoice_id,
           sum(pay.amount) as paid,
           bool_or(pay.amount is null or pay.amount::text in ('NaN', 'Infinity', '-Infinity')
                   or pay.currency is distinct from pr.currency) as unreadable
      from public.payments pay
      join proj_purchases pr on pr.id = pay.procurement_id
     where pay.org_id = v_org and pay.invoice_id is not null and pay.status = 'Paid'
       and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.invoice_id
  ), bill_linked as (
    -- The bill-linked share of what direct cost counts, as work_order_cost_amounts (2768 bill_amounts) computes it.
    select i.procurement_id, i.id,
           case when coalesce(lp.unreadable, false) or i.amount is null or i.amount::text in ('NaN', 'Infinity', '-Infinity')
                     or i.currency is distinct from pr.currency then null::numeric
                when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                      - coalesce(i.withheld_amount, 0)) > 0
                then round(lp.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                     / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                         - coalesce(i.withheld_amount, 0)), 2)
                else lp.paid end as share
      from linked_pay lp
      join public.procurement_invoices i on i.id = lp.invoice_id and i.org_id = v_org
      join proj_purchases pr on pr.id = i.procurement_id
  ), purchase_unlinked as (
    -- Paid on the purchase but not linked to a bill: direct cost counts it as the purchase balance (2768 remainders).
    select pr.id as procurement_id, pr.currency,
           case when pr.paid is null or bool_or(b.id is not null and b.share is null) then null::numeric
                else greatest(pr.paid - coalesce(sum(b.share), 0), 0) end as unlinked
      from proj_purchases pr left join bill_linked b on b.procurement_id = pr.id
     group by pr.id, pr.currency, pr.paid
  ), unpaid_bills as (
    select i.id, i.procurement_id, i.currency,
           case
             when i.amount is null or i.amount::text in ('NaN', 'Infinity', '-Infinity')
                  or coalesce(lp.unreadable, false)
                  or (lp.invoice_id is not null and i.currency is distinct from pr.currency) then null::numeric
             else greatest(
               (case when i.tax_treatment = 'inclusive' then round(i.amount - coalesce(i.tax_amount, 0), 2)
                     else round(i.amount, 2) end)
               - coalesce(
                   case
                     when lp.invoice_id is null then 0::numeric
                     when (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                           - coalesce(i.withheld_amount, 0)) > 0
                     then round(lp.paid * (case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end)
                                / (i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                                    - coalesce(i.withheld_amount, 0)), 2)
                     else lp.paid
                   end, 0::numeric),
               0::numeric)
           end as unpaid
      from public.procurement_invoices i
      join proj_purchases pr on pr.id = i.procurement_id
      left join linked_pay lp on lp.invoice_id = i.id
      left join public.purchase_orders po on po.id = i.po_id and po.procurement_id = pr.id and po.org_id = v_org
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1
                    then min(x.work_order_id::text)::uuid end as work_order_id
          from public.procurement_receipts x
         where x.org_id = v_org and x.procurement_id = pr.id and i.po_id is not null and x.po_id = i.po_id
      ) gr on true
      left join lateral (
        select case when bool_and(x.work_order_id is not null) and count(distinct x.work_order_id) = 1
                    then min(x.work_order_id::text)::uuid end as work_order_id
          from public.purchase_requests x
         where x.org_id = v_org and x.procurement_id = pr.id
      ) rq on true
     where i.org_id = v_org and i.voided_at is null
       and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       and coalesce(i.work_order_id, po.work_order_id, gr.work_order_id, rq.work_order_id) = p_work_order_id
       -- Exclude invoices on a purchase already marked Paid via unlinked payment (counted through purchase_balance).
       and not (lp.invoice_id is null and pr.status = 'Paid' and exists (select 1 from paid_purchases pp where pp.procurement_id = pr.id))
  ), unpaid_bills_open as (
    select id, procurement_id, currency, unpaid from unpaid_bills where unpaid is null or unpaid > 0
  ), bill_purchase as (
    -- ponytail: the whole unlinked paid amount is taken off this work order's bills (then its orders), so a purchase split
    -- across work orders is understated here, never double counted; prorate by work order if that ever matters.
    select b.procurement_id, count(*) as cnt, min(b.currency) as currency,
           bool_or(b.unpaid is null) or u.unlinked is null or count(distinct b.currency) > 1
             or bool_or(b.currency is distinct from u.currency) as unreadable,
           greatest(sum(b.unpaid) - coalesce(u.unlinked, 0), 0) as unpaid,                    -- mut:unlinked_cap
           greatest(coalesce(u.unlinked, 0) - coalesce(sum(b.unpaid), 0), 0) as unlinked_left
      from unpaid_bills_open b join purchase_unlinked u on u.procurement_id = b.procurement_id
     group by b.procurement_id, u.unlinked, u.currency
  ), bill_purchase_open as (
    select * from bill_purchase where unreadable or unpaid > 0
  ), open_pos as (
    select po.id, po.procurement_id, po.currency,
           case when po.amount is null or po.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                else round(po.amount, 2) end as amount
      from public.purchase_orders po
      join proj_purchases pr on pr.id = po.procurement_id
     where po.org_id = v_org
       and pr.status not in ('Cancelled', 'Rejected')
       and coalesce(po.erp_docstatus, 1) <> 2 and po.erp_cancelled_at is null
       and po.status in ('Issued', 'Acknowledged', 'Closed')   -- mut:draft_po: a Draft order is not a commitment (as 2768)
       and coalesce(po.work_order_id, pr.work_order_id) = p_work_order_id
       and not exists (
         select 1 from public.procurement_invoices i
          where i.org_id = v_org and i.procurement_id = pr.id
            and (i.po_id = po.id or i.po_id is null)
            and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       )
  ), po_purchase as (
    -- What is still paid but not yet taken by this work order's bills comes off the open orders (no double count).
    select o.procurement_id, count(*) as cnt, min(o.currency) as currency,
           bool_or(o.amount is null) or count(distinct o.currency) > 1 or bool_or(o.currency is distinct from u.currency)
             or u.unlinked is null or (bp.procurement_id is not null and bp.unreadable) as unreadable,
           greatest(sum(o.amount) - case when bp.procurement_id is not null then bp.unlinked_left else coalesce(u.unlinked, 0) end, 0) as amount
      from open_pos o
      join purchase_unlinked u on u.procurement_id = o.procurement_id
      left join bill_purchase bp on bp.procurement_id = o.procurement_id
     group by o.procurement_id, u.unlinked, u.currency, bp.procurement_id, bp.unreadable, bp.unlinked_left
  ), po_purchase_open as (
    select * from po_purchase where unreadable or amount > 0
  ), open_grs as (
    select gr.id
      from public.procurement_receipts gr
      join proj_purchases pr on pr.id = gr.procurement_id
      left join public.purchase_orders po on po.id = gr.po_id and po.org_id = v_org
     where gr.org_id = v_org
       and pr.status not in ('Cancelled', 'Rejected')
       and coalesce(gr.erp_docstatus, 1) <> 2 and gr.erp_cancelled_at is null
       and coalesce(gr.work_order_id, po.work_order_id, pr.work_order_id) = p_work_order_id
       and not exists (
         select 1 from public.procurement_invoices i
          where i.org_id = v_org and i.procurement_id = pr.id
            and (gr.po_id is null or i.po_id is null or i.po_id = gr.po_id)
            and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
       )
       and not exists (select 1 from paid_purchases pp where pp.procurement_id = pr.id)
  ), uncounted_stock_docs as (
    select d.id, -sum(l.value_delta) as val
      from public.stock_documents d
      join public.stock_ledger l on l.document_id = d.id and l.org_id = d.org_id
     where d.org_id = v_org and d.status = 'Posted' and d.work_order_id = p_work_order_id
       and ((d.kind in ('issue', 'return') and d.project_id = v_project_id) or d.kind = 'count')
       and (v_erp or v_stock_eff is null or d.occurred_on < v_stock_eff or v_proj_currency is distinct from v_org_currency)
     group by d.id
    having coalesce(-sum(l.value_delta), 0) <> 0
  ), unapproved_claims as (
    select c.id, c.currency,
           case when c.amount is null or c.amount::text in ('NaN', 'Infinity', '-Infinity') then null::numeric
                else round(c.amount, 2) end as amount
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = v_project_id and c.work_order_id = p_work_order_id
       and c.kind = 'claim'
       and (
         c.status in ('Draft', 'Submitted')
         or (v_erp and c.status in ('Approved', 'Paid') and not exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
         ))
       )
  ), unapproved_labour_rows as (
    select e.id from public.timesheet_entries e
      join public.timesheets t on t.id = e.timesheet_id and t.org_id = e.org_id
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.hours > 0 and t.status <> 'Approved'
    union all
    select a.id from public.attendance_days a
     where a.org_id = v_org and a.project_id = v_project_id and a.work_order_id = p_work_order_id
       and a.status = 'present' and a.approved_at is null and a.timesheet_entry_id is null
       and (coalesce(a.hours, 0) + coalesce(a.overtime_hours, 0)) > 0
    union all
    select h.id from public.headcount_days h
     where h.org_id = v_org and h.work_order_id = p_work_order_id
       and h.approved_at is null and h.head_count > 0
  ), unrated_labour_rows as (
    select e.id from public.timesheet_entries e
      join public.timesheets t on t.id = e.timesheet_id and t.org_id = e.org_id
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.hours > 0 and t.status = 'Approved'
       and (not v_labour_on or not exists (select 1 from public.labour_rate_for(v_org, t.user_id, e.entry_date)))
    union all
    select d.id from public.labour_cost_attendance_days d
     where d.org_id = v_org and d.project_id = v_project_id and d.work_order_id = p_work_order_id
       and (not v_labour_on or not exists (select 1 from public.labour_attendance_priced_by(v_org, d.worker_id, d.work_date)))
    union all
    select h.id from public.headcount_days h
     where h.org_id = v_org and h.work_order_id = p_work_order_id
       and h.approved_at is not null and h.head_count > 0
       and (not v_labour_on or not exists (select 1 from public.labour_class_rate_for(v_org, h.class_id, h.work_date)))
  ), unapproved_equip_rows as (
    select e.id from public.equipment_usage_entries e
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.archived_at is null and e.status not in ('Approved', 'Rejected')
  ), mapped_equip_settings as materialized (
    select v.asset_id, v.rate_unit, v.window_from, v.window_to
      from public.equipment_settings_effective(v_org, null) v
     where v.basis = 'hire_rate'
       and v_fin_currency = v_org_currency
       and exists (
         select 1 from jsonb_array_elements(coalesce(v_fin->'categories', '[]'::jsonb)) c
          where c->>'category' = v.charge_category::text and (c->>'mapped')::boolean
       )
  ), unrated_equip_rows as (
    select e.id from public.equipment_usage_entries e
     where e.org_id = v_org and e.project_id = v_project_id and e.work_order_id = p_work_order_id
       and e.archived_at is null and e.status = 'Approved'
       and not exists (
         select 1 from mapped_equip_settings v
          where v.asset_id = e.asset_id and v.rate_unit = e.unit
            and e.work_date between v.window_from and v.window_to
       )
  ), kinds as (
    select 1 as ord, 'unpaid_bill'::text as kind, coalesce(sum(cnt), 0)::integer as cnt,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then min(currency) end as currency,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then round(sum(unpaid), 2)::text end as total
      from bill_purchase_open
    union all
    select 2, 'purchase_order', coalesce(sum(cnt), 0)::integer,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then min(currency) end,
           case when v_show_prices and count(distinct currency) = 1 and not bool_or(unreadable)
                then round(sum(amount), 2)::text end
      from po_purchase_open
    union all
    select 3, 'goods_receipt', count(*)::integer, null::text, null::text
      from open_grs
    union all
    select 4, 'uncounted_stock', count(*)::integer,
           case when v_show_prices then v_org_currency end,
           case when v_show_prices then round(sum(val), 2)::text end
      from uncounted_stock_docs
    union all
    select 5, 'unapproved_claim', count(*)::integer,
           case when v_show_prices and count(distinct currency) = 1 and count(*) filter (where amount is null) = 0
                then min(currency) end,
           case when v_show_prices and count(distinct currency) = 1 and count(*) filter (where amount is null) = 0
                then round(sum(amount), 2)::text end
      from unapproved_claims
    union all
    select 6, 'unapproved_labour', count(*)::integer, null::text, null::text
      from unapproved_labour_rows
    union all
    select 7, 'unrated_labour', count(*)::integer, null::text, null::text
      from unrated_labour_rows
    union all
    select 8, 'unapproved_equipment', count(*)::integer, null::text, null::text
      from unapproved_equip_rows
    union all
    select 9, 'unrated_equipment', count(*)::integer, null::text, null::text
      from unrated_equip_rows
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'kind', k.kind,
    'count', k.cnt,
    'currency', k.currency,
    'total', k.total
  ) order by k.ord), '[]'::jsonb)
    into v_items
    from kinds k
   where k.cnt > 0;

  return jsonb_build_object(
    'workOrderId', p_work_order_id,
    'pricesHidden', not v_show_prices,
    'labourCostEnabled', v_labour_on,
    'stockIssueCostEnabled', v_stock_eff is not null,
    'items', v_items
  );
end $function$;

create or replace view public.labour_cost_attendance_days with (security_invoker = true) as
  select a.id, a.org_id, a.worker_id, a.project_id, a.work_order_id, a.crew_id, a.work_date,
         a.hours + coalesce(a.overtime_hours, 0) as hours
    from public.attendance_days a
   where a.status = 'present' and a.approved_at is not null
     and a.timesheet_entry_id is null
     and a.hours + coalesce(a.overtime_hours, 0) > 0
     and not exists (select 1 from public.people w
                       join public.timesheets t on t.user_id = w.profile_id and t.org_id = a.org_id and t.status = 'Approved'
                       join public.timesheet_entries e on e.timesheet_id = t.id and e.org_id = a.org_id
                      where w.id = a.worker_id and e.project_id = a.project_id and e.entry_date = a.work_date and e.hours > 0);

drop function public.labour_cost_lines(uuid[], uuid[], date, date, text[], uuid);
drop function public.labour_hour_price(text, numeric, numeric, numeric);
drop function public.labour_own_rate_persons(uuid);
