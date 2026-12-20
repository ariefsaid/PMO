-- 3015: the management pack computes earned value for every project and month in one pass, and carries what /finance/reports read elsewhere.
-- get_management_pack called project_line_earned once per project and month. The earned set is now one set-based query with the same formula.
-- The pack also returns project_manager_name on each project and an invoice_counts array (submitted invoices per project and currency),
-- so the page no longer reads every project and every invoice for a name and a count.
-- Same guards, language, volatility, security mode, search path, grants, default range and every existing output key and value.
-- drops: get_management_pack(date,date) | "p.start_date, p.end_date, p.project_manager_id, c.name as client_name," | the project list gains the manager name
-- drops: get_management_pack(date,date) | "select p.id as project_id, m.month::date as month, x.earned_value" | earned is computed set-based over all projects and months
-- drops: get_management_pack(date,date) | "from proj p" | earned is computed set-based over all projects and months
-- drops: get_management_pack(date,date) | "cross join generate_series(v_from - interval '1 month', v_to, interval '1 month') as m(month)" | the month series is the months CTE
-- drops: get_management_pack(date,date) | "cross join lateral (select coalesce(sum(e.earned_value), 0) as earned_value" | earned is computed set-based over all projects and months
-- drops: get_management_pack(date,date) | "from public.project_line_earned(p.id, m.month::date) e) x" | earned is computed set-based over all projects and months
-- drops: get_management_pack(date,date) | "where exists (select 1 from public.boq_items b where b.project_id = p.id)" | the contract-line project set is the ev_proj CTE
-- drops: get_management_pack(date,date) | "'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb)" | the earned key now ends with a comma before the invoice_counts key
-- No begin/commit: the rollback round trip wraps this file in its own transaction.
-- Rollback: supabase/migrations/rollback/3019_management_pack_earned_one_pass_down.sql
create or replace function public.get_management_pack(p_from date default null, p_to date default null)
  returns jsonb language plpgsql stable set search_path = public as $$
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
           w.net + w.recovery as net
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
  in_window as (
    select project_id, currency, month, sum(net) as net, count(*)::int as invoice_count
      from counted where month >= v_from
     group by project_id, currency, month
  ),
  before_window as (
    select project_id, currency, sum(net) as net, count(*)::int as invoice_count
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
    -- ⚑ 0810, 3015: projects with contract lines recognise per-line earned value as at the end of each month from the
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
    'progress', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from progress g), '[]'::jsonb),
    'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb),
    'invoice_counts', coalesce((select jsonb_agg(to_jsonb(c) order by c.project_id nulls last, c.currency) from invoice_counts c), '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $$;
revoke all     on function public.get_management_pack(date, date) from public, anon;
grant  execute on function public.get_management_pack(date, date) to authenticated;
