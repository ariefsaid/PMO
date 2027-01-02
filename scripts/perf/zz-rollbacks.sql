-- Rollback of 3344: puts back the definition of 3111. No table and no right changed.
CREATE OR REPLACE FUNCTION public.get_project_billing(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
with p as (
 select pr.id,pr.org_id,pr.currency,case when pr.tax_treatment='inclusive' then pr.contract_value-coalesce(pr.tax_amount,0) else pr.contract_value end contract_net
 from public.projects pr where pr.id=p_project_id
   and (public.money_read_is_internal() or public.project_money_in_scope(pr.id))   -- mut:pm_scope_billing
), counted as (
 select w.is_down_payment,w.net,w.recovery from public.sales_invoice_work_billed w join p on p.id=w.project_id
 where w.status in ('Submitted','Unpaid','Paid') and w.net is not null and w.currency=p.currency
   and (w.billing_kind='contract' or w.is_down_payment)   -- 3111: Other billing does not use up the contract   -- mut:billing_contract_only
 union all
 select false,ob.claimed_amount,0 from public.opening_balances ob join public.work_orders wo on wo.id=ob.work_order_id join p on p.id=wo.project_id
 where ob.kind='work_order' and ob.reversed_at is null and ob.currency=p.currency
), claims as (
 select pc.id,pc.kind,pc.gross_amount,pc.dp_recovery_amount,pc.work_order_id,si.status
 from public.progress_claims pc left join public.sales_invoices si on si.id=pc.id and si.org_id=pc.org_id
 where pc.project_id=p_project_id and pc.withdrawn_at is null and si.status is distinct from 'Cancelled'
), opening_claimed as (
 select ob.work_order_id,x.boq_item_id,x.claimed_quantity claimed from public.opening_balance_lines x join public.opening_balances ob on ob.id=x.opening_id
 join public.work_orders wo on wo.id=ob.work_order_id where wo.project_id=p_project_id and ob.reversed_at is null and x.claimed_quantity>0
), claimed_line as (
 select boq_item_id,sum(claimed) claimed from (
  select l.boq_item_id,l.quantity claimed from public.progress_claim_lines l join claims c on c.id=l.claim_id
  union all select boq_item_id,claimed from opening_claimed) u group by boq_item_id
), claimed_alloc as (
 select boq_item_id,work_order_id,sum(claimed) claimed from (
  select l.boq_item_id,c.work_order_id,l.quantity claimed from public.progress_claim_lines l join claims c on c.id=l.claim_id where c.work_order_id is not null
  union all select boq_item_id,work_order_id,claimed from opening_claimed) u group by boq_item_id,work_order_id
), latest as (
 select e.id,e.month,e.pct_complete from public.project_progress_entries e where e.project_id=p_project_id
 and e.month<=public.org_current_month((select o.default_timezone from public.organizations o where o.id=(select public.auth_org_id())),now()) order by e.month desc limit 1
), assessed as (select q.boq_item_id,q.quantity_to_date from public.progress_assessment_quantities q join latest l on l.id=q.entry_id),
latest_bast as (
 select distinct on (a.work_order_id) a.work_order_id,a.id,a.is_final
 from public.work_order_acceptances a where a.project_id=p_project_id and a.status='Confirmed'
 order by a.work_order_id,a.confirmed_at desc,a.id desc
), allocation as (
 select wl.boq_item_id,wl.work_order_id,wl.quantity,wo.status,
   coalesce(ca.claimed,0) claimed,al.quantity accepted,coalesce(lb.is_final,false) final
 from public.work_order_lines wl join public.work_orders wo on wo.id=wl.work_order_id
 left join claimed_alloc ca on ca.boq_item_id=wl.boq_item_id and ca.work_order_id=wl.work_order_id
 left join latest_bast lb on lb.work_order_id=wl.work_order_id
 left join public.work_order_acceptance_lines al on al.acceptance_id=lb.id and al.boq_item_id=wl.boq_item_id
 where wl.org_id=(select public.auth_org_id()) and wo.project_id=p_project_id and wo.status<>'Cancelled'
), alloc_agg as (
 select a.boq_item_id,
  sum(a.quantity) filter (where a.status in ('Issued','Closed')) ordered_quantity,
  sum(a.quantity) filter (where a.status='Issued') issued_ordered,
  sum(a.accepted) filter (where a.final and a.status='Closed') closed_final,
  sum(a.accepted) filter (where a.accepted is not null) accepted_quantity,
  jsonb_agg(jsonb_build_object('work_order_id',a.work_order_id,'boq_item_id',a.boq_item_id,'quantity',a.quantity,'claimed_quantity',a.claimed,'accepted_quantity',a.accepted,'final',a.final) order by a.work_order_id) allocations
 from allocation a group by a.boq_item_id
), agg as (
 select b.id,b.earning_basis,b.line_no,b.created_at,b.quantity contract_quantity,b.rate,
  coalesce(aa.ordered_quantity,0) ordered_quantity,
  coalesce(aa.issued_ordered,0) issued_ordered,
  coalesce(aa.closed_final,0) closed_final,
  coalesce(aa.accepted_quantity,0) accepted_quantity,
  coalesce(cl.claimed,0) claimed_quantity,a.quantity_to_date assessed_quantity,
  coalesce(aa.allocations,'[]'::jsonb) allocations
 from public.boq_items b left join claimed_line cl on cl.boq_item_id=b.id left join assessed a on a.boq_item_id=b.id
 left join alloc_agg aa on aa.boq_item_id=b.id where b.project_id=p_project_id
), earned as (select * from public.project_line_earned(p_project_id)), lines as (
 select a.*,coalesce(e.earned_quantity,0) earned_quantity,
  a.contract_quantity-a.issued_ordered-a.closed_final contract_balance
 from agg a left join earned e on e.boq_item_id=a.id
)
select jsonb_build_object(
 'currency',p.currency,'contract_net',p.contract_net,
 'work_billed',coalesce((select sum(net+recovery) from counted where not is_down_payment),0),
 'dp_billed',coalesce((select sum(net) from counted where is_down_payment),0),
 'dp_recovered',coalesce((select sum(recovery) from counted where not is_down_payment),0),
 'not_submitted',coalesce((select sum(gross_amount-dp_recovery_amount) from claims where status is null or status='Draft'),0),
 'assessment',(select jsonb_build_object('month',l.month,'pct_complete',l.pct_complete) from latest l),
 'earned_value',coalesce((select sum(earned_value) from earned),0),
 'boq',coalesce((select jsonb_agg(jsonb_build_object('boq_item_id',id,'claimed_quantity',claimed_quantity,'assessed_quantity',assessed_quantity,
   'earning_basis',earning_basis,'line_no',line_no,'ordered_quantity',ordered_quantity,'accepted_quantity',accepted_quantity,'closed_final',closed_final,
   'earned_quantity',earned_quantity,'contract_balance',contract_balance,'allocations',allocations) order by line_no nulls last,created_at,id)
   from lines),'[]'::jsonb)) from p
$function$;
;
-- Rollback of 3343: puts back the definition of 3122. No table and no right changed.
CREATE OR REPLACE FUNCTION public.get_management_pack(p_from date DEFAULT NULL::date, p_to date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
declare
  v_org    uuid := public.auth_org_id();
  v_tz     text;
  v_cur    text;
  v_to     date;
  v_from   date;
  v_result jsonb;
begin
  if v_org is null or not public.is_active_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  -- 2911: company-wide figures stay with Finance, Executive and Admin; the Operational Manager reads per-project money only.
  if public.actor_built_in_role() = 'operational_manager' then                                     -- mut:opm_pack
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(o.default_timezone, 'UTC'), o.default_currency
    into v_tz, v_cur
    from public.organizations o where o.id = v_org;

  v_to   := coalesce(date_trunc('month', p_to)::date, public.org_current_month(v_tz, now()));
  v_from := coalesce(date_trunc('month', p_from)::date, date_trunc('year', v_to)::date);

  if v_from > v_to or v_from < (v_to - interval '23 months')::date then
    raise exception 'the management pack covers 1 to 24 months: the start month must be on or before the as-at month and at most 23 months before it'
      using errcode = '22023';
  end if;

  with counted as (
    -- ⚑ 0251: billed work from the shared view (was a direct read of sales_invoices with its own net-of-tax CASE).
    select w.project_id, w.currency,
           date_trunc('month', w.invoice_date)::date as month,
           w.net + w.recovery as net, w.billing_kind
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and w.net is not null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
       and not w.is_down_payment
  ),
  unpriced as (
    -- ⚑ 0908: a dated work invoice with no net (no amount, or no tax basis) is billed work of unknown value.
    select w.currency, date_trunc('month', w.invoice_date)::date as month, count(*)::int as invoice_count
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and w.net is null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
       and not w.is_down_payment
     group by w.currency, date_trunc('month', w.invoice_date)::date
  ),
  unpriced_by_project as (
    -- ⚑ 3122: the same invoices with their project, so a project row can say that its figure is unknown.   -- mut:unpriced_project
    select w.project_id, w.currency, date_trunc('month', w.invoice_date)::date as month, count(*)::int as invoice_count
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and w.net is null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
       and not w.is_down_payment
     group by w.project_id, w.currency, date_trunc('month', w.invoice_date)::date
  ),
  in_window as (
    select project_id, currency, month, sum(net) as net, count(*)::int as invoice_count,
           -- 3111: the Other billing inside net; it is revenue but does not use up the contract   -- mut:pack_contract_only
           coalesce(sum(net) filter (where billing_kind = 'other'), 0) as other_net,
           count(*) filter (where billing_kind = 'other')::int as other_count
      from counted where month >= v_from
     group by project_id, currency, month
  ),
  before_window as (
    select project_id, currency, sum(net) as net, count(*)::int as invoice_count,
           coalesce(sum(net) filter (where billing_kind = 'other'), 0) as other_net,
           count(*) filter (where billing_kind = 'other')::int as other_count
      from counted where month < v_from
     group by project_id, currency
  ),
  proj as (
    select p.id, p.name, p.pmo_project_number, p.code, p.status::text as status, p.currency,
           case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0)
                else p.contract_value end as contract_net,
           p.start_date, p.end_date, p.project_manager_id, pm.full_name as project_manager_name, c.name as client_name,
           -- ⚑ 0919: the Contract on hand set (on-hand status, not archived); false for a project returned only
           -- because it was billed in the window. Left to bill counts only these.
           (p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out') and p.archived_at is null) as on_hand
      from public.projects p
      left join public.companies c on c.id = p.client_id
      left join public.profiles pm on pm.id = p.project_manager_id
     where p.org_id = v_org
       and (   (p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out') and p.archived_at is null)
            or exists (select 1 from in_window w where w.project_id = p.id))
  ),
  months as (
    select m::date as month, ((m + interval '1 month')::date)::timestamp at time zone v_tz as ts
      from generate_series(v_from - interval '1 month', v_to, interval '1 month') as m
  ),
  ev_proj as (
    select p.id from proj p where exists (select 1 from public.boq_items b where b.project_id = p.id)
  ),
  latest_entry as (
    select distinct on (e.project_id, m.month) e.project_id, m.month, e.id
      from public.project_progress_entries e
      join ev_proj on ev_proj.id = e.project_id
      join months m on e.month <= m.month
     order by e.project_id, m.month, e.month desc
  ),
  assessed as (
    select le.project_id, le.month, q.boq_item_id, q.quantity_to_date
      from latest_entry le
      join public.progress_assessment_quantities q on q.entry_id = le.id
  ),
  latest_bast as (
    select distinct on (a.project_id, m.month, a.work_order_id) a.project_id, m.month, a.work_order_id, a.id, a.is_final
      from public.work_order_acceptances a
      join ev_proj on ev_proj.id = a.project_id
      join months m on a.confirmed_at < m.ts
     where a.status = 'Confirmed'
     order by a.project_id, m.month, a.work_order_id, a.confirmed_at desc, a.id desc
  ),
  allocation as (
    select wo.project_id, m.month, wl.boq_item_id, wl.quantity, wo.status, wo.closing_acceptance_id,
           al.quantity as accepted, coalesce(lb.is_final, false) as final
      from public.work_order_lines wl
      join public.work_orders wo on wo.id = wl.work_order_id
      join ev_proj on ev_proj.id = wo.project_id
     cross join months m
      left join latest_bast lb on lb.work_order_id = wl.work_order_id and lb.project_id = wo.project_id and lb.month = m.month
      left join public.work_order_acceptance_lines al on al.acceptance_id = lb.id and al.boq_item_id = wl.boq_item_id
     where wl.org_id = v_org and wo.status <> 'Cancelled'
  ),
  alloc_agg as (
    -- the cutoff is never null here, so a closed work order counts as ordered only when its latest acceptance is final
    select x.project_id, x.month, x.boq_item_id,
           sum(x.accepted) filter (where x.final and x.status = 'Closed') as closed_final,
           sum(x.quantity) filter (where x.status = 'Closed' and x.closing_acceptance_id is not null and x.final) as closed_ordered
      from allocation x
     group by x.project_id, x.month, x.boq_item_id
  ),
  earned as (
    -- ⚑ 0810, 3019: projects with contract lines recognise per-line earned value as at the end of each month from the
    -- month before the window, the project_line_earned formula (2802) for every project and month in one pass.
    -- The formula is copied, not shared: project_line_earned(p, null) means now with no cutoff. The pgTAP reference test guards drift.
    select g.project_id, g.month, coalesce(sum(round(g.earned_quantity * g.rate, 2)), 0) as earned_value
      from (
        select b.project_id, m.month, b.rate,
               coalesce(aa.closed_final, 0)
                 + least(greatest(coalesce(a.quantity_to_date, 0) - coalesce(aa.closed_ordered, 0), 0),
                         greatest(b.quantity - coalesce(aa.closed_final, 0), 0)) as earned_quantity
          from public.boq_items b
          join ev_proj on ev_proj.id = b.project_id
         cross join months m
          left join assessed a on a.project_id = b.project_id and a.month = m.month and a.boq_item_id = b.id
          left join alloc_agg aa on aa.project_id = b.project_id and aa.month = m.month and aa.boq_item_id = b.id
      ) g
     group by g.project_id, g.month
  ),
  invoice_counts as (
    -- ⚑ 3019: submitted invoices per project and currency (all dates, paired ERP copies out), as the page counted them.
    select i.project_id, coalesce(i.currency, '') as currency, count(*)::int as invoice_count
      from public.sales_invoices i
     where i.org_id = v_org
       and i.status in ('Submitted', 'Unpaid', 'Paid')
       and i.paired_erp_invoice_id is null
     group by i.project_id, coalesce(i.currency, '')
  ),
  progress as (
    select e.project_id, e.month, e.pct_complete, e.entered_at, pr.full_name as entered_by_name
      from public.project_progress_entries e
      join proj on proj.id = e.project_id
      left join public.profiles pr on pr.id = e.entered_by
     where e.month <= v_to
       and (   e.month >= v_from
            or e.month = (select max(e2.month) from public.project_progress_entries e2
                           where e2.project_id = e.project_id and e2.month < v_from))
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'timezone', v_tz,
    'org_currency', v_cur,
    -- ⚑ 0251: an undated down-payment invoice is not undated WORK.
    'undated_invoice_count', (select count(*)::int from public.sales_invoice_work_billed w
                               where w.org_id = v_org and w.status in ('Submitted', 'Unpaid', 'Paid')
                                 and w.net is not null and w.invoice_date is null and not w.is_down_payment),
    'projects', coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.id) from proj x), '[]'::jsonb),
    'invoiced', coalesce((select jsonb_agg(to_jsonb(w) order by w.month, w.project_id, w.currency)
                            from in_window w
                           where w.project_id is null or w.project_id in (select id from proj)), '[]'::jsonb),
    'invoiced_before', coalesce((select jsonb_agg(to_jsonb(b) order by b.project_id, b.currency)
                                   from before_window b
                                  where b.project_id is null or b.project_id in (select id from proj)), '[]'::jsonb),
    -- ⚑ 0908: billed work before the window on projects the pack does not list (closed or archived, no
    -- billing in the window), per currency, so all-history and opening billed work count every project.
    'invoiced_history', coalesce((select jsonb_agg(jsonb_build_object('currency', h.currency, 'net', h.net, 'invoice_count', h.invoice_count)
                                                   order by h.currency)
                                    from (select b.currency, sum(b.net) as net, sum(b.invoice_count)::int as invoice_count
                                            from before_window b
                                           where b.project_id is not null and b.project_id not in (select id from proj)
                                           group by b.currency) h), '[]'::jsonb),
    -- ⚑ 0908: dated work invoices without a net, by currency and month, through the as-at month.
    'unpriced', coalesce((select jsonb_agg(to_jsonb(u) order by u.currency, u.month) from unpriced u), '[]'::jsonb),
    -- ⚑ 3122: those invoices per listed project (null = no project), as the priced ones are listed under 'invoiced'.
    'unpriced_by_project', coalesce((select jsonb_agg(to_jsonb(u) order by u.month, u.project_id, u.currency)
                                       from unpriced_by_project u
                                      where u.project_id is null or u.project_id in (select id from proj)), '[]'::jsonb),
    'progress', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from progress g), '[]'::jsonb),
    'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb),
    'invoice_counts', coalesce((select jsonb_agg(to_jsonb(c) order by c.project_id nulls last, c.currency) from invoice_counts c), '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $function$;
;
-- Rollback of 3342: puts back the definition of 3309. No table and no right changed.
create or replace function public.get_work_order_performance(p_project_id uuid, p_as_of date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_role public.user_role := public.auth_role();
  v_tz text;
  v_cur text;
  v_enabled boolean; v_low numeric; v_high numeric;
  v_asof date;
  v_total integer;
  v_rows jsonb;
  v_limit constant integer := 500;
begin
  perform public.assert_not_light();
  if v_org is null or auth.uid() is null or not public.is_active_member() then
    raise exception 'active organization required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if v_role not in ('Admin', 'Executive', 'Finance', 'Project Manager')
     or not public.dsr_may_see_revenue(p_project_id) then
    raise exception 'you cannot read revenue and cost on this project' using errcode = '42501';
  end if;

  select o.performance_indices_enabled, o.performance_band_low, o.performance_band_high,
         coalesce(o.default_timezone, 'UTC')
    into v_enabled, v_low, v_high, v_tz
    from public.organizations o where o.id = v_org;
  if not coalesce(v_enabled, false) then
    return jsonb_build_object('enabled', false);
  end if;

  select default_currency into v_cur from public.organizations where id = v_org;
  v_asof := coalesce(p_as_of, public.native_org_today(v_org));
  select count(*)::integer into v_total from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org;

  with cost_source as materialized (
    select * from public.work_order_cost_amounts(p_project_id)
  ), ends as materialized (                        -- the last day that the figure of each work order holds
    select w.id, case when w.status = 'Closed' and w.closed_at is not null
                      then least(v_asof, (w.closed_at at time zone v_tz)::date) else v_asof end as eff
      from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org
  ), bought as materialized (                      -- 3309: the purchase rows that count on that day. A row without a date counts, and makes the cost incomplete
    select c.source, c.record_id from cost_source c join ends e on e.id = c.work_order_id
     where c.source in ('vendor_bill', 'stock_document', 'purchase_balance') and c.reason in ('counted', 'unresolved-direct')
       and c.amount::numeric is distinct from 0 and (c.occurred_on is null or c.occurred_on <= e.eff)      -- mut:link_wo_as_of
  ), carried as materialized (                     -- 3309: the claim lines that add nothing on that day
    select o.line_id from public.claim_lines_in_work_order_cost(p_project_id, array(select b.record_id from bought b where b.source <> 'purchase_balance'),
                                                                array(select b.record_id from bought b where b.source = 'purchase_balance')) o
  ), costs as materialized (
    select c.work_order_id, c.occurred_on, c.currency, c.amount, c.reason
      from cost_source c
     where c.work_order_id is not null and c.reason in ('counted', 'unresolved-direct')
       and c.source <> 'expense_claim'
       and not (v_role = 'Project Manager' and c.reason = 'counted'
                and c.source in ('timesheet_entry','attendance_day','headcount_day'))
    union all
    -- Preserve the public claim total while allocating it to the expense days internally.
    select c.work_order_id, coalesce(l.expense_date, public.native_org_date(ec.org_id, ec.created_at)),
           c.currency, case when l.id is null then c.amount else l.amount::text end,
           case when c.reason = 'counted-with-purchase' then 'counted' else c.reason end
      from cost_source c
      join public.expense_claims ec on ec.id = c.record_id and ec.org_id = v_org
      left join public.expense_claim_lines l on l.claim_id = ec.id and l.org_id = ec.org_id
     where c.source = 'expense_claim' and c.work_order_id is not null
       and c.reason in ('counted', 'unresolved-direct', 'counted-with-purchase')                           -- mut:link_wo_recovered. The cost read decides for all dates
       and (l.id is null or l.id not in (select x.line_id from carried x))                                 -- mut:link_wo_performance
    union all
    -- Only this internal calculation uses dated labour rows. The response exposes work-order totals only.
    select l.work_order_id, l.entry_date, v_cur, l.amount::text, 'counted'
      from public.labour_cost_priced_lines(p_project_id) l
     where v_role = 'Project Manager' and l.work_order_id is not null
    union all
    select l.work_order_id, l.occurred_on, v_cur, l.amount::text, 'counted'
      from public.labour_cost_class_lines(p_project_id) l
     where v_role = 'Project Manager' and l.work_order_id is not null and l.amount is not null
  ), wos as (
    select w.id, w.wo_number, w.title, w.status, w.currency, w.start_date, w.end_date, w.created_at,
           b.order_net as bac, e.eff
      from public.work_orders w
      join ends e on e.id = w.id
      join public.work_order_billing b on b.work_order_id = w.id and b.org_id = v_org
     where w.project_id = p_project_id and w.org_id = v_org
     order by w.wo_number nulls last, w.created_at, w.id
     limit v_limit
  ), per as (
    select w.*,
      (select coalesce(sum(l.frozen_amount), 0) from public.dsr_progress_lines l
         join public.daily_site_reports d on d.id = l.report_id
        where d.work_order_id = w.id and d.status = 'validated' and d.superseded_at is null
          and d.archived_at is null and d.work_date <= w.eff) as ev,
      (select count(*)::integer from public.dsr_progress_lines l
         join public.daily_site_reports d on d.id = l.report_id
        where d.work_order_id = w.id and d.status = 'validated' and d.superseded_at is null
          and d.archived_at is null and d.work_date <= w.eff and l.frozen_amount is null) as unrated,
      exists (select 1 from costs c where c.work_order_id = w.id and c.reason = 'counted'
                 and (c.occurred_on is null or c.occurred_on <= w.eff) and c.currency is distinct from w.currency) as other_ccy,
      exists (select 1 from costs c where c.work_order_id = w.id
                 and ((c.reason = 'unresolved-direct')
                      or (c.reason = 'counted' and (c.occurred_on is null or c.amount is null)))) as incomplete,
      (select count(*)::integer from costs c where c.work_order_id = w.id and c.reason = 'counted' and c.occurred_on is null) as undated,
      (select coalesce(sum(c.amount::numeric), 0) from costs c where c.work_order_id = w.id and c.reason = 'counted'
          and c.occurred_on <= w.eff and c.currency = w.currency and c.amount is not null) as ac
    from wos w
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'work_order_id', p.id, 'wo_number', p.wo_number, 'title', p.title, 'status', p.status, 'currency', p.currency,
      'as_of', p.eff, 'start_date', p.start_date, 'end_date', p.end_date,
      'bac', case when p.status in ('Issued', 'Closed') then p.bac::numeric(16,2)::text end,
      'ev',  case when p.status in ('Issued', 'Closed') then p.ev::numeric(16,2)::text end,
      'unrated_lines', case when p.status in ('Issued', 'Closed') then p.unrated else 0 end,
      'pv',  case when p.status in ('Issued', 'Closed') and p.start_date is not null and p.end_date is not null
                   and p.end_date >= p.start_date
                  then (case when v_asof < p.start_date then 0::numeric
                             else round(p.bac * (least(v_asof, p.end_date) - p.start_date + 1)
                                        / (p.end_date - p.start_date + 1), 2) end)::numeric(16,2)::text end,
      'ac',  case when p.status in ('Issued', 'Closed') and not p.other_ccy and not p.incomplete then p.ac::numeric(16,2)::text end,
      'ac_status', case when p.other_ccy then 'not_comparable' when p.incomplete then 'incomplete' else 'complete' end,
      'undated_cost_lines', p.undated
    ) order by p.wo_number nulls last, p.created_at, p.id), '[]'::jsonb)
    into v_rows from per p;

  return jsonb_build_object(
    'enabled', true, 'as_of', v_asof,
    'bands', jsonb_build_object('low', v_low::numeric(3,2)::text, 'high', v_high::numeric(3,2)::text),
    'truncated', v_total > v_limit, 'omitted', greatest(v_total - v_limit, 0),
    'rows', v_rows);
end $function$;
;
-- Rollback of 3341: puts back the definition of 3306. No table and no right changed.
create or replace function public.get_executive_dashboard()
 RETURNS json
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $function$
begin
  return (
  with flag as materialized (                         -- 0656: the org's ledger basis is read once, not once per project and column
    select public.org_reads_erp_ledger() as erp,
           coalesce(public.holds_spend_approval_authority(public.auth_role()), false) as holds
  ),
  pma as materialized (                               -- 0376: one org-wide actuals read; 0656: only when the ledger is the basis
    select * from public.project_mapped_actuals_all(null) where (select erp from flag)
  ),
  pma_p as (
    select project_id, count(*) as n, bool_and(mapped and actuals_to_date is not null) as all_ok,
      sum(actuals_to_date) as actual_sum,
      (count(*) filter (where mapped and actuals_to_date is not null))::int as cov_count,
      (count(*) filter (where mapped))::int as cov_total
    from pma group by project_id
  ),
  pmo as materialized (                               -- 0770: the PMO spent/committed positions for every project in one pass, not one call per project
    select * from public.project_pmo_positions(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) where not (select erp from flag)
  ),
  on_orders as materialized (                         -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, sum(o.amount) as amount from public.claims_on_open_orders(coalesce((select array_agg(x.id) from public.projects x where x.archived_at is null), '{}')) o where not (select erp from flag) group by o.project_id
  ),
  av as (                                             -- latest Active budget version per project (its currency)
    select distinct on (v.project_id) v.project_id, v.currency as budget_currency
    from public.budget_versions v where v.status = 'Active'
    order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ),
  ab as (
    select v.project_id, sum(li.budgeted_amount) as active_budget
    from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
    where v.status = 'Active' group by v.project_id
  ),
  cat_cov as (                                        -- Active-budget categories vs. mapped, read ledger categories
    select r.project_id, count(r.category) as n, count(ok.category) as n_ok
    from (select distinct v.project_id, li.category
            from public.budget_versions v join public.budget_line_items li on li.budget_version_id = v.id
           where v.status = 'Active') r
    left join (select project_id, category from pma where mapped and actuals_to_date is not null) ok
      on ok.project_id = r.project_id and ok.category = r.category
    group by r.project_id
  ),
  active as (
    select * from public.projects where status = 'Ongoing Project' and archived_at is null
  ),
  billed_work as materialized (
    select si.project_id,si.currency,sum(w.net+w.recovery) as revenue,
      count(*) filter(where w.net is null or w.recovery is null
        or w.net::text in ('NaN','Infinity','-Infinity')
        or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work
    from public.sales_invoice_work_billed w
    join public.sales_invoices si on si.id=w.id and si.org_id=w.org_id
    where si.org_id=(select public.auth_org_id()) and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1)<>2 and si.erp_cancelled_at is null and not w.is_down_payment
    group by si.project_id,si.currency
  ),
  project_money_raw as (
    select p.id, p.org_id, p.name, p.status, p.currency, p.contract_value,
      case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0) else p.contract_value end as contract_net,
      ab.active_budget, av.budget_currency, (av.project_id is not null) as has_active,
      case when f.erp then o.default_currency else p.currency end as actual_currency,
      case when not f.erp then pmo.spent_complete
        -- 0381 (#1374): no Active budget → the project header's rule: every cost category mapped and read.
        when av.project_id is null then (coalesce(pp.n, 0) > 0 and pp.all_ok) and f.holds
        else coalesce(cc.n > 0 and cc.n = cc.n_ok, false) end as actual_complete,
      case when f.erp then (case when o.default_currency = p.currency then pp.actual_sum else null end)
           else pmo.spent end as actual,
      case when f.erp then null else pmo.committed end as committed,
      coalesce(oo.amount, 0) as on_open_orders,
      case when f.erp then true else coalesce(pmo.committed_complete, false) end as committed_complete,
      case when f.erp then coalesce(pp.cov_count, 0) else 1 end as actual_coverage_count,
      case when f.erp then coalesce(pp.cov_total, 0) else 1 end as actual_coverage_total,
      f.erp as ledger_owned
    from public.projects p
    cross join flag f
    left join public.organizations o on o.id = p.org_id
    left join av on av.project_id = p.id
    left join ab on ab.project_id = p.id
    left join pma_p pp on pp.project_id = p.id
    left join cat_cov cc on cc.project_id = p.id
    left join pmo on pmo.project_id = p.id
    left join on_orders oo on oo.project_id = p.id
    where p.archived_at is null
  ),
  project_money as (
    select r.*,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)-r.actual
      end as realized_margin,
      case when b.project_id is null or coalesce(b.missing_work,0)>0 or r.actual is null or not r.actual_complete or r.actual_currency <> r.currency then null
        else coalesce(b.revenue,0)
      end as known_billed_revenue
    from project_money_raw r left join billed_work b on b.project_id=r.id and b.currency=r.currency   -- one row per project and currency
  ),
  on_hand as (
    select p.* from project_money p where p.status::text=any(public.on_hand_project_statuses())
  ),
  on_hand_currency as (
    select currency, sum(contract_net) as contract_value,
      sum(actual) filter(where actual_currency=currency and actual_complete) as actual_known,
      sum(contract_net - actual) filter(where actual_currency=currency and actual_complete) as contract_remaining,
      sum(actual_coverage_count) as actual_coverage_count,
      sum(actual_coverage_total) as actual_coverage_total,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency) as actual_project_count,
      count(*) as actual_project_total,
      sum(realized_margin) as realized_margin_known,
      sum(known_billed_revenue) as known_billed_revenue,
      count(*) filter (where actual is null or not actual_complete or actual_currency<>currency or realized_margin is null) as unknown_projects
    from on_hand group by currency
  ),
  pipeline as (
    select p.*, coalesce((select c.win_probability from public.pipeline_stage_config c where c.status=p.status),0) as win_prob,
      ab.active_budget
    from public.projects p left join ab on ab.project_id = p.id
    where p.status::text=any(public.pipeline_project_statuses()) and p.archived_at is null
  ),
  pipeline_currency as (
    select currency, sum(contract_value) as total_value,
      sum(contract_value*go_probability*get_probability) as weighted_value,
      sum(case when active_budget > 0 then contract_value-active_budget else null end) as forecast_margin,
      count(*) filter(where active_budget is null or active_budget<=0) as no_active_budget
    from pipeline group by currency
  ),
  active_currency as (select currency,sum(contract_value) as contract_value from active group by currency),
  delivery_risk_basis as (
    select p.* from project_money_raw p
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  delivery_risk_summary as (
    select count(*)::int as active_delivery_projects,
      count(*) filter (where actual is not null and actual_complete and actual_currency=currency)::int as active_delivery_actual_project_count,
      count(*)::int as active_delivery_actual_project_total,
      coalesce(sum(actual_coverage_count),0)::int as active_delivery_actual_coverage_count,
      coalesce(sum(actual_coverage_total),0)::int as active_delivery_actual_coverage_total,
      count(*) filter (where active_budget is null or active_budget <= 0
        or not actual_complete or actual is null
        or not committed_complete
        or actual_currency is distinct from budget_currency
        or actual_currency is distinct from currency)::int as risk_unchecked_projects
    from delivery_risk_basis
  ),
  attention as (
    select count(*)::int as n from project_money_raw r
    where r.status::text=any(public.active_delivery_project_statuses())
      and r.has_active and r.budget_currency = r.currency and r.actual_complete and r.committed_complete
      -- 0700: budget consumption. A PMO-basis figure is spent + open commitment (one order total, never twice);
      -- a ledger org keeps its ledger Actual. A NULL either side leaves the ratio NULL, i.e. not at risk.
      and (case when r.ledger_owned then r.actual else r.actual + r.committed - r.on_open_orders end)   -- mut:link_used_risk
        / nullif(r.active_budget,0) >= 0.9
  ),
  -- 0732 (#1418): the attention ranking. "Today" is the org-local day (0441's inline rule), so an item is overdue
  -- on the same calendar day every screen calls it overdue.
  org_day as materialized (
    select public.org_today(public.auth_org_id()) as today
  ),
  -- Overdue tasks: the whats_overdue rule (agent-chat/overdue.ts) — open status, end_date before today, live row,
  -- and a leaf (#2807): a parent's own status and due date feed no figure.
  overdue_task_counts as (
    select t.project_id, count(*)::int as n
    from public.tasks t cross join org_day d
    where t.status in ('To Do','In Progress','Blocked')
      and t.end_date is not null and t.end_date < d.today
      and t.tombstoned_at is null and t.archived_at is null
      and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    group by t.project_id
  ),
  -- Milestone progress as get_project_milestones derives it (#2807: leaves only; archived tasks excluded).
  milestone_progress as (
    select m.id, m.project_id, m.target_date,
      coalesce(m.input_pct,
               count(t.id) filter (where t.status = 'Done') * 100.0 / nullif(count(t.id), 0),
               0) as effective_pct,
      count(t.id)::int as task_count
    from public.project_milestones m
    left join lateral (
      select t.id, t.status from public.tasks t
      where t.milestone_id = m.id and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
      union
      select t.id, t.status from public.task_groups g
      join public.tasks t on t.task_group_id = g.id
      where g.milestone_id = m.id and g.archived_at is null and t.archived_at is null
        and not exists (select 1 from public.tasks c where c.parent_task_id = t.id and c.archived_at is null and c.tombstoned_at is null)
    ) t on true
    where m.target_date is not null
    group by m.id
  ),
  -- Overdue milestone: the project-detail rule — target date past, effective % under 100, and the phase started.
  overdue_milestone_counts as (
    select mp.project_id, count(*)::int as n
    from milestone_progress mp cross join org_day d
    where mp.target_date < d.today
      and mp.effective_pct < 100
      and (mp.effective_pct > 0 or mp.task_count > 0)
    group by mp.project_id
  ),
  -- Overdue client invoices: the AR due-date rule (revenueDisplay.deriveArDueDate) over the open, unpaired rows.
  invoice_due as (
    select si.project_id,
      case when si.received_date is not null then si.received_date + coalesce(c.erp_payment_terms_days, 30)
           when si.erp_due_date is not null then si.erp_due_date
           else si.invoice_date + coalesce(c.erp_payment_terms_days, 30) end as due_date
    from public.sales_invoices si
    left join public.companies c on c.id = si.customer_id and c.org_id = si.org_id
    where si.status in ('Submitted','Unpaid') and si.paired_erp_invoice_id is null
      -- 3115: a credit note or a settled balance (zero or below) is never overdue; an unknown balance still counts.
      and (si.erp_outstanding_amount is null or round(si.erp_outstanding_amount, 2) > 0)
      -- 3115: a balance that is only retention still held is not due (#2625), the same rule as my_home_needs. The ERP invoice reads the retention of its paired PMO claim.
      and not exists (select 1 from public.claim_retention cr
        where cr.org_id = si.org_id and cr.held > 0 and round(cr.held, 2) >= round(si.erp_outstanding_amount, 2)
          and cr.claim_id = coalesce((select pmo.id from public.sales_invoices pmo where pmo.paired_erp_invoice_id = si.id and pmo.org_id = si.org_id limit 1), si.id))
  ),
  overdue_invoice_counts as (
    select i.project_id, count(*)::int as n
    from invoice_due i cross join org_day d
    where i.project_id is not null and i.due_date is not null and i.due_date < d.today
    group by i.project_id
  ),
  -- Waiting approvals: the project-scoped pending queues (a Requested procurement, a Submitted expense claim).
  approval_queue as (
    select q.project_id, sum(q.n)::int as n from (
      select pr.project_id, count(*) as n from public.procurements pr
       where pr.status = 'Requested' and pr.project_id is not null
       group by pr.project_id
      union all
      select ec.project_id, count(*) as n from public.expense_claims ec
       where ec.status = 'Submitted' and ec.project_id is not null
       group by ec.project_id
    ) q group by q.project_id
  ),
  -- The active population the screen lists (the active delivery set — the FE's ACTIVE_PROJECT_STATUSES, so Close
  -- Out is NOT in it), with each signal and the budget-consumption ratio on the same guards as the at-risk rule
  -- (null when it cannot be compared).
  attention_basis as (
    select p.id,
      coalesce(ot.n, 0) as overdue_tasks,
      coalesce(om.n, 0) as overdue_milestones,
      coalesce(oi.n, 0) as overdue_invoices,
      coalesce(aq.n, 0) as waiting_approvals,
      case when p.has_active and p.active_budget > 0
             and p.budget_currency = p.currency
             and p.actual_currency = p.currency
             and p.actual_complete and p.committed_complete
           then (case when p.ledger_owned then p.actual else p.actual + p.committed - p.on_open_orders end) / p.active_budget   -- mut:link_used_ratio
      end as budget_used_ratio
    from project_money p
    left join overdue_task_counts ot on ot.project_id = p.id
    left join overdue_milestone_counts om on om.project_id = p.id
    left join overdue_invoice_counts oi on oi.project_id = p.id
    left join approval_queue aq on aq.project_id = p.id
    where p.status::text = any(public.active_delivery_project_statuses())
  ),
  attention_scored as (
    select b.*, (b.overdue_tasks + b.overdue_milestones + b.overdue_invoices) as overdue_items
    from attention_basis b
  ),
  attention_ranked as (
    select s.*,
      (case when s.overdue_items > 0 then 1 else 0 end)
      + (case when s.budget_used_ratio > 1 then 1 else 0 end)
      + (case when s.waiting_approvals > 0 then 1 else 0 end) as attention_signals
    from attention_scored s
  )
  select json_build_object(
    'active_projects',(select count(*) from active),
    'total_contract_value',case when (select count(*) from active_currency)<=1
      then (select sum(contract_value) from active_currency) else null end,
    'total_contract_value_by_currency',coalesce((select json_object_agg(currency,contract_value) from active_currency),'{}'::json),
    'on_hand_value',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_value) from on_hand_currency) else null end,
    'on_hand_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from on_hand_currency c),'[]'::json),
    'on_hand_contract_remaining',case when (select count(*) from on_hand_currency)<=1
      then (select sum(contract_remaining) from on_hand_currency) else null end,
    'on_hand_margin',case when (select count(*) from on_hand_currency)=0 then 0
      when (select count(*) from on_hand_currency)=1
      then (select case when contract_value<>0 then contract_remaining/contract_value else null end from on_hand_currency)
      else null end,
    'on_hand_realized_margin',case when (select count(*) from on_hand_currency)<=1 then (select sum(realized_margin_known) from on_hand_currency) else null end,
    'on_hand_realized_margin_by_currency',coalesce((select json_agg(json_build_object('currency',currency,'known_amount',realized_margin_known,'known_billed_revenue',known_billed_revenue,'unknown_projects',unknown_projects) order by currency) from on_hand_currency),'[]'::json),
    'on_hand_actual_known',case when (select count(*) from on_hand_currency)<=1 then (select actual_known from on_hand_currency) else null end,
    'on_hand_actual_project_count',coalesce((select sum(actual_project_count) from on_hand_currency),0),
    'on_hand_actual_project_total',coalesce((select sum(actual_project_total) from on_hand_currency),0),
    'on_hand_actual_coverage_count',coalesce((select sum(actual_coverage_count) from on_hand_currency),0),
    'on_hand_actual_coverage_total',coalesce((select sum(actual_coverage_total) from on_hand_currency),0),
    'pipeline_total_value',case when (select count(*) from pipeline_currency)<=1 then (select sum(total_value) from pipeline_currency) else null end,
    'pipeline_total_value_by_currency',coalesce((select json_agg(to_jsonb(c) order by currency) from pipeline_currency c),'[]'::json),
    'pipeline_weighted_value',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 then (select sum(weighted_value) from pipeline_currency) else null end,
    'pipeline_projected_margin',case when (select count(*) from pipeline_currency)=0 then 0 when (select count(*) from pipeline_currency)=1 and (select no_active_budget from pipeline_currency)=0 then (select sum(forecast_margin)/nullif(sum(total_value),0) from pipeline_currency) else null end,
    'projects_at_risk',(select n from attention),
    'active_delivery_projects',(select active_delivery_projects from delivery_risk_summary),
    'active_delivery_actual_project_count',(select active_delivery_actual_project_count from delivery_risk_summary),
    'active_delivery_actual_project_total',(select active_delivery_actual_project_total from delivery_risk_summary),
    'active_delivery_actual_coverage_count',(select active_delivery_actual_coverage_count from delivery_risk_summary),
    'active_delivery_actual_coverage_total',(select active_delivery_actual_coverage_total from delivery_risk_summary),
    'risk_unchecked_projects',(select risk_unchecked_projects from delivery_risk_summary),
    'projects_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.projects where archived_at is null group by status) s),'[]'::json),
    'procurements_by_status',coalesce((select json_agg(json_build_object('status',status,'count',c) order by status)
      from (select status,count(*) c from public.procurements group by status) s),'[]'::json),
    'top_projects',coalesce((select json_agg(t order by t.contract_value desc) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status
      from project_money p left join public.companies c on c.id=(select pr.client_id from public.projects pr where pr.id=p.id)
      where p.status::text = any(public.on_hand_project_statuses()) or p.status::text = 'Internal Project'
      order by p.contract_value desc limit 5
    ) t),'[]'::json),
    -- 0732 (#1418): the same project fields as top_projects, in attention order, over the whole active population.
    'attention_projects',coalesce((select json_agg(t) from (
      select p.id,p.name,coalesce(nullif(btrim(c.short_name),''),c.name) as client_name,
        p.contract_value,p.currency,p.active_budget as budget,p.budget_currency,p.actual as spent,
        p.committed,p.committed_complete,
        p.actual_currency,p.actual_complete,p.actual_coverage_count,p.actual_coverage_total,p.realized_margin,p.status,
        r.overdue_items,r.overdue_tasks,r.overdue_milestones,r.overdue_invoices,r.waiting_approvals,
        coalesce(r.budget_used_ratio > 1, false) as over_budget,r.budget_used_ratio,r.attention_signals
      from attention_ranked r
      join project_money p on p.id = r.id
      left join public.projects pr on pr.id = r.id
      left join public.companies c on c.id = pr.client_id and c.org_id = pr.org_id
      order by r.attention_signals desc, r.overdue_items desc, r.waiting_approvals desc,
        r.budget_used_ratio desc nulls last, p.contract_value desc nulls last, r.id
      limit 5
    ) t),'[]'::json)
  ));
end $function$;
;
-- Rollback of 3340: puts back the definition of 3020. No table and no right changed.
create or replace function public.get_project_overview_read(
  p_project_id uuid,
  p_include_money boolean default false,
  p_include_commitments boolean default false,
  p_include_budget boolean default false
)
returns table (
  project_id uuid,
  finances jsonb,
  billing jsonb,
  boq_items jsonb,
  budget_versions jsonb,
  committed_spend jsonb,
  external_domain_ownership jsonb,
  reads_erp_ledger boolean,
  milestones jsonb,
  comment_count integer,
  org_default_currency text,
  org_default_timezone text,
  survey_figures jsonb,
  budget_positions jsonb
)
language plpgsql
stable
security invoker
set search_path = public, pg_temp
as $fn$
declare
  v_money boolean := coalesce(p_include_money, false);
  v_commit boolean := coalesce(p_include_commitments, false);
  v_budget boolean := coalesce(p_include_budget, false);
begin
  if p_project_id is null then
    raise exception 'get_project_overview_read: project is required' using errcode = '22004';
  end if;

  return query
  with billing as materialized (select case when v_money then public.get_project_billing(p_project_id) end as value)
  select
    p_project_id,
    case when v_money then public.get_project_finances(p_project_id) end,
    billing.value,
    case when v_money then (
      select coalesce(jsonb_agg(to_jsonb(b) order by b.line_no nulls last, b.created_at, b.id), '[]'::jsonb)
        from public.boq_items b where b.project_id = p_project_id
    ) end,
    case when v_budget then (
      with r as materialized (select * from public.budget_version_read(p_project_id, 0, 1000))
      select case when exists (select 1 from r where r.overflow) or (select count(*) from r) >= 1000 then null
                  else coalesce((select jsonb_agg(to_jsonb(r) order by r.version_no) from r), '[]'::jsonb) end
    ) end,
    case when v_commit then (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.is_project_currency desc, c.currency), '[]'::jsonb)
        from public.project_committed_spend(p_project_id) c
    ) end,
    case when v_commit then (
      select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'org_id', e.org_id, 'external_tier', e.external_tier,
                                                   'domain', e.domain) order by e.external_tier, e.id), '[]'::jsonb)
        from public.external_domain_ownership e
    ) end,
    case when v_commit then public.org_reads_erp_ledger() end,
    (select coalesce(jsonb_agg(to_jsonb(m) order by m.sort_order, m.id), '[]'::jsonb)
       from public.get_project_milestones(p_project_id) m),
    (select count(*)::integer from public.comments c
      where c.entity_type = 'project' and c.entity_id = p_project_id and c.archived_at is null),
    o.default_currency,
    o.default_timezone,
    case when v_money then (
      select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'boq_item_id', s.boq_item_id,
        'certified_quantity', s.certified_quantity, 'quality_ready_quantity', s.quality_ready_quantity)
        order by s.work_order_id, s.boq_item_id, s.org_id), '[]'::jsonb)
      from public.survey_certified_lines s
      where s.work_order_id in (
        select (a->>'work_order_id')::uuid
        from jsonb_array_elements(coalesce(billing.value->'boq', '[]'::jsonb)) line
        cross join lateral jsonb_array_elements(coalesce(line->'allocations', '[]'::jsonb)) a
      )
    ) end,
    case when v_money then (
      select coalesce(jsonb_agg(to_jsonb(pos)), '[]'::jsonb)
      from public.project_budget_positions(array[p_project_id]) pos
    ) end
  from billing
  left join public.organizations o on o.id = public.auth_org_id();
end
$fn$;
;
-- Rollback of 3339: the definition live before it.

CREATE OR REPLACE FUNCTION public.get_procurement_approval_routes(p_ids uuid[])
 RETURNS TABLE(procurement_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with req as materialized (
    select p.id, p.org_id, p.project_id, p.budget_category, p.currency, p.requested_by_id, p.total_value
      from public.procurements p
     where p.id = any (p_ids) and p.status = 'Requested'
  ), it as materialized (
    select i.procurement_id, sum(i.amount) as total, bool_or(i.amount < 0) as has_negative
      from public.procurement_items i
     where i.procurement_id in (select id from req)
     group by i.procurement_id
  ), ev as materialized (
    select e.procurement_id, max(e.created_at) as submitted_at
      from public.procurement_status_events e
     where e.to_status = 'Requested' and e.procurement_id in (select id from req)
     group by e.procurement_id
  ), amt as materialized (
    select req.*, a.amount, ev.submitted_at
      from req
      left join it on it.procurement_id = req.id
      left join ev on ev.procurement_id = req.id
      -- Same CASE as procurement_request_amount (0243): a negative header or line is untrustworthy -> NULL.
      cross join lateral (select case when req.total_value < 0 or coalesce(it.has_negative, false) then null
                                      else greatest(req.total_value, coalesce(it.total, 0)) end as amount) a
  ), pids as materialized (
    select array(select distinct x.project_id from amt x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pf as materialized (
    select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  )
  select amt.id, r.route, r.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf2.id, 'full_name', pf2.full_name)
                            || public.spend_route_stood_for(r.stand_ins, pf2.id)) order by pf2.full_name)
                     from public.profiles pf2 where pf2.id = any (r.approver_ids)), '[]'::jsonb),
         amt.amount, r.line_budget, r.line_used
    from amt
    left join pf on pf.project_id = amt.project_id
    left join lf on lf.project_id = amt.project_id and lf.category = amt.budget_category
    -- Decider = the viewer, unless the viewer is the requester (who never decides: SoD-a).
    cross join lateral public.spend_approval_route_from_figures(
           amt.org_id, amt.project_id, amt.budget_category, amt.amount, amt.currency, amt.requested_by_id,
           nullif(auth.uid(), amt.requested_by_id), amt.submitted_at,
           case when pf.project_id is not null and amt.budget_category is not null and amt.amount >= 0
                then pf.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                else '{}'::jsonb end, amt.id) r
  ;
end $function$;
;
-- Rollback of 3338: the definition live before it.

CREATE OR REPLACE FUNCTION public.get_expense_claim_approval_routes(p_ids uuid[])
 RETURNS TABLE(claim_id uuid, route text, reason text, approvers jsonb, request_amount numeric, line_budget numeric, line_used numeric, is_exception boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return query
  with cl as materialized (
    select c.id, c.org_id, c.claimant_id, c.project_id, c.budget_category, c.amount, c.currency, c.submitted_at,
           c.imprest_float_id, c.imprest_month
      from public.expense_claims c
     where c.id = any (p_ids) and c.status = 'Submitted'
  ), pids as materialized (
    select array(select distinct x.project_id from cl x
                  where x.project_id is not null and x.budget_category is not null and x.amount >= 0
                    -- The route reads the figures only against an Active budget; without one the reason is no_active_budget.
                    and exists (select 1 from public.budget_versions v
                                 where v.org_id = x.org_id and v.project_id = x.project_id and v.status = 'Active')) as ids
  ), pj as materialized (
    select f.project_id, f.figures from pids, public.spend_approval_project_figures(pids.ids) f
  ), lf as materialized (
    select l.project_id, l.category, l.figures from pids, public.spend_approval_line_figures(pids.ids) l
  ), base as materialized (                         -- 3161: read once; the final list names exc several times
    select c.id, c.org_id, c.claimant_id, c.amount, r.route as p_route, r.reason, r.approver_ids, r.line_budget, r.line_used,
           r.stand_ins,                                                                                       -- 2910
           (c.imprest_float_id is not null and (select public.holds_spend_approval_authority(public.auth_role()))   -- 3161: asked once   -- mut:authority_once
            and c.amount > public.imprest_remaining(c.imprest_float_id, c.imprest_month, c.budget_category)) as exc,
           (select pl.approved_by from public.imprest_plans pl
             where pl.float_id = c.imprest_float_id and pl.month = c.imprest_month and pl.status = 'Approved') as plan_by
      from cl c
      left join pj on pj.project_id = c.project_id
      left join lf on lf.project_id = c.project_id and lf.category = c.budget_category
      cross join lateral public.spend_approval_route_from_figures(
             c.org_id, c.project_id, c.budget_category, c.amount, c.currency,
             c.claimant_id, nullif(auth.uid(), c.claimant_id), c.submitted_at,
             case when pj.project_id is not null and c.budget_category is not null and c.amount >= 0
                  then pj.figures || coalesce(lf.figures, '{"other_used":0,"foreign":false}'::jsonb)
                  else '{}'::jsonb end, null::uuid) r),
  routed as (
    select b.*, case when b.exc then s.ids else b.approver_ids end as ids
      from base b
      left join lateral (
        select coalesce(array_agg(sa.profile_id order by sa.profile_id) filter (
                 where sa.profile_id is distinct from b.claimant_id and sa.profile_id is distinct from b.plan_by
                   and pf.status = 'active' and pf.org_id = b.org_id and public.holds_spend_approval_authority(pf.role)), '{}') as ids
          from public.spend_approvers sa join public.profiles pf on pf.id = sa.profile_id
         where sa.org_id = b.org_id and sa.project_id is null) s on b.exc)
  select b.id,
         case when not b.exc then b.p_route when cardinality(b.ids) > 0 then 'org' else 'admin' end,
         b.reason,
         coalesce((select jsonb_agg((jsonb_build_object('id', pf.id, 'full_name', pf.full_name)
                            || case when b.exc then '{}'::jsonb else public.spend_route_stood_for(b.stand_ins, pf.id) end)
                           order by pf.full_name)
                     from public.profiles pf where pf.id = any (b.ids)), '[]'::jsonb),
         b.amount, b.line_budget, b.line_used, b.exc
    from routed b
  ;
end $function$;
;
-- Rollback of 3337: the definition live before it.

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
  ), ord as materialized (
    select pr.id, pr.project_id, pr.budget_category as category, pr.currency is distinct from v.currency as foreign_amount
      from public.procurements pr join v on v.project_id = pr.project_id, g
     where pr.org_id = g.org_id and pr.budget_category is not null
       and pr.status in ('Ordered','Received','Vendor Invoiced','Paid')
  ), open_orders as (
    -- Open orders: what the order total holds beyond recorded spending (0560, 0858).
    select ord.project_id, ord.category, sum(greatest(0, oc.amount)) as amount, bool_or(ord.foreign_amount) as foreign_amount
      from ord left join public.procurement_open_commitments((select array_agg(x.id) from ord x)) oc on oc.procurement_id = ord.id   -- mut:orders_read_once
     group by ord.project_id, ord.category
  ), linked as materialized (                          -- 3306: the claim lines whose purchase is reserved, open or spent in the project
    select l.claim_id, l.amount, l.procurement_id, c.budget_category as category, k.in_project_cost, k.in_open_order
      from public.claim_lines_in_spend_approval(p_project_ids) k
      join public.expense_claim_lines l on l.id = k.line_id join public.expense_claims c on c.id = l.claim_id
  ), stocked as materialized (
    select s.purchase_id from public.purchases_costed_as_stock(array(select x.procurement_id from linked x)) s
  ), carried as materialized (
    -- Per claim, what the purchases of this budget line carry. A purchase is on the line of its own category; goods in stock are spent on Materials.
    -- The recorded spending left out every line that project cost left out (in_cost), also for a purchase of another budget line.
    select x.claim_id, coalesce(sum(x.amount) filter (where h.on_line), 0) as amount, coalesce(sum(x.amount) filter (where x.in_project_cost), 0) as in_cost
      from linked x left join public.procurements pr on pr.id = x.procurement_id
     cross join lateral (select pr.id in (select s.purchase_id from stocked s) as stock) g
     cross join lateral (select (pr.budget_category = x.category and (x.in_open_order or not x.in_project_cost or not g.stock))   -- mut:link_line_category
                             or (x.category = 'Materials' and x.in_project_cost and g.stock) as on_line) h                        -- mut:link_line_stock
     group by x.claim_id
  ), claims as (
    -- 0247 (#775, DD-EXP-2): approved and paid expense CLAIMS on this line are spend too. Advances are not: cash in
    -- custody is not cost, and counting it and the claims that settle it would count twice. The claim being decided
    -- is 'Submitted', so it is never in its own sum. A claim whose approval is posted to the ledger (0270) is in the
    -- ledger actual already.
    select c.project_id, c.budget_category as category,
           coalesce(sum(case when g.erp or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                             else coalesce(k.in_cost, 0) - coalesce(k.amount, 0) end), 0) as amount,   -- mut:link_approval_line
             -- 3112: a paid claim is in the recorded spending already   -- mut:claims_line_once
           bool_or(c.currency is distinct from v.currency) as foreign_amount
      from public.expense_claims c join v on v.project_id = c.project_id left join carried k on k.claim_id = c.id, g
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
;
-- Rollback of 3336: the definitions live before it.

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
    select pp.* from public.project_budget_positions_with_actuals(p_project_ids, true) pp where (select ok from g)
  ),
  carried as materialized (                         -- 3306: per claim, what its purchases carry here, and the part of it that project cost still holds
    select l.claim_id, sum(l.amount) as amount, coalesce(sum(l.amount) filter (where not k.in_project_cost), 0) as in_cost
      from public.claim_lines_in_spend_approval(p_project_ids) k join public.expense_claim_lines l on l.id = k.line_id group by l.claim_id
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
           'recorded', coalesce(pp.actuals_by_category, rec.by_category, '{}'::jsonb))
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
      select coalesce(sum(case when pp.ledger_basis = 'erp' or c.status = 'Approved' then greatest(0, c.amount - coalesce(k.amount, 0))
                                else -coalesce(k.in_cost, 0) end) filter (where c.currency = pp.budget_currency), 0) as amount,   -- mut:link_approval_paid
               -- 3112: a paid claim is in pp.spent already   -- mut:claims_project_once
             coalesce(bool_or(c.currency is distinct from pp.budget_currency), false) as foreign_amount
        from public.expense_claims c left join carried k on k.claim_id = c.id
       where c.org_id = (select public.auth_org_id()) and c.project_id = pp.project_id
         and c.kind = 'claim' and c.status in ('Approved','Paid')
         and not (pp.ledger_basis = 'erp' and exists (
           select 1 from public.expense_posting_erp_mirror m
            where m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed'
              and m.erp_cancelled_at is null and coalesce(m.erp_docstatus, 1) <> 2))) cl
    left join lateral (
      select jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
        from public.project_finance_actuals(pp.project_id) a
       where pp.ledger_basis = 'pmo' and a.category is not null) rec on true
  ;
end $function$;

CREATE OR REPLACE FUNCTION public.project_committed_spend(p_project_id uuid)
 RETURNS TABLE(currency text, amount numeric, is_project_currency boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
  with proj as (
    select pr.id, pr.currency from public.projects pr where pr.id = p_project_id
  ), flag as (
    select public.org_reads_erp_ledger() as erp
  ), procs as (
    select p.id, p.org_id, p.currency, p.status, p.origin, p.total_value
      from public.procurements p join proj on p.project_id = proj.id
     where p.status::text = any (public.committed_procurement_statuses())
  ), held as (
    select h.procurement_id, h.held
      from public.procurement_ledger_held_many((select array_agg(id) from procs where (select erp from flag))) h
  ), paid as (
    select pay.procurement_id,
           count(*) filter (where pay.amount is null or pay.amount::text in ('NaN','Infinity','-Infinity')
                               or pay.currency is distinct from p.currency) as bad,
           coalesce(sum(pay.amount), 0) as amount
      from procs p join public.payments pay on pay.procurement_id = p.id and pay.org_id = p.org_id
     where not (select erp from flag) and p.origin is distinct from 'erp_link'
       and pay.status = 'Paid' and coalesce(pay.erp_docstatus, 1) <> 2 and pay.erp_cancelled_at is null
     group by pay.procurement_id
  ), invoiced as (
    select i.procurement_id,
           count(*) filter (where i.currency is distinct from p.currency
                               or i.amount::text in ('NaN','Infinity','-Infinity')) as bad,
           sum(case when i.tax_treatment = 'inclusive' then i.amount - coalesce(i.tax_amount, 0) else i.amount end) as pre_tax,
           sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
               - coalesce(i.withheld_amount, 0)) as payable
      from procs p join public.procurement_invoices i on i.procurement_id = p.id and i.org_id = p.org_id
     where not (select erp from flag) and p.origin is distinct from 'erp_link'
       and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     group by i.procurement_id
  ), positions as (
    select p.currency,
           sum(case
                 when p.status::text in ('Cancelled','Rejected') then 0::numeric
                 when (select erp from flag) then greatest(0::numeric, coalesce(p.total_value, 0) - coalesce(h.held, 0))
                 when p.origin = 'erp_link' then coalesce(p.total_value, 0)::numeric
                 else (select case when x.paid is null then coalesce(p.total_value, 0)::numeric
                                   else greatest(0::numeric, coalesce(p.total_value, 0) - x.paid) end
                         from (select case when pa.bad > 0 then null::numeric
                                           when coalesce(pa.amount, 0) = 0 then 0::numeric
                                           when iv.bad > 0 then null::numeric
                                           when iv.payable > 0 then round(pa.amount * iv.pre_tax / iv.payable, 2)
                                           else pa.amount end as paid) x)
               end) as amount
      from procs p
      left join held h on h.procurement_id = p.id
      left join paid pa on pa.procurement_id = p.id
      left join invoiced iv on iv.procurement_id = p.id
     group by p.currency
  )
  select proj.currency, coalesce(pos.amount, 0)::numeric, true
    from proj left join positions pos on pos.currency = proj.currency
  union all
  select pos.currency, pos.amount, false
    from positions pos cross join proj
   where pos.currency is distinct from proj.currency and pos.amount <> 0
  order by 3 desc, 1
$function$;
;
-- Rollback of 3335: the definition live before it.

CREATE OR REPLACE FUNCTION public.project_budget_positions_with_actuals(p_project_ids uuid[], p_by_category boolean)
 RETURNS TABLE(project_id uuid, ledger_basis text, currency text, budget_currency text, active_budget_amount text, spent text, open_commitment text, consumption text, complete boolean, used_ratio text, used_percent text, consumption_variance text, risk_eligible boolean, at_risk boolean, actuals_by_category jsonb)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_catalog'
AS $function$
#variable_conflict use_column
begin
  return query
  with caller as materialized (
    select public.auth_org_id() as org_id,
           public.auth_role()::text as role,
           public.is_active_member() as active_member,
           public.org_reads_erp_ledger() as uses_erp
  ), projects as materialized (
    select p.id, p.org_id, p.status::text as status, p.archived_at, p.currency as project_currency,
           o.default_currency as org_currency,
           case when c.uses_erp then coalesce(
             (select m.attrs->>'currency'
                from public.external_master_records m
               where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company'
                 and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$'
               order by m.active desc, m.external_id limit 1),
             o.default_currency)
             else p.currency end as currency,
           c.uses_erp
      from public.projects p
      join caller c on c.org_id = p.org_id
      join public.organizations o on o.id = p.org_id
     where c.active_member
       and c.role = any(array['Admin','Executive','Project Manager','Finance']::text[])
       and (p_project_ids is null or p.id = any(p_project_ids))
  ), active_versions as (
    select distinct on (v.project_id) v.id, v.project_id, v.org_id, v.currency
      from public.budget_versions v
      join projects p on p.id = v.project_id and p.org_id = v.org_id
     where v.status = 'Active'
     order by v.project_id, v.version desc, v.created_at desc, v.id desc
  ), active_budgets as (
    select v.project_id,
           v.currency as budget_currency,
           case when count(li.id) filter (
                        where li.id is not null
                          and (li.budgeted_amount is null
                               or li.budgeted_amount::text in ('NaN','Infinity','-Infinity'))
                      ) > 0 then null::numeric
                else coalesce(sum(li.budgeted_amount) filter (
                               where li.id is not null
                                 and li.budgeted_amount::text not in ('NaN','Infinity','-Infinity')
                             ), 0::numeric)
           end as active_budget_amount
      from active_versions v
      left join public.budget_line_items li
        on li.budget_version_id = v.id and li.org_id = v.org_id
     group by v.project_id, v.currency
  ), pmo_positions as materialized (
    select pp.project_id, pp.spent, pp.spent_complete, pp.committed, pp.committed_complete
      from public.project_pmo_positions(
        (select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p)
      ) pp
     where exists (select 1 from projects p where not p.uses_erp)
  ), on_orders as materialized (                   -- 3306: the paid claims in the spending whose purchase is an open order
    select o.project_id, o.amount
      from public.claims_on_open_orders((select coalesce(array_agg(p.id), '{}'::uuid[]) from projects p where not p.uses_erp)) o
  ), erp_enabled as materialized (
    select true as enabled from projects p where p.uses_erp limit 1
  ), erp_per_project as materialized (
    -- 2789: a short list (a project page, an approval) reads each asked project's actuals; no list or a long one reads
    -- the organisation once. Same rows either way (2789_project_budget_positions_scoped.test.sql).
    -- ponytail: cutoff 10 sits below where one organisation pass beats per-project passes; tune from measurements.
    select coalesce(cardinality(p_project_ids) <= 10, false) as yes
  ), erp_actual_rows as materialized (
    select a.project_id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join lateral public.project_mapped_actuals_all(null) a
      join projects p on p.id = a.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, a.category, a.mapped, a.actuals_to_date, a.equipment_charge_to_date
      from erp_enabled e
      cross join projects p
      cross join lateral public.project_mapped_actuals(p.id, null) a
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charge_rows as materialized (
    select c.project_id, c.n, c.amount
      from erp_enabled e
      cross join lateral public.equipment_charge_org_actuals(null) c
      join projects p on p.id = c.project_id and p.uses_erp
     where not (select yes from erp_per_project)
    union all
    select p.id, c.n, c.amount
      from erp_enabled e
      cross join projects p
      cross join lateral public.equipment_charge_project_actuals(p.id, null) c
     where p.uses_erp and (select yes from erp_per_project)
  ), erp_charges as (
    -- Hire charges are priced in organizations.default_currency; preserve an unknown amount rather than coalescing it.
    select c.project_id,
           sum(c.n)::bigint as charge_count,
           case when count(*) filter (where c.amount is null
                       or c.amount::text in ('NaN','Infinity','-Infinity')) > 0 then null::numeric
                else sum(c.amount) end as charge_amount
      from erp_charge_rows c
     group by c.project_id
  ), erp_ledger_readings as materialized (
    -- ERP actual snapshots contain only populated project readings. With no row for the project,
    -- the current model cannot distinguish an authoritative empty ledger from an absent reading;
    -- treat absence as unknown even when an internal charge has an as-of timestamp.
    select distinct s.project_id
      from erp_enabled e
      cross join lateral (
        select latest.snapshot_id
          from public.erp_actuals_snapshot latest
         where latest.org_id = (select org_id from caller)
         order by latest.created_at desc, latest.id desc
         limit 1
      ) generation
      join public.erp_actuals_snapshot s
        on s.org_id = (select org_id from caller) and s.snapshot_id = generation.snapshot_id
      join projects p on p.id = s.project_id and p.uses_erp
  ), erp_actuals as (
    select a.project_id,
           case when count(*) filter (where a.mapped) = 0
                  or count(*) filter (where a.mapped and (
                       a.actuals_to_date is null
                       or a.actuals_to_date::text in ('NaN','Infinity','-Infinity')
                     )) > 0
                  or bool_or(l.project_id is not null) is not true
                  -- Do not relabel an org-currency hire charge as the ERP/company currency.
                  or (coalesce(max(c.charge_count), 0) > 0
                      and (max(c.charge_amount) is null or p.org_currency is distinct from p.currency))
                then null::numeric
                -- project_mapped_actuals_all already includes mapped hire charges. Remove those from its subtotal,
                -- then add all charges once so categories without an ERP account mapping remain in project consumption.
                else sum(a.actuals_to_date) filter (where a.mapped)
                     - coalesce(sum(a.equipment_charge_to_date) filter (where a.mapped), 0::numeric)
                     + coalesce(max(c.charge_amount), 0::numeric)
           end as actual
      from erp_actual_rows a
      join projects p on p.id = a.project_id and p.uses_erp
      left join erp_ledger_readings l on l.project_id = a.project_id
      left join erp_charges c on c.project_id = a.project_id
     group by a.project_id, p.org_currency, p.currency
  ), erp_by_category as (                          -- 3161: the same rows by category, for the approval routes   -- mut:actuals_by_category
    select a.project_id,
           jsonb_object_agg(a.category::text, jsonb_build_object('mapped', a.mapped, 'amount', a.actuals_to_date)) as by_category
      from erp_actual_rows a
     where p_by_category
     group by a.project_id
  ), gathered as (                                 -- one row per project from each source, then one total: no list is joined to another
    select p.id as project_id, p.uses_erp, p.currency, p.status, p.archived_at, p.project_currency,
           null::text as budget_currency, null::numeric as active_budget_amount,
           null::numeric as spent, null::numeric as committed, null::boolean as spent_complete, null::boolean as committed_complete,
           null::numeric as actual, null::jsonb as by_category
      from projects p
    union all
    select b.project_id, null, null, null, null, null, b.budget_currency, b.active_budget_amount, null, null, null, null, null, null from active_budgets b
    union all
    select pp.project_id, null, null, null, null, null, null, null, pp.spent, pp.committed, pp.spent_complete, pp.committed_complete, null, null
      from pmo_positions pp
    union all
    select ea.project_id, null, null, null, null, null, null, null, null, null, null, null, ea.actual, null from erp_actuals ea
    union all
    select ec.project_id, null, null, null, null, null, null, null, null, null, null, null, null, ec.by_category from erp_by_category ec
  ), project_facts as (
    select f.project_id, bool_or(f.uses_erp) as uses_erp, max(f.currency) as currency, max(f.status) as status,
           max(f.archived_at) as archived_at, max(f.project_currency) as project_currency, max(f.budget_currency) as budget_currency,
           max(f.active_budget_amount) as active_budget_amount, max(f.spent) as spent, max(f.committed) as committed,
           bool_or(f.spent_complete) as spent_complete, bool_or(f.committed_complete) as committed_complete, max(f.actual) as actual,
           (array_agg(f.by_category) filter (where f.by_category is not null))[1] as by_category
      from gathered f
     group by f.project_id
  ), source_positions as (
    select p.project_id,
           case when p.uses_erp then 'erp' else 'pmo' end as ledger_basis,
           p.currency,
           p.budget_currency,
           p.active_budget_amount,
           case when p.uses_erp then p.actual else p.spent end as spent,
           case when p.uses_erp then null::numeric
                when p.committed_complete then p.committed
                else null::numeric end as open_commitment,
           case when p.uses_erp then p.actual
                when p.spent_complete and p.spent is not null
                     and p.committed_complete and p.committed is not null
                  then p.spent + p.committed - coalesce((select sum(o.amount) from on_orders o where o.project_id = p.project_id), 0)
                else null::numeric end as consumption,
           p.status,
           p.archived_at,
           p.project_currency,
           p.by_category,
           (p.currency is not null and p.currency = p.project_currency
             and p.budget_currency is not null and p.budget_currency = p.project_currency) as currencies_match
      from project_facts p
  ), ratios as (
    select s.*,
           s.consumption is not null as complete,
           case when s.consumption is not null and s.active_budget_amount > 0 and s.currencies_match
                then s.consumption / s.active_budget_amount end as used_ratio,
           (s.archived_at is null and s.status = any(public.active_delivery_project_statuses())) as risk_eligible
      from source_positions s
  )
  select r.project_id,
         r.ledger_basis,
         r.currency,
         r.budget_currency,
         r.active_budget_amount::text,
         r.spent::text,
         r.open_commitment::text,
         r.consumption::text,
         r.complete,
         r.used_ratio::text,
         case when r.used_ratio is null then null::text else round(r.used_ratio * 100)::text end as used_percent,
         case when r.used_ratio is null then null::text else (r.consumption - r.active_budget_amount)::text end as consumption_variance,
         r.risk_eligible,
         case when not r.risk_eligible then false
              when r.used_ratio is null then null
              else r.used_ratio >= 0.9 end as at_risk,
         r.by_category
    from ratios r
  ;
end $function$;
;
-- Restores the count of 3244, which reads every part for every role.
CREATE OR REPLACE FUNCTION public.my_waiting_for_you_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_rev_tier text;
  v_total integer := 0;
  v_decisions integer;
  v_asked uuid[];         -- 3244: the purchases that the viewer decides through such a request
begin
  -- A light account or an inactive member sees no waiting list (1209, 2765): the reads behind the
  -- badge fail for them today, so the count fails too — never a quiet 0 where today there is none.
  -- (The assert_* helpers are definer-only; this invoker read checks the same facts directly.)
  if not public.is_active_member() or public.actor_is_light() then
    raise exception 'the waiting count is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;
  if v_org is null or v_uid is null or v_role is null then return 0; end if;

  -- material requests: one open step the viewer may act on (requester excluded, stand-ins, pins,
  -- job roles — all inside the function; counted, not restated)
  v_total := v_total + (select count(*) from public.mrq_waiting_for_me());

  -- the eleven database-listed kinds (daily_report, work_order_issue, delivery_record,
  -- transfer_receipt, quantity_change, certificate, equipment_plan, check_in, stock_writeoff,
  -- attendance_decision, order_receiving)
  select count(*), coalesce(array_agg(d.purchase_id) filter (where d.purchase_id is not null), '{}') into v_decisions, v_asked from public.my_waiting_decisions() d;
  v_total := v_total + v_decisions;

  -- client acceptance (BAST): Admin/Finance on a Draft acceptance of an Issued work order; the
  -- preparer waits unless they are the sole active member — the RPC's own rule, counted not restated
  v_total := v_total + (select count(*) from public.acceptances_awaiting_my_confirmation());

  -- leave: Pending requests the viewer has leave authority over, never their own entry; the
  -- function itself returns nothing while the organisation has not switched leave on
  v_total := v_total + (select count(*) from public.leave_requests_visible() where can_decide);

  -- medical releases: Pending releases the database says the viewer decides
  v_total := v_total + (
    select count(*) from public.medical_releases_visible() where status = 'Pending' and can_decide
  );

  -- timesheets: Submitted sheets whose owner's line manager is the viewer; an Executive also takes
  -- unmanaged owners; an Admin takes all but their own (the manager queue's exact predicate,
  -- `canDecideTimesheet` + the awaiting read's owner filter)
  v_total := v_total + (
    select count(*)
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.org_id = v_org
       and t.status = 'Submitted'
       and t.user_id <> v_uid
       and (o.manager_id = v_uid
            or v_role = 'Admin'
            or (v_role = 'Executive' and o.manager_id is null))
  );

  -- procurement: Requested, not the viewer's own request, and routed to the viewer — or unrouted
  -- (`mayDecideRoutedApproval`: no route or `flat` adds no restriction). An `admin` route waits for
  -- an Admin, or for a named approver who is not an Admin (DD-APR-4 names stay decidable). Only the
  -- roles the badge reads procurement for at all count it (`can('transition','procurement')` — the
  -- FE skips this kind for everyone else). The inbox list is a keyset scan (unbounded), so no cap
  -- here either.
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    v_total := v_total + (
      with wanted as (
        select p.id
          from public.procurements p
         where p.org_id = v_org
           and p.status = 'Requested'
           and p.requested_by_id <> v_uid
           and p.id <> all (v_asked)                                                       -- mut:pr_one_row_count
         order by p.id
      ), routes as (
        select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r
      )
      select count(*)
        from wanted w
        left join routes r on r.procurement_id = w.id
       where r.route is null
          or r.route = 'flat'
          or (r.route = 'admin' and (v_role = 'Admin'
              or exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
          or (r.route in ('project', 'org')
              and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text))
    );
  end if;

  -- expense claims: Submitted, the viewer outranks them (Admin·Executive·PM·Finance), they are not
  -- the claimant, and the route says the viewer decides (`isAwaitingViewer`). An `admin` route waits
  -- for an Admin ONLY (DD-APR-5) — deliberately narrower than the procurement arm above. The inbox
  -- reads every Submitted claim, so this count has no limit either (3118).
  v_total := v_total + (
    with wanted as (
      select e.id, e.claimant_id
        from public.expense_claims e
       where e.org_id = v_org
         and e.status = 'Submitted'
    ), routes as (
      select r.* from public.get_expense_claim_approval_routes(array(select id from wanted)) r
    )
    select count(*)
      from wanted w
      left join routes r on r.claim_id = w.id
     where w.claimant_id <> v_uid
       and v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and (r.route is null
            or r.route = 'flat'
            or (r.route = 'admin' and v_role = 'Admin')
            or (r.route <> 'admin'
                and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
  );

  -- site-cash plans: Submitted plans the viewer outranks but neither authored nor custodies
  -- (`availablePlanActions` approvePlan). The list reads every one, and so does this count (3118).
  v_total := v_total + (
    select count(*)
      from (
        select p.id, p.author_id, f.custodian_id
          from public.imprest_plans p
          join public.imprest_floats f on f.id = p.float_id
         where p.org_id = v_org
           and p.status = 'Submitted'
      ) x
     where v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and x.author_id <> v_uid
       and x.custodian_id is distinct from v_uid
  );

  -- site-cash replenishments: Requested (approve/reject) or Approved (pay) for Admin·Finance, never
  -- the custodian or the requester; paying also excludes whoever approved it
  -- (`availableReplenishmentActions`). The list reads every one, and so does this count (3118).
  v_total := v_total + (
    select count(*)
      from (
        select r.status, r.requested_by, r.approved_by, f.custodian_id
          from public.imprest_replenishments r
          join public.imprest_floats f on f.id = r.float_id
         where r.org_id = v_org
           and r.status in ('Requested', 'Approved')
      ) x
     where v_role in ('Admin', 'Finance')
       and x.requested_by <> v_uid
       and x.custodian_id is distinct from v_uid
       and (x.status = 'Requested' or x.approved_by is distinct from v_uid)
  );

  -- customer invoices: Admin·Finance (revenue write). A draft nobody recorded as authored by the
  -- viewer — the append-only authors set union the legacy scalar, failing closed on an
  -- unattributable draft (`submit_sales_invoice`, 0113/0114). PMO mode counts PMO-native drafts; a
  -- revenue tier owned by Odoo counts the ERP's drafts; any other external tier keeps its drafts
  -- out of PMO entirely (`useInvoicesAwaitingViewer`). Pairing counts through the ERP invoice only.
  select external_tier into v_rev_tier
    from public.external_domain_ownership
   where domain = 'revenue'
   limit 1;
  if v_role in ('Admin', 'Finance') then
    if v_rev_tier is null then
      -- native: the PMO raises this org's invoices
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    elsif v_rev_tier = 'odoo' then
      -- Odoo raises them; only the ERP's own drafts (never a PMO copy) wait here
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is not true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    end if;
    -- any other external tier: drafts are decided elsewhere → adds nothing
  end if;

  return v_total;
end $function$;
;
-- Restores the single statement of 3244.
create or replace function public.my_waiting_decisions()
  returns table (kind text, record_id uuid, project_id uuid, title text, created_at timestamptz,
                 requester_name text, amount numeric, currency text, project_name text, purchase_id uuid)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_role user_role := public.auth_role();
  v_persons uuid[] := (select coalesce(array_agg(pe.id), '{}'::uuid[]) from public.people pe where pe.profile_id = v_uid);   -- the caller's own person ids, read once
begin
  perform public.assert_is_active_member();
  perform public.assert_not_light();   -- a light account decides nothing and sees no list (1209)
  if v_role is null or v_uid is null then return; end if;
  return query
  -- Each decision helper below depends on the caller (constant for this call) and on a few columns of its row, not on the row's
  -- identity. It is therefore run once per distinct combination of those columns (on one representative row) instead of once per
  -- row; the helper stays the single rule, and the rows listed are the same.
  with dr_ok as materialized (
    select g.project_id, g.work_order_id, g.is_author, g.is_foreman, g.is_party
      from (select distinct on (d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)))      -- 2886: the supervisor's arm is per work order (mut:ss_queue_per_wo); INV-3: the foreman is part of the key
                   d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid) as is_author, coalesce(d.foreman_person_id = any(v_persons), false) as is_foreman, (v_uid = any (d.entered_by_ids || d.checked_by_ids)) as is_party, d.id
              from public.daily_site_reports d
             where d.org_id = v_org and d.status = 'submitted'
             order by d.project_id, d.work_order_id, (d.author_id is not distinct from v_uid), coalesce(d.foreman_person_id = any(v_persons), false), (v_uid = any (d.entered_by_ids || d.checked_by_ids)), d.id) g
     where public.daily_report_may_decide(g.id)
  ), wo_ok as materialized (
    select g.non_positive, g.value_set, g.value_setter
      from (select distinct on ((coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by)
                   (coalesce(w.order_value, 0) <= 0) as non_positive, (w.order_value_set_at is not null) as value_set,
                   w.order_value_set_by as value_setter, w.id
              from public.work_orders w
             where w.org_id = v_org and w.status = 'Draft'
             order by (coalesce(w.order_value, 0) <= 0), (w.order_value_set_at is not null), w.order_value_set_by, w.id) g
     where public.work_order_issue_may_decide(g.id)
  ), dl_ok as materialized (
    select g.requester
      from (select distinct on (pr.requested_by_id) pr.requested_by_id as requester, pr.id
              from public.procurements pr
             where pr.org_id = v_org and pr.status = 'Ordered'
             order by pr.requested_by_id, pr.id) g
     where public.delivery_record_may_decide(g.id)
  )
  select waiting.kind, waiting.record_id, waiting.project_id, waiting.title, waiting.created_at,
         waiting.requester_name, waiting.amount, waiting.currency, waiting.project_name, waiting.purchase_id
    from (
  select w.*, null::text, null::numeric, null::text, null::text, null::uuid, public.payment_request_rank(null, null) from (
  -- daily_report
  select 'daily_report'::text, d.id, d.project_id,
         (coalesce(w.wo_number || ' · ', '') || w.title || ' · ' || to_char(d.work_date, 'YYYY-MM-DD'))::text,
         coalesce(d.submitted_at, d.updated_at)
    from public.daily_site_reports d
    join public.work_orders w on w.id = d.work_order_id
    join dr_ok on dr_ok.project_id = d.project_id and dr_ok.work_order_id = d.work_order_id and dr_ok.is_author = (d.author_id is not distinct from v_uid)
                  and dr_ok.is_foreman = coalesce(d.foreman_person_id = any(v_persons), false)   -- mut:dsr_waiting_foreman_key
                  and dr_ok.is_party = (v_uid = any (d.entered_by_ids || d.checked_by_ids))   -- mut:dsr_waiting_party_key
   where d.org_id = v_org and d.status = 'submitted'
  union all
  -- work_order_issue: the gate's role set; a Project Manager only for the projects they manage; money rows follow the SoD predicate
  select 'work_order_issue'::text, w.id, w.project_id, (coalesce(w.wo_number || ' · ', '') || w.title)::text, w.created_at
    from public.work_orders w
    join public.projects p on p.id = w.project_id
    join wo_ok on wo_ok.non_positive = (coalesce(w.order_value, 0) <= 0) and wo_ok.value_set = (w.order_value_set_at is not null)
              and wo_ok.value_setter is not distinct from w.order_value_set_by
   where w.org_id = v_org and w.status = 'Draft'
     and (v_role <> 'Project Manager' or p.project_manager_id = v_uid)
     and coalesce(w.order_value, 0) > 0 and w.order_value_set_by is not null and w.order_value_set_by is distinct from v_uid
  union all
  -- delivery_record
  select 'delivery_record'::text, pr.id, pr.project_id, pr.title::text, pr.updated_at
    from public.procurements pr
    left join public.projects p on p.id = pr.project_id
    join dl_ok on dl_ok.requester is not distinct from pr.requested_by_id
   where pr.org_id = v_org and pr.status = 'Ordered'
     and (v_role <> 'Project Manager' or pr.requested_by_id = v_uid or p.project_manager_id = v_uid)
  union all
  -- quantity_change
  select 'quantity_change'::text, q.id, q.project_id, coalesce(w.wo_number || ' · ', '') || w.title, coalesce(q.submitted_at, q.updated_at)
    from public.quantity_change_requests q
    join public.work_orders w on w.id = q.work_order_id
   where q.org_id = v_org and q.status = 'pending_approval' and public.quantity_change_may_decide(q.id)
  union all
  -- certificate
  select 'certificate'::text, c.id, c.project_id, pr.title::text, coalesce(c.submitted_at, c.created_at)
    from public.subcontract_certificates c
    join public.procurements pr on pr.id = c.procurement_id
   where c.org_id = v_org and c.status = 'submitted' and public.certificate_may_decide(c.id)
     and public.actor_sees_spend(pr.project_id, pr.requested_by_id)
  union all
  -- transfer_receipt: narrower than the gate on purpose (a senior role may receive any transfer; only those addressed to the caller or kept by them are waiting for them)
  select 'transfer_receipt'::text, x.id, w.project_id, (x.number || ' · ' || w.name)::text, x.sent_at
    from public.stock_transfers x
    join public.stock_warehouses w on w.id = x.to_warehouse_id
   where x.org_id = v_org and x.status = 'Sent' and x.sent_by is distinct from v_uid
     and public.transfer_receipt_may_decide(x.id)
     and (x.to_user_id = v_uid or exists (select 1 from public.stock_warehouse_keepers k
                                           where k.org_id = x.org_id and k.user_id = v_uid and k.warehouse_id = x.to_warehouse_id))
  union all
  -- equipment_plan
  select 'equipment_plan'::text, e.id, e.project_id, (pj.name || ' · ' || to_char(e.plan_month, 'YYYY-MM'))::text, coalesce(e.submitted_at, e.created_at)
    from public.equipment_plans e
    join public.projects pj on pj.id = e.project_id
   where e.org_id = v_org and e.status = 'Submitted' and public.equipment_plan_approver_ok(e.id)
  union all
  -- stock_writeoff: a Draft adjustment, or a count with a difference, that the caller may post (stock_assert_writeoff_approver, 0416:
  -- never its author, and rank 20 or above). A count with no difference is not listed: its author posts it (FR-STK-062).
  select 'stock_writeoff'::text, sd.id, wh.project_id, (sd.number || ' · ' || wh.name)::text, sd.created_at
    from public.stock_documents sd
    join public.stock_warehouses wh on wh.id = sd.warehouse_id
   where sd.org_id = v_org and sd.status = 'Draft' and sd.kind in ('adjustment', 'count')
     and public.stock_writeoff_may_decide(sd.id)
     and (sd.kind = 'adjustment'
          or exists (select 1 from public.stock_document_lines sl
                       left join public.stock_balances sb on sb.item_id = sl.item_id and sb.warehouse_id = sd.warehouse_id
                      where sl.document_id = sd.id and sl.counted_quantity is distinct from coalesce(sb.qty_on_hand, 0)))
  union all
  -- attendance_decision: a work order's day with a second time record that disagrees with the site report's figure and is not decided,
  -- for the people attendance_second_record_may_decide() names, never one who recorded either figure (attendance_second_record_decide, 1701).
  -- One row per report: the decision is made on the site report of that day, which is where the row opens.
  select 'attendance_decision'::text, dr.id, dr.project_id,
         (coalesce(aw.wo_number || ' · ', '') || aw.title || ' · ' || to_char(dr.work_date, 'YYYY-MM-DD'))::text,
         min(asr.recorded_at)
    from public.daily_site_reports dr
    join public.work_orders aw on aw.id = dr.work_order_id
    join public.attendance_second_records asr on asr.work_order_id = dr.work_order_id and asr.work_date = dr.work_date and asr.org_id = v_org
    join public.attendance_days ad on ad.worker_id = asr.worker_id and ad.work_order_id = asr.work_order_id and ad.work_date = asr.work_date
   where dr.org_id = v_org and dr.supersedes_id is null and dr.archived_at is null
     -- 3182: one row for each work order and date: the earliest original report of the day is the record that opens.
     and not exists (select 1 from public.daily_site_reports e where e.org_id = v_org and e.work_order_id = dr.work_order_id and e.work_date = dr.work_date
                      and e.supersedes_id is null and e.archived_at is null and (e.created_at, e.id) < (dr.created_at, dr.id))
     and asr.decided_at is null and ad.locked_at is null and ad.submitted_at is null
     and public.attendance_decision_may_decide(asr.id)
     and public.attendance_day_undecided(asr.worker_id, asr.work_order_id, asr.work_date)
   group by dr.id, dr.project_id, aw.wo_number, aw.title, dr.work_date
  union all
  -- One decision job per order; the order receiving screen presents every pending count on it.
  select 'order_receiving'::text, po.id, p.project_id, (coalesce(po.po_number, p.title))::text, min(r.created_at)
    from public.order_receiving_requests r
    join public.purchase_orders po on po.id=r.po_id
    join public.procurements p on p.id=po.procurement_id
    join public.order_receiving_settings s on s.org_id=r.org_id and s.enabled
   where r.org_id=v_org and not public.order_receiving_approval_current(r.id) and r.stock_document_id is null and r.receiver_id<>v_uid
     and public.order_receiving_purchaser()
     and public.actor_sees_spend(p.project_id, p.requested_by_id)                                       -- mut:opm_recv_wait
     and not coalesce(public.domain_externally_owned(v_org,'procurement'),false)
     and not coalesce(public.domain_externally_owned(v_org,'inventory'),false)
   group by po.id,p.project_id,po.po_number,p.title
  union all
  -- check_in: an outside-area phone clock-in waiting for the supervisor named to decide it (the same gate the Crews cards use)
  select 'check_in'::text, q.id, w.project_id, (pe.name || ' · ' || w.title)::text, q.checked_in_at
    from public.phone_check_ins q
    join public.work_orders w on w.id = q.work_order_id
    join public.people pe on pe.id = q.worker_id
   where q.org_id = v_org and q.status = 'pending' and public.phone_check_in_may_decide(q.id)
    ) as w(kind, record_id, project_id, title, created_at)
  union all
  select q.* from public.payment_request_waiting_decisions(v_org, v_uid, v_role) q
    ) as waiting(kind, record_id, project_id, title, created_at, requester_name, amount, currency, project_name, purchase_id, rank)
   order by waiting.rank, waiting.created_at asc nulls last, waiting.kind asc, waiting.record_id asc;                                          -- mut:pr_wait_rank
end; $$;
;
-- Rollback of 3328: puts back the definition before it. No table changed.
begin;
create or replace function public.work_order_idle_cost(p_project_id uuid)
 RETURNS TABLE(work_order_id uuid, reason_id uuid, reason_label text, minutes bigint, hours text, hourly_cost text, amount text, currency text, reason text, people_amount text, equipment_amount text, headcount_hours text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_full boolean;
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  if not public.idle_cost_enabled(v_org) then return; end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  v_pm := (select public.auth_role()) = 'Project Manager';
  v_full := coalesce((select s.scope from public.idle_cost_settings s where s.org_id = v_org), 'labour_average') = 'people_and_equipment';

  return query
  with wo_cost as (
    -- The priced labour of the work order, from every source, for every role: a masked reader's cost read carries no hours.
    select l.work_order_id as wo, sum(l.amount) as amt, sum(l.hours) as hrs
      from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.amount is not null and l.work_order_id is not null
     group by l.work_order_id
  ), idle_day as (
    select d.work_order_id as wo, d.work_date as dt, ip.reason_id, sum(ip.minutes)::bigint as mins
      from public.dsr_idle_periods ip
      join public.daily_site_reports d on d.id = ip.report_id
     where d.org_id = v_org and d.project_id = p_project_id and ip.org_id = v_org
       and d.status = 'validated' and d.superseded_at is null and d.archived_at is null
     group by d.work_order_id, d.work_date, ip.reason_id
  ), idle as (
    select x.wo, x.reason_id, sum(x.mins)::bigint as mins from idle_day x group by x.wo, x.reason_id
  ), heads as (
    select h.work_order_id as wo, h.work_date as dt, h.heads from public.idle_headcount_days(v_org, p_project_id) h where v_full
  ), standby as (
    select e.work_order_id as wo, e.work_date as dt, sum(e.quantity * coalesce(v.standby_rate, 0)) as amt
      from public.equipment_usage_entries e
      join public.equipment_settings_effective(v_org, null) v
        on v.basis = 'hire_rate' and v.asset_id = e.asset_id and e.unit = v.rate_unit
       and e.work_date between v.window_from and v.window_to
     where v_full and e.org_id = v_org and e.project_id = p_project_id and e.kind = 'standby'
       and e.status = 'Approved' and e.archived_at is null and e.work_order_id is not null
     group by e.work_order_id, e.work_date
  ), day_total as (
    select x.wo, x.dt, sum(x.mins) as tm from idle_day x group by x.wo, x.dt
  ), per_reason as (
    select x.wo, x.reason_id, x.mins::numeric * coalesce(h.heads, 0) as person_minutes,
           coalesce(s.amt, 0) * x.mins / t.tm as equip
      from idle_day x
      join day_total t on t.wo = x.wo and t.dt = x.dt
      left join heads h on h.wo = x.wo and h.dt = x.dt
      left join standby s on s.wo = x.wo and s.dt = x.dt
  ), shared as (
    select p.wo, p.reason_id, sum(p.person_minutes) as person_minutes, sum(p.equip) as equip
      from per_reason p group by p.wo, p.reason_id
  )
  select i.wo, i.reason_id, r.label, i.mins,
         round(i.mins / 60.0, 2)::text,
         case when v_pm or w.hrs is null or w.hrs <= 0 then null::text else round(w.amt / w.hrs, 2)::text end,
         case when not v_full then case when w.hrs > 0 then round(i.mins / 60.0 * (w.amt / w.hrs), 2)::text end
              when w.hrs > 0 then (round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2) + round(sh.equip, 2))::text
              when sh.equip > 0 then round(sh.equip, 2)::text end,
         v_cur,
         case when w.hrs > 0 then 'counted' else 'no-rate' end,
         case when v_full and w.hrs > 0 then round(sh.person_minutes / 60.0 * (w.amt / w.hrs), 2)::text end,
         case when v_full then round(sh.equip, 2)::text end,
         case when v_full then round(sh.person_minutes / 60.0, 2)::text end
    from idle i
    join shared sh on sh.wo = i.wo and sh.reason_id = i.reason_id
    join public.dsr_idle_reasons r on r.id = i.reason_id and r.org_id = v_org
    left join wo_cost w on w.wo = i.wo
   order by i.wo, r.label, i.reason_id;
end $function$;
commit;
;
-- Rollback of 3327: puts back the definition before it. No table changed.
begin;
create or replace function public.project_pmo_positions(p_project_ids uuid[] DEFAULT NULL::uuid[])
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
    -- 3222: approved labour, one read for all the projects
    select k.project_id, k.amount, k.amount is null, null::numeric, false
      from public.project_labour_cost(array(select p4.id from proj p4), null, null) k   -- mut:labour_positions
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
commit;
;
-- Rollback of 3326: puts back the definition before it. No table changed.
begin;
create or replace function public.project_finance_actuals(p_project_id uuid)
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
    union all
    select k.category, k.amount, k.as_of from public.project_labour_cost(array[p_project_id], null, null) k where k.as_of is not null   -- mut:labour_finance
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
commit;
;
-- Rollback of 3325: puts back the definition before it. No table changed.
begin;
create or replace function public.work_order_cost_amounts_unrounded(p_project_id uuid)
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
  -- 3223: the labour inside the project actual has its own rows, so the part without a work order is worked out without it.
  v_actual := (v_fin->>'total')::numeric;
  v_actual := v_actual - coalesce((v_fin->'labour'->>'amount')::numeric, 0);   -- mut:unassigned_labour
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
           c.claim_number, c.currency, c.amount, c.status = 'Paid' as paid,
           c.status in ('Approved', 'Paid') and (not v_erp or exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed')) as counted
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = p_project_id and c.kind = 'claim' and c.work_order_id is not null
  ), stock as materialized (
    select * from public.stock_issue_cost_lines(p_project_id)
  ), on_orders as (                                -- 3309: per claim, what a purchase carries that counts in a work order of the project
    select o.claim_id, sum(o.amount) as amount
      from public.claim_lines_in_work_order_cost(p_project_id,
             array(select b.id from bill_amounts b where not v_erp and b.work_order_id is not null and b.cost is distinct from 0         -- mut:link_wo_none mut:link_wo_bill
                   union all select s.record_id from stock s where s.work_order_id is not null and s.amount is distinct from 0),         -- mut:link_wo_stock_none
             array(select r.id from remainders r where not v_erp and r.work_order_id is not null and r.cost is distinct from 0)) o      -- mut:link_wo_balance
     group by o.claim_id
  ), in_project as (                               -- 3309: and what a purchase carries that counts in project cost
    select o.claim_id, sum(o.amount) as amount from public.claim_lines_in_project_cost(array[p_project_id]) o group by o.claim_id
  ), claim_cost as (
    select k.*, k.amount - coalesce(w.amount, 0) as cost, coalesce(w.amount, 0) as on_orders, coalesce(j.amount, 0) as in_project,
           w.amount is not null and w.amount = k.amount as carried
      from claim_rows k left join on_orders w on w.claim_id = k.id left join in_project j on j.claim_id = k.id
     where k.counted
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
    select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.cost,
           'counted'::text, null::numeric, null::text
      from claim_cost k where not k.carried
    union all
    select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from stock s
  ), allocated_sum as (
    select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from (
      select a.cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis') and a.source <> 'expense_claim'
      union all
      -- 3112: v_actual holds the paid claims, so they are allocated, not left over. 3309: an approved claim is beside v_actual, except for the lines whose
      -- purchase is in v_actual without a work order: those take that spending out of the part without a work order.
      select case when v_erp or k.paid then k.cost else k.in_project - k.on_orders end from claim_cost k   -- mut:claims_wo_once mut:link_wo_overlap
    ) x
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
  select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency,
         null::text,
         -- The four roles read the cost of every work order. An engineer does not, so the reason must not tell them of a hidden purchase.
         case when public.auth_role() in ('Admin', 'Executive', 'Finance', 'Project Manager') or not exists (
                select 1 from public.expense_claim_lines l
                 where l.claim_id = k.id and l.org_id = v_org and l.procurement_id is not null
                   and not exists (select 1 from public.procurements_masked m where m.id = l.procurement_id)                                        -- the purchases that the reader can open
                   and not exists (select 1 from bill_amounts b where b.procurement_id = l.procurement_id and b.cost is distinct from 0
                                      and b.work_order_id in (select public.actor_engineer_work_orders()))                                           -- mut:link_hidden_bill
                   and not exists (select 1 from remainders r where r.id = l.procurement_id and r.cost is distinct from 0
                                      and r.work_order_id in (select public.actor_engineer_work_orders())))                                          -- mut:link_hidden_balance
              then 'counted-with-purchase' else 'outside-basis' end,                                                                                 -- mut:link_hidden_reason
         null::numeric, null::text, null::uuid
    from claim_cost k where k.carried                                                                      -- mut:link_wo_shown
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
commit;
;
-- Rollback of 3324: puts back the definition before it. No table changed.
begin;
create or replace function public.work_order_dashboard_costs(p_project_ids uuid[])
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
begin
  if public.actor_is_light() or not public.is_active_member()
     or coalesce(public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager'), true) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  return (
    with orders as materialized (
      select w.id, w.project_id, w.currency
        from public.work_orders w
       where w.org_id = (select public.auth_org_id()) and (p_project_ids is null or w.project_id = any(p_project_ids))
         and (p_project_ids is not null or public.project_money_in_scope(w.project_id))
    ), projects as (
      -- 3085: every visible project: only those with a cost document on a work order. Named projects: all of them, so a
      -- project the caller may not read is still refused by work_order_cost_amounts.
      select distinct project_id from orders where p_project_ids is not null
      union
      select k.project_id from public.work_order_cost_projects() k
       where p_project_ids is null and k.project_id in (select project_id from orders)
    ), costs as materialized (
      select p.project_id, c.work_order_id, c.currency, c.amount
        from projects p
        cross join lateral public.work_order_cost_amounts(p.project_id) c
       where c.reason in ('counted', 'unresolved-direct') and c.work_order_id is not null and not c.before_start   -- mut:dashboard_start
    ), direct as (
      select w.id,
             case when count(c.amount) = count(*) then sum(c.amount::numeric) end as amount
        from orders w
        join costs c on c.project_id = w.project_id and c.work_order_id = w.id and c.currency = w.currency
       group by w.id
    ), plan as (
      select w.id, sum(l.value) as amount
        from orders w
        join public.work_order_plan_lines l on l.project_id = w.project_id and l.work_order_id = w.id
       where l.kind = 'direct_budget'
         and l.category_id is null
       group by w.id
    )
    select coalesce(jsonb_agg(jsonb_build_object(
      'workOrderId', w.id,
      'currency', w.currency,
      'direct', case when d.id is null then '0.00' else round(d.amount, 2)::text end,
      'plan', round(p.amount, 2)::text
    )), '[]'::jsonb)
      from orders w
      left join direct d on d.id = w.id
      left join plan p on p.id = w.id
  );
end
$function$;
commit;
;
-- Rollback of 3323: puts back the definition before it. No table changed.
begin;
create or replace function public.work_order_cost_category_rollup(p_work_order_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_project uuid;
  v_currency text;
  v_result jsonb;
begin
  perform public.assert_not_light();
  select w.project_id, w.currency into v_project, v_currency
    from public.work_orders w where w.id = p_work_order_id and w.org_id = v_org;
  if v_project is null then
    raise exception 'work order not found' using errcode = 'P0002';
  end if;
  -- The readers of work-order money: Admin, Executive, Finance and Project Manager, and an Engineer with the job role
  -- only on a work order they work on (2822). The plan figures below are read for this work order alone.
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager')
         and not public.actor_engineer_works_on(p_work_order_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  -- The cost read is the gate: it refuses every caller who may not read this project's work-order money, and returns
  -- only the rows (and the masking) this caller may see. The same rows as the work order's direct cost: counted or
  -- unresolved, in the work order's currency.
  with costs as materialized (
    select c.source, c.record_id, c.occurred_on, c.amount, c.labour_class_id
      from public.work_order_cost_amounts(v_project) c
     where c.work_order_id = p_work_order_id and c.reason in ('counted', 'unresolved-direct')
       and c.currency is not distinct from v_currency and not c.before_start                                -- mut:rollup_start
  ), hire as materialized (
    select s.asset_id, s.rate_unit, s.window_from, s.window_to, s.charge_category
      from public.equipment_settings_effective(v_org, null) s
     where s.basis = 'hire_rate'
  ), typed as (
    select c.*,
      case c.source
        when 'vendor_bill' then (select p.budget_category from public.procurement_invoices i
                                   join public.procurements p on p.id = i.procurement_id and p.org_id = v_org
                                  where i.id = c.record_id and i.org_id = v_org)
        when 'purchase_balance' then (select p.budget_category from public.procurements p
                                       where p.id = c.record_id and p.org_id = v_org)
        when 'expense_claim' then (select x.budget_category from public.expense_claims x
                                    where x.id = c.record_id and x.org_id = v_org)
        when 'equipment_usage' then (select case when count(*) > 0 and count(*) = count(h.charge_category)
                                                   and count(distinct h.charge_category) = 1
                                                 then min(h.charge_category::text)::public.budget_category end
                                       from public.equipment_usage_entries e
                                       join hire h on h.asset_id = e.asset_id and e.unit = h.rate_unit
                                                  and e.work_date between h.window_from and h.window_to
                                      where e.id = c.record_id and e.org_id = v_org)
      end as budget_category,
      case when c.source in ('timesheet_entry', 'attendance_day', 'headcount_day') and c.record_id is not null
           then c.labour_class_id end as class_id,
      -- A paid balance carries no date of its own: the purchase's date in the organisation's time zone.
      coalesce(c.occurred_on, case when c.source = 'purchase_balance' then
        (select public.org_date(v_org, p.created_at) from public.procurements p where p.id = c.record_id and p.org_id = v_org) end) as on_date
      from costs c
  ), classified as (
    select t.source, t.record_id, t.amount,
      case when t.on_date is null or (t.budget_category is null and t.class_id is null) then null else (
        select m.category_id from public.work_order_cost_category_maps m
         where m.org_id = v_org and m.effective_from <= t.on_date
           and m.budget_category is not distinct from t.budget_category
           and m.labour_class_id is not distinct from t.class_id
         order by m.effective_from desc limit 1) end as category_id
      from typed t
  ), plan_rows as (
    select l.category_id, l.value from public.work_order_plan_lines l
     where l.org_id = v_org and l.work_order_id = p_work_order_id and l.kind = 'direct_budget'
       and l.section_id is null and l.discipline_id is null
  ), figures as (
    select (select p.value from plan_rows p where p.category_id is null) as total,
           (select sum(p.value) from plan_rows p where p.category_id is not null) as portions
  ), cats as (
    select category_id from classified where category_id is not null
    union
    select category_id from plan_rows where category_id is not null
  )
  select jsonb_build_object(
    'work_order_id', p_work_order_id,
    'currency', v_currency,
    'categories', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', k.id, 'code', k.code, 'name', k.name, 'archived', k.archived_at is not null,
        'plan', (select round(p.value, 2)::text from plan_rows p where p.category_id = k.id),
        'actual', case when exists (select 1 from classified x where x.category_id = k.id and x.amount is null) then null
                       else round(coalesce((select sum(x.amount::numeric) from classified x where x.category_id = k.id), 0), 2)::text end
      ) order by lower(k.name), k.code, k.id)
        from cats join public.work_order_cost_categories k on k.id = cats.category_id and k.org_id = v_org), '[]'::jsonb),
    'uncategorised', case when exists (select 1 from classified x where x.category_id is null) then jsonb_build_object(
        'actual', case when exists (select 1 from classified x where x.category_id is null and x.amount is null) then null
                       else round((select sum(x.amount::numeric) from classified x where x.category_id is null), 2)::text end) end,
    'unallocated', (select case when f.total is not null and f.total - coalesce(f.portions, 0) <> 0
                                then jsonb_build_object('plan', round(f.total - coalesce(f.portions, 0), 2)::text) end from figures f),
    'lines', coalesce((select jsonb_agg(jsonb_build_object('source', x.source, 'record_id', x.record_id, 'category_id', x.category_id)
                                        order by x.source, x.record_id)
                         from classified x where x.record_id is not null and x.category_id is not null), '[]'::jsonb)
  ) into v_result;
  return v_result;
end $function$;
commit;
;
-- Rollback of 3322: puts back the definition before it. No table changed.
begin;
create or replace function public.project_work_order_panels(p_project_id uuid, p_include_cost boolean DEFAULT false, p_include_discipline boolean DEFAULT false, p_include_revenue boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
declare
  v_cost boolean := coalesce(p_include_cost, false);
  v_disc boolean := coalesce(p_include_discipline, false);
  v_rev boolean := coalesce(p_include_revenue, false);
begin
  if p_project_id is null then
    raise exception 'project_work_order_panels: project is required' using errcode = '22004';
  end if;

  return jsonb_build_object(
    -- The plan-versus-actual roll-up's own work-order rows: the same facts it reads off the record. Only a caller the
    -- plan panel reads for gets them (and the money rows below): every section here is money.
    'workOrders', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', w.id, 'wo_number', w.wo_number, 'title', w.title, 'status', w.status, 'currency', w.currency
      ) order by w.id), '[]'::jsonb)
      from public.work_orders w
      where w.project_id = p_project_id
    ) end,
    -- The shipped per-work-order billing view (the page's own revenue read; the caller's RLS scopes it).
    'billing', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(b) order by b.work_order_id), '[]'::jsonb)
      from public.work_order_billing b
      where b.project_id = p_project_id
    ) end,
    'costAmounts', case when v_cost then (
      select coalesce(jsonb_agg(to_jsonb(c) order by c.record_id, c.source), '[]'::jsonb)
      from public.work_order_cost_amounts(p_project_id) c
    ) end,
    'planLines', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id, 'work_order_id', p.work_order_id, 'section_id', p.section_id, 'discipline_id', p.discipline_id,
        'category_id', p.category_id,
        'kind', p.kind, 'value', p.value::text, 'note', p.note
      ) order by p.id), '[]'::jsonb)
      from public.work_order_plan_lines p
      where p.project_id = p_project_id
    ) end,
    'sharedSplit', case when v_cost then (
      select coalesce(jsonb_agg(jsonb_build_object('work_order_id', s.work_order_id, 'percent', s.percent)
        order by s.work_order_id), '[]'::jsonb)
      from public.project_shared_cost_splits s
      where s.project_id = p_project_id
    ) end,
    -- The project-finances projection the plan roll-up takes its project revenue from.
    'finances', case when v_cost then (select public.get_project_finances(p_project_id)) end,
    'disciplines', case when v_disc then (
      select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'code', d.code, 'name', d.name)
        order by d.name, d.code), '[]'::jsonb)
      from public.cost_disciplines d
      where d.org_id = (select public.auth_org_id()) and d.archived_at is null
    ) end,
    'disciplineRevenue', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_discipline_revenue(p_project_id) r
    ) end,
    'earnedBilled', case when v_disc then (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
      from public.project_work_order_earned_billed(p_project_id) r
    ) end,
    -- The organisation's own switches these panels gate on (the same rows and function their hooks read).
    'disciplineProfitEnabled', public.get_org_discipline_profit_enabled(),
    'revenueSettings', case when v_rev then (
      select jsonb_build_object('enabled', s.enabled, 'working_weekdays', s.working_weekdays)
      from public.org_revenue_plan_settings s
      where s.org_id = (select public.auth_org_id())
    ) end,
    'revenuePlan', case when v_rev then (select public.project_revenue_plan_vs_actual(p_project_id, null)) end,
    'dailyTarget', case when v_rev then (select public.project_daily_target_vs_actual(p_project_id, null)) end
  );
end
$function$;
commit;
;
-- Rollback of 3321: puts back the definition before it. No table changed.
begin;
create or replace function public.work_order_cost_amounts(p_project_id uuid)
 RETURNS TABLE(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date, reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid, labour_class_id uuid, before_start boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_cur text;
  v_pm boolean;
  v_eng boolean;
  v_hours boolean;
  v_start date := public.labour_project_cost_from(v_org);   -- null while labour is not part of project cost
begin
  perform public.assert_not_light();
  if not public.is_active_member() or public.auth_role() is null
     or (public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager') and not public.wo_cost_engineer_read(p_project_id)) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  select o.default_currency into v_cur from public.organizations o where o.id = v_org;
  v_pm := (select public.auth_role()) = 'Project Manager' or public.auth_role() not in ('Admin', 'Executive', 'Finance');   -- the engineer reads masked, like a Project Manager   -- mut:rr_eng_mask
  v_eng := public.auth_role() not in ('Admin', 'Executive', 'Finance', 'Project Manager');   -- reaching here through the engineer key only
  -- 2909: the hours-only rows go to the project's named manager or deputy at Project Manager level, never the engineer key.
  v_hours := (select public.auth_role()) = 'Project Manager'
             and exists (select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org
                          and (select auth.uid()) in (p.project_manager_id, p.deputy_manager_id));                  -- mut:hours_only_named

  -- the engineer reads only the work orders they work on (the project-wide and unattributed lines stay out of their read)
  return query select q.* from (
  with lines as materialized (
    select l.*, l.source = 'timesheet_entry' as sheet, coalesce(l.work_date < v_start, false) as early from public.labour_cost_lines(p_projects => array[p_project_id]) l
     where l.source <> 'timesheet_entry' or l.rate_id is not null
  )
  -- 1721: the labour lines. Per row, except a masked reader's priced money. Timesheet hours without a rate come from the base read below.
  select l.source, l.record_id, p_project_id, l.work_order_id, l.discipline_id, l.work_date, null::text,
         case when l.amount is null then null::text else v_cur end, l.amount::text,
         case when l.amount is null then 'no-rate' else 'counted' end,
         -- a head count without a rate has no hours: before the start date it shows people times 8, as project cost counts them
         case when l.early and l.source = 'headcount_day' and l.amount is null then (select h.head_count * 8 from public.headcount_days h where h.id = l.record_id) else l.hours end, 'hours'::text,   -- mut:crowd_hours
         case when v_pm then null::uuid when l.sheet then l.profile_id else l.worker_id end, l.class_id, l.early
    from lines l
   where not v_pm or l.amount is null
  union all
  -- 1933: a masked reader's labour money is one row per source, work order, discipline and before_start, with no class and no quantity.
  -- Its sum is the per-row sum Admin, Executive and Finance read. Timesheets follow the same rule as attendance and head counts.
  select l.source, null::uuid, p_project_id, l.work_order_id, l.discipline_id, null::date, null::text, v_cur,
         sum(l.amount)::text, 'counted', null::numeric, 'hours'::text, null::uuid, null::uuid, l.early      -- mut:pm_mask
    from lines l
   where v_pm and l.amount is not null
   group by l.source, l.work_order_id, l.discipline_id, l.early                                       -- mut:mask_start
  union all
  -- 2909: the project manager's (or deputy's) crew hours on those lines, one row per source and work order, with no money,
  -- class, discipline, record, date or person (reason 'hours-only', never summed as cost), so their crew hours are complete.
  -- Timesheet hours go to every masked reader, as before: they read those hours until now.
  select l.source, null::uuid, p_project_id, l.work_order_id, null::uuid, null::date, null::text, null::text,
         null::text, 'hours-only', sum(l.hours), 'hours'::text, null::uuid, null::uuid, l.early       -- mut:hours_only_no_money
    from lines l
   where v_pm and (v_hours or l.sheet) and l.amount is not null                                     -- mut:hours_of_sheets
   group by l.source, l.work_order_id, l.early
  union all
  select b.source, b.record_id, b.project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency,
         b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid,
         coalesce(b.source = 'timesheet_entry' and b.occurred_on < v_start, false)                           -- a timesheet line without a rate
    from public.work_order_cost_amounts_pre_labour(p_project_id) b
   where not (b.source = 'timesheet_entry' and exists (select 1 from lines x where x.sheet and x.record_id = b.record_id))
  ) q
  where not v_eng or q.work_order_id in (select public.actor_engineer_work_orders());   -- mut:rr_eng_wo_filter
end $function$;
commit;
;
-- Rollback of 3320: puts back the definition before it. No table changed.
begin;
create or replace function public.get_project_finances(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_result jsonb; v_role public.user_role := public.auth_role(); v_org uuid := public.auth_org_id();
begin
  if not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or (v_role not in ('Admin','Finance','Executive','Project Manager') and not (public.money_read_is_internal() and public.wo_cost_engineer_read(p_project_id))) then   -- mut:rr_eng_fin
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not exists(select 1 from public.projects p where p.id = p_project_id and p.org_id = v_org) or not public.project_money_in_scope(p_project_id) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  with invoice_rows as (
    select si.* from public.sales_invoices si
    where si.org_id = v_org and si.project_id = p_project_id
      and si.status in ('Submitted','Unpaid','Paid')
      and coalesce(si.erp_docstatus,1) <> 2 and si.erp_cancelled_at is null
      and si.paired_erp_invoice_id is null   -- 0498 (#1602, PD-ECA-11): count the ERP copy once
  ), invoice_gross as (
    select i.*, case
      when i.amount is null or i.amount::text in ('NaN','Infinity','-Infinity') then null
      when i.tax_treatment = 'inclusive' then i.amount
      when i.tax_treatment = 'exclusive' and i.tax_amount is not null
        and i.tax_amount::text not in ('NaN','Infinity','-Infinity') then i.amount + i.tax_amount
      else null end as gross
    from invoice_rows i
  ), inv as (
    select currency,count(*)::int as invoice_count,
      count(*) filter(where gross is null)::int as missing_gross,
      count(*) filter(where amount is null or amount::text in ('NaN','Infinity','-Infinity'))::int as missing_amount,
      count(*) filter(where erp_outstanding_amount is null or erp_outstanding_amount::text in ('NaN','Infinity','-Infinity'))::int as missing_outstanding,
      sum(amount) as invoiced,sum(erp_outstanding_amount) as outstanding,
      sum(gross-erp_outstanding_amount) as settled,
      case when count(distinct tax_treatment) = 1 then min(tax_treatment) else 'mixed' end as tax_basis
    from invoice_gross group by currency
  ), work as (
    select w.currency,
      count(*) filter(where w.net is null or w.net::text in ('NaN','Infinity','-Infinity')
                     or w.recovery is null or w.recovery::text in ('NaN','Infinity','-Infinity'))::int as missing_work,
      sum(w.net+w.recovery) as revenue
    from public.sales_invoice_work_billed w join invoice_rows i on i.id = w.id and i.org_id = w.org_id
    where not w.is_down_payment group by w.currency
  ), chosen_budget as (
    select v.* from public.budget_versions v
    where v.org_id = v_org and v.project_id = p_project_id and v.status in ('Active','Draft')
    order by (v.status = 'Active') desc,v.version desc,v.created_at desc,v.id desc limit 1
  ), budget_sum as (
    select case when count(*) filter(where li.budgeted_amount is null
                    or li.budgeted_amount::text in ('NaN','Infinity','-Infinity')) > 0 then null
                else coalesce(sum(li.budgeted_amount),0) end as amount
    from public.budget_line_items li join chosen_budget b on b.id = li.budget_version_id and b.org_id = li.org_id
  ), gl as (
    select * from public.project_finance_actuals(p_project_id)
  ), on_orders as materialized (                   -- 3306: per category, the paid claims in the spending whose purchase is an open order
    select o.category, o.amount
      from public.claims_on_open_orders(case when public.holds_spend_approval_authority(v_role) then array[p_project_id] else '{}'::uuid[] end) o
  ), contract_rows as (
    select i.id, i.si_number, i.pmo_number, i.invoice_date,
           case when i.currency <> p.currency or p.tax_treatment not in ('inclusive','exclusive')
                     or i.tax_treatment not in ('inclusive','exclusive') or i.amount is null or i.tax_amount is null
                     or i.amount::text in ('NaN','Infinity','-Infinity') or i.tax_amount::text in ('NaN','Infinity','-Infinity')
                then null
                when i.tax_treatment = p.tax_treatment then i.amount
                when p.tax_treatment = 'inclusive' then i.amount+i.tax_amount
                else i.amount-i.tax_amount end as amount
    from invoice_rows i cross join public.projects p
    -- #1471 FR-006: only Contract billing draws down the contract. `inv`, `work`, settlement, outstanding, cash and
    -- margin inputs keep reading invoice_rows (both kinds), which is what makes FR-007 hold by construction.
    where p.id = p_project_id and i.billing_kind = 'contract'
  ), contract_sum as (
    select case when count(*) filter(where amount is null) > 0 then null
                else coalesce(sum(amount),0) end as amount from contract_rows
  ), target_invoices as (
    select si.*
      from public.sales_invoices si
     where si.org_id = v_org and si.project_id = p_project_id
       and si.paired_erp_invoice_id is null   -- 0498 (#1602): a paired copy never carries receipts, and none is read through it
  ), candidate_receipt_ids as materialized (
    -- UNION deduplicates the receipt before any allocation fan-out, regardless of which identity path matched.
    -- 0731 (#1415): a PMO receipt reaches a project through its LIVE ALLOCATIONS on that project's invoices (an on-account receipt reaches none).
    select a.incoming_payment_id as id
      from public.incoming_payment_allocations a
      join target_invoices ti on ti.org_id = a.org_id and ti.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id and ti.id = ip.sales_invoice_id
     where ip.org_id = v_org and not ip.pmo_native
       and (ip.allocation_details is null or jsonb_array_length(ip.allocation_details) > 0)
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_id', ti.id::text))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
    union
    select ip.id
      from public.incoming_payments ip
      join target_invoices ti on ti.org_id = ip.org_id
      join public.external_refs er on er.org_id = ti.org_id and er.domain = 'revenue'
       and er.pmo_record_id = ti.id::text
       and ip.allocation_details @> jsonb_build_array(jsonb_build_object('invoice_number', er.external_record_id))
     where ip.org_id = v_org and not ip.pmo_native
       and ip.allocation_details is not null and jsonb_array_length(ip.allocation_details) > 0
  ), receipt_scope as (
    select ip.*
      from public.incoming_payments ip
      join candidate_receipt_ids cr on cr.id = ip.id
     where ip.org_id = v_org
  ), receipt_allocations as (
    select r.id as receipt_id, r.org_id as receipt_org_id, r.sales_invoice_id as receipt_invoice_id,
           r.currency as receipt_currency, a.ordinality::int as allocation_ordinal,
           ap.invoice_id_text, ap.invoice_number_text, ap.currency_text, ap.allocation_amount,
           coalesce(ap.shape_valid, false) as shape_valid,
           by_id.id as resolved_invoice_id, by_id.project_id as resolved_invoice_project_id,
           by_id.currency as resolved_invoice_currency, by_id.pmo_native as resolved_invoice_native,
           by_id.status as resolved_invoice_status, by_id.erp_docstatus as resolved_invoice_docstatus,
           by_id.erp_cancelled_at as resolved_invoice_cancelled_at,
           by_number.id as number_invoice_id, by_number.project_id as number_invoice_project_id,
           coalesce(by_id.id, by_number.id) as source_invoice_id,
           (by_id.id is not null and by_number.id is not null and by_id.id is distinct from by_number.id) as identity_conflict,
           (by_id.id is not null and
             case when r.pmo_native then
               by_id.pmo_native and by_id.status in ('Unpaid','Paid') and by_id.erp_docstatus is null
                 and by_id.erp_cancelled_at is null and by_id.project_id = p_project_id
             else
               not by_id.pmo_native and by_id.status in ('Submitted','Unpaid','Paid') and by_id.erp_docstatus = 1
                 and by_id.erp_cancelled_at is null
             end) as invoice_lifecycle_valid,
           (ap.currency_text is not null and ap.currency_text ~ '^[A-Z]{3}$'
             and ap.currency_text = r.currency and ap.currency_text = by_id.currency) as currency_valid
      from receipt_scope r
      left join lateral jsonb_array_elements(
        case when not r.pmo_native and jsonb_typeof(r.allocation_details) = 'array'
             then r.allocation_details else '[]'::jsonb end
      ) with ordinality as a(value, ordinality) on true
      cross join lateral (
        select a.value->>'invoice_id' as invoice_id_text,
               a.value->>'invoice_number' as invoice_number_text,
               a.value->>'currency' as currency_text,
               case when length(a.value->>'amount') <= 15
                          and a.value->>'amount' ~ '^[0-9]+[.][0-9]{2}$'
                    then (a.value->>'amount')::numeric end as allocation_amount,
               (jsonb_typeof(a.value) = 'object'
                 and a.value ? 'invoice_id' and jsonb_typeof(a.value->'invoice_id') in ('string','null')
                 and a.value ? 'invoice_number' and jsonb_typeof(a.value->'invoice_number') in ('string','null')
                 and a.value ? 'amount' and jsonb_typeof(a.value->'amount') in ('string','null')
                 and a.value ? 'currency' and jsonb_typeof(a.value->'currency') in ('string','null')) as shape_valid
      ) ap
      left join public.sales_invoices by_id
        on by_id.org_id = r.org_id
       and by_id.id = case when ap.invoice_id_text ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                           then ap.invoice_id_text::uuid end
      left join public.external_refs er
        on er.org_id = r.org_id and er.domain = 'revenue' and er.external_record_id = ap.invoice_number_text
      left join public.sales_invoices by_number
        on by_number.org_id = r.org_id and by_number.id::text = er.pmo_record_id
  ), receipt_allocation_totals as (
    select ra.receipt_id,
           count(ra.allocation_ordinal)::int as allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not ra.shape_valid or ra.allocation_amount is null))::int as invalid_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (ra.resolved_invoice_id is null
               or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id)))::int as unresolved_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and (not coalesce(ra.currency_valid, false)))::int as currency_mismatch_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
             and not coalesce(ra.invoice_lifecycle_valid, false))::int as invalid_invoice_lifecycle_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id = p_project_id)::int as target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null
             and ra.resolved_invoice_project_id is distinct from p_project_id)::int as non_target_allocation_count,
           count(*) filter (where ra.allocation_ordinal is not null and ra.identity_conflict)::int as identity_conflict_count,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null), 0::numeric) as allocated_total,
           coalesce(sum(ra.allocation_amount) filter (where ra.allocation_ordinal is not null
             and ra.allocation_amount is not null and ra.resolved_invoice_project_id = p_project_id), 0::numeric) as target_allocated_total,
           coalesce(bool_or(ra.source_invoice_id = ra.receipt_invoice_id) filter (where ra.allocation_ordinal is not null), false) as fk_allocation_matches
      from receipt_allocations ra
     group by ra.receipt_id
  ), native_invoice_allocations as materialized (
    select a.incoming_payment_id, a.cash_amount, a.currency, ni.pmo_native, ni.status,
           ni.erp_docstatus, ni.erp_cancelled_at, ni.currency as invoice_currency
      from public.incoming_payment_allocations a
      join target_invoices ni on ni.org_id = a.org_id and ni.id = a.sales_invoice_id
     where a.org_id = v_org and a.reversed_at is null
  ), native_alloc as (
    -- 0731: per PMO receipt, what its live allocations on THIS project's invoices carry in cash, and whether any of them fails the
    -- invoice lifecycle or currency check (the checks the receipt's one invoice link used to carry).
    select a.incoming_payment_id as receipt_id,
           coalesce(sum(a.cash_amount), 0::numeric) as native_cash,
           count(*) filter (where not (a.pmo_native and a.status in ('Unpaid','Paid') and a.erp_docstatus is null
                                       and a.erp_cancelled_at is null))::int as native_lifecycle_bad,
           count(*) filter (where a.currency is distinct from a.invoice_currency or a.currency is distinct from r.currency)::int as native_currency_bad
      from native_invoice_allocations a
      join receipt_scope r on r.id = a.incoming_payment_id
     group by a.incoming_payment_id
  ), receipt_facts as (
    select r.*,
           coalesce(at.allocation_count, 0) as allocation_count,
           coalesce(at.invalid_allocation_count, 0) as invalid_allocation_count,
           coalesce(at.unresolved_allocation_count, 0) as unresolved_allocation_count,
           coalesce(at.currency_mismatch_count, 0) as currency_mismatch_count,
           coalesce(at.invalid_invoice_lifecycle_count, 0) as invalid_invoice_lifecycle_count,
           coalesce(at.target_allocation_count, 0) as target_allocation_count,
           coalesce(at.non_target_allocation_count, 0) as non_target_allocation_count,
           coalesce(at.identity_conflict_count, 0) as identity_conflict_count,
           coalesce(at.allocated_total, 0::numeric) as allocated_total,
           coalesce(at.target_allocated_total, 0::numeric) as target_allocated_total,
           coalesce(at.fk_allocation_matches, false) as fk_allocation_matches,
           coalesce(na.native_cash, 0::numeric) as native_cash,
           coalesce(na.native_lifecycle_bad, 0) as native_lifecycle_bad,
           coalesce(na.native_currency_bad, 0) as native_currency_bad,
           coalesce((r.cancelled_at is not null or
             (not r.pmo_native and (r.erp_cancelled_at is not null or r.erp_docstatus = 2
               or r.erp_docstatus = 0 or (r.status = 'Scheduled' and r.erp_docstatus is null)))), false) as is_excluded,
           (r.pmo_native and r.status = 'Paid' and r.erp_docstatus is null and r.erp_cancelled_at is null)
             or (not r.pmo_native and r.status = 'Paid' and r.erp_docstatus = 1
               and r.erp_cancelled_at is null and r.cancelled_at is null) as posting_confirmed,
           (r.amount is not null and r.amount::text ~ '^[0-9]+[.][0-9]{2}$' and r.amount < 1000000000000
             and r.received_amount is not null and r.received_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.received_amount < 1000000000000
             and r.withheld_amount is not null and r.withheld_amount::text ~ '^[0-9]+[.][0-9]{2}$'
             and r.withheld_amount < 1000000000000) as header_money_valid,
           (r.currency is not null and r.currency ~ '^[A-Z]{3}$') as receipt_currency_valid
      from receipt_scope r
      left join receipt_allocation_totals at on at.receipt_id = r.id
      left join native_alloc na on na.receipt_id = r.id
  ), receipt_reason_rows as (
    select rf.id as receipt_id, 'posting-unconfirmed'::text as reason
      from receipt_facts rf where not rf.is_excluded and not coalesce(rf.posting_confirmed, false)
    union all
    select rf.id, 'allocation-unreported'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.allocation_details is null
    union all
    select ra.receipt_id, 'allocation-invalid'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (not ra.shape_valid or ra.allocation_amount is null)
    union all
    select ra.receipt_id, 'allocation-unresolved'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null
       and (ra.resolved_invoice_id is null
         or (ra.number_invoice_project_id = p_project_id and ra.resolved_invoice_id is distinct from ra.number_invoice_id))
    union all
    select ra.receipt_id, 'currency-mismatch'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and not coalesce(ra.currency_valid, false)
    union all
    select ra.receipt_id, 'source-inconsistent'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.identity_conflict
    union all
    select ra.receipt_id, 'invoice-lifecycle'
      from receipt_allocations ra join receipt_facts rf on rf.id = ra.receipt_id
     where not rf.is_excluded and ra.allocation_ordinal is not null and ra.resolved_invoice_id is not null
       and not coalesce(ra.invoice_lifecycle_valid, false)
    union all
    select rf.id, 'invoice-lifecycle'
      from receipt_facts rf where not rf.is_excluded and rf.pmo_native and rf.native_lifecycle_bad > 0
    union all
    select rf.id, 'currency-mismatch'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.receipt_currency_valid, false)
         or (rf.pmo_native and rf.native_currency_bad > 0))
    union all
    select rf.id, 'source-inconsistent'
      from receipt_facts rf where not rf.is_excluded and
       (not coalesce(rf.header_money_valid, false)
         or rf.amount is distinct from (rf.received_amount + rf.withheld_amount)
         or (not rf.pmo_native and rf.allocation_count > 0 and rf.sales_invoice_id is not null
             and not rf.fk_allocation_matches)
         or (not rf.pmo_native and rf.allocated_total > rf.amount)
         or (not rf.pmo_native and rf.withheld_amount = 0 and rf.allocated_total > rf.received_amount)
         or (not rf.pmo_native and rf.withheld_amount > 0 and rf.allocation_count > 0
             and rf.allocated_total <> rf.amount))
    union all
    select rf.id, 'ambiguous-withholding'
      from receipt_facts rf where not rf.is_excluded and not rf.pmo_native and rf.withheld_amount > 0
       and (rf.allocation_count = 0 or rf.target_allocation_count <> rf.allocation_count
         or rf.allocated_total <> rf.amount or rf.invalid_allocation_count > 0
         or rf.unresolved_allocation_count > 0 or rf.currency_mismatch_count > 0
         or rf.invalid_invoice_lifecycle_count > 0)
  ), receipt_reasons as (
    select rr.receipt_id, array_agg(distinct rr.reason order by rr.reason) as reasons
      from receipt_reason_rows rr group by rr.receipt_id
  ), receipt_classified as (
    select rf.*,
           coalesce(rr.reasons, array[]::text[]) as reasons,
           case when rf.pmo_native then rf.native_cash
                when rf.withheld_amount > 0 then rf.received_amount
                else rf.target_allocated_total end as cash_amount
      from receipt_facts rf
      left join receipt_reasons rr on rr.receipt_id = rf.id
     where not rf.is_excluded
  ), receipt_cash_buckets as (
    select rc.currency, sum(rc.cash_amount)::text as amount
      from receipt_classified rc
     where cardinality(rc.reasons) = 0
     group by rc.currency
  ), receipt_bucket_json as (
    select coalesce(jsonb_agg(jsonb_build_object('currency', b.currency, 'amount', b.amount) order by b.currency), '[]'::jsonb) as buckets
      from receipt_cash_buckets b
  ), receipt_cash_payload as (
    select case when count(*) filter (where cardinality(rc.reasons) > 0) > 0 then
      jsonb_build_object('state','incomplete','buckets','[]'::jsonb,'receipt_count',count(*)::int,
        'reasons',coalesce((select jsonb_agg(reason order by reason) from
          (select distinct reason from receipt_reason_rows) distinct_reasons),'[]'::jsonb))
      else jsonb_build_object('state','known','buckets',(select buckets from receipt_bucket_json),'receipt_count',count(*)::int)
      end as payload
      from receipt_classified rc
  )
  select jsonb_build_object(
    'project_id',p.id,
    'contract_invoiced',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                           then null else cs.amount::text end,
    'remaining_to_invoice',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                                    or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                               then null else (p.contract_value-cs.amount)::text end,
    -- #1471 FR-009: present only when comparable Contract billing exceeds a known contract value. Built from the same
    -- contract_rows as contract_invoiced, so the list reconciles to contract_billing by construction.
    'contract_excess',case when p.contract_value is null or p.tax_treatment not in ('inclusive','exclusive')
                              or p.contract_value < 0 or p.contract_value::text in ('NaN','Infinity','-Infinity')
                              or cs.amount is null or cs.amount <= p.contract_value then null
                      else jsonb_build_object(
                        'amount',(cs.amount-p.contract_value)::text,
                        'contract_billing',cs.amount::text,
                        'contributors',coalesce((select jsonb_agg(jsonb_build_object(
                            'invoice_id',r.id,'invoice_number',coalesce(r.si_number,r.pmo_number),
                            'invoice_date',r.invoice_date,'contribution',r.amount::text)
                          order by r.invoice_date desc nulls last,r.id) from contract_rows r where r.amount <> 0),'[]'::jsonb)) end,
    'cash_received',(select payload from receipt_cash_payload),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object(
      'currency',i.currency,'invoice_count',i.invoice_count,'missing_amount',i.missing_amount,
      'missing_outstanding',i.missing_outstanding,'tax_basis',i.tax_basis,
      'invoiced',case when i.missing_amount = 0 then i.invoiced::text end,
      'outstanding',case when i.missing_outstanding = 0 then i.outstanding::text end,
      'settled',case when i.missing_gross = 0 and i.missing_outstanding = 0 then i.settled::text end,
      'work_revenue',case when coalesce(w.missing_work,0) = 0 then coalesce(w.revenue,0)::text end,
      'missing_work',coalesce(w.missing_work,0)
    ) order by i.currency) from inv i left join work w on w.currency = i.currency),'[]'::jsonb),
    'budget',(select jsonb_build_object('id',b.id,'name',b.name,'version',b.version,'status',b.status,
                                      'currency',b.currency,'amount',bs.amount::text)
              from chosen_budget b cross join budget_sum bs),
    'actuals',jsonb_build_object(
      'currency',case when public.org_reads_erp_ledger() then coalesce((select m.attrs->>'currency' from public.external_master_records m where m.org_id = p.org_id and m.external_tier = 'odoo' and m.kind = 'company' and m.tombstoned_at is null and m.attrs->>'currency' ~ '^[A-Z]{3}$' order by m.active desc, m.external_id limit 1), o.default_currency) else p.currency end,'as_of',(select max(actuals_as_of) from gl),
      'excludes_restricted_rows',not coalesce(public.holds_spend_approval_authority(v_role),false),
      'total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and actuals_to_date is null) > 0 then null
                          else sum(actuals_to_date) filter(where mapped) end::text from gl),
      -- 0376 (#1271): the split of `total` into ERP-project-tagged and rule-attributed cost.
      'tagged_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and tagged_to_date is null) > 0 then null
                          else sum(tagged_to_date) filter(where mapped) end::text from gl),
      'attributed_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and attributed_to_date is null) > 0 then null
                          else sum(attributed_to_date) filter(where mapped) end::text from gl),
      -- 0497 (#1519, FR-EQU-051): the hire-rate internal charge, inside `total`, stated on its own.
      'equipment_charge_total',(select case when count(*) filter(where mapped) = 0
                                  or count(*) filter(where mapped and equipment_charge_to_date is null) > 0 then null
                          else sum(equipment_charge_to_date) filter(where mapped) end::text from gl),
      'categories',(select jsonb_agg(jsonb_build_object('category',category,'mapped',mapped,
                                                       'amount',actuals_to_date::text,
                                                       'tagged_amount',tagged_to_date::text,
                                                       'attributed_amount',attributed_to_date::text,
                                                       'equipment_charge_amount',equipment_charge_to_date::text)
                                     -- 3306: what a screen adds back when it takes spending and open orders off the budget of the category. No key without such a claim.
                                     || coalesce((select jsonb_build_object('claims_on_orders', k.amount::text) from on_orders k where k.category = gl.category), '{}'::jsonb)   -- mut:link_used_category
                                     order by category) from gl where category is not null)  -- 0497
    ) || coalesce((select jsonb_build_object('uncategorized', jsonb_build_object('amount', source_sum::text)) from gl where category is null), '{}'::jsonb)
      -- 3222: labour inside `total` and inside the category Labor, stated on its own. No key while labour is not counted.
      || coalesce((select jsonb_build_object('labour', jsonb_build_object('from', k.count_from, 'amount', round(k.amount, 2)::text, 'hours', k.hours::text,
                                                                           'unpriced_hours', k.unpriced_hours::text, 'unknown', k.amount is null))
                     from public.project_labour_cost(array[p.id], null, null) k), '{}'::jsonb)   -- mut:labour_key
  ) into v_result from public.projects p join public.organizations o on o.id = p.org_id
    cross join contract_sum cs where p.id = p_project_id;
  return v_result;
end $function$;
commit;
;
