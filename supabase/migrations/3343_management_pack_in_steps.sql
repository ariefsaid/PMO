-- The management pack works in steps, and not in one large statement (#3757).
-- The one statement read the billed work four times and the projects, the progress and the work orders once, each with the read rules of the table, and all
-- of it was planned and held together. The highest memory of one connection was 16 to 18 MB. Now it is 9 to 10 MB, and the pack is faster.
-- The billed work is read once. Its groups, the projects, the earned value, the invoice counts and the progress are statements of their own.
-- The answer and the refusals do not change: 3343_management_pack_in_steps.test.sql. Rollback: rollback/3343_management_pack_in_steps_down.sql.
-- drops: get_management_pack(date,date) | "v_result jsonb;" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "with counted as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "and w.net is not null" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "select w.currency, date_trunc('month', w.invoice_date)::date as month, count(*)::int as invoice_count" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "from public.sales_invoice_work_billed w" | The billed work is read once, in the step billed.
-- drops: get_management_pack(date,date) | "where w.org_id = v_org" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "and w.status in ('Submitted', 'Unpaid', 'Paid')" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "and w.net is null" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "and not w.is_down_payment" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "group by w.currency, date_trunc('month', w.invoice_date)::date" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "from public.sales_invoice_work_billed w" | The billed work is read once, in the step billed.
-- drops: get_management_pack(date,date) | "where w.org_id = v_org" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "and w.status in ('Submitted', 'Unpaid', 'Paid')" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "and w.net is null" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "and w.invoice_date is not null" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "and w.invoice_date < (v_to + interval '1 month')::date" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "and not w.is_down_payment" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "proj as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "or exists (select 1 from in_window w where w.project_id = p.id))" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "months as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "select p.id from proj p where exists (select 1 from public.boq_items b where b.project_id = p.id)" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "invoice_counts as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | ")," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "progress as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "join proj on proj.id = e.project_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "where e.month <= v_to" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "'undated_invoice_count', (select count(*)::int from public.sales_invoice_work_billed w" | The billed work is read once, in the step billed.
-- drops: get_management_pack(date,date) | "where w.org_id = v_org and w.status in ('Submitted', 'Unpaid', 'Paid')" | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "and w.net is not null and w.invoice_date is null and not w.is_down_payment)," | The step billed holds this rule once.
-- drops: get_management_pack(date,date) | "'projects', coalesce((select jsonb_agg(to_jsonb(x) order by x.name, x.id) from proj x), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "where w.project_id is null or w.project_id in (select id from proj)), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "where b.project_id is null or b.project_id in (select id from proj)), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "where b.project_id is not null and b.project_id not in (select id from proj)" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "where u.project_id is null or u.project_id in (select id from proj)), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "'progress', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from progress g), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "'invoice_counts', coalesce((select jsonb_agg(to_jsonb(c) order by c.project_id nulls last, c.currency) from invoice_counts c), '[]'::jsonb)" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | ") into v_result;" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_management_pack(date,date) | "return v_result;" | The same rule in a statement of its own, or on the list that an earlier step read.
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
  v_undated integer; v_projects jsonb; v_progress jsonb; v_earned jsonb; v_counts jsonb;
  -- billed work in the window (w), before it (b) and without a net (u), one list for each column, and the projects that the pack lists
  w_project uuid[]; w_currency text[]; w_month date[]; w_net numeric[]; w_count int[]; w_other_net numeric[]; w_other_count int[];
  b_project uuid[]; b_currency text[]; b_net numeric[]; b_count int[]; b_other_net numeric[]; b_other_count int[];
  u_project uuid[]; u_currency text[]; u_month date[]; u_count int[];
  v_listed uuid[];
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

  -- 3343: one statement for each step. One large statement was planned with every table of every step, and held all of it to the end.
  with billed as materialized (
    select w.project_id, w.currency, w.invoice_date, w.net, w.recovery, w.billing_kind
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and not w.is_down_payment
  ),
  counted as (
    -- ⚑ 0251: billed work from the shared view (was a direct read of sales_invoices with its own net-of-tax CASE).
    select w.project_id, w.currency,
           date_trunc('month', w.invoice_date)::date as month,
           w.net + w.recovery as net, w.billing_kind
      from billed w
     where w.net is not null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
  ),
  unpriced_by_project as (
    -- ⚑ 3122: the same invoices with their project, so a project row can say that its figure is unknown.   -- mut:unpriced_project
    select w.project_id, w.currency, date_trunc('month', w.invoice_date)::date as month, count(*)::int as invoice_count
      from billed w
     where w.net is null
       and w.invoice_date is not null
       and w.invoice_date < (v_to + interval '1 month')::date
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
  ), win as (
    select array_agg(w.project_id) as p, array_agg(w.currency) as c, array_agg(w.month) as m, array_agg(w.net) as n, array_agg(w.invoice_count) as i,
           array_agg(w.other_net) as o, array_agg(w.other_count) as k from in_window w
  ), bef as (
    select array_agg(b.project_id) as p, array_agg(b.currency) as c, array_agg(b.net) as n, array_agg(b.invoice_count) as i,
           array_agg(b.other_net) as o, array_agg(b.other_count) as k from before_window b
  ), unk as (
    select array_agg(u.project_id) as p, array_agg(u.currency) as c, array_agg(u.month) as m, array_agg(u.invoice_count) as i from unpriced_by_project u
  )
  select win.p, win.c, win.m, win.n, win.i, win.o, win.k, bef.p, bef.c, bef.n, bef.i, bef.o, bef.k, unk.p, unk.c, unk.m, unk.i,
    -- ⚑ 0251: an undated down-payment invoice is not undated WORK.
    (select count(*)::int from billed w where w.net is not null and w.invoice_date is null)
    into w_project, w_currency, w_month, w_net, w_count, w_other_net, w_other_count, b_project, b_currency, b_net, b_count, b_other_net, b_other_count,
         u_project, u_currency, u_month, u_count, v_undated
    from win, bef, unk;

  with proj as (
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
            or p.id = any(w_project))
  )
  select coalesce(jsonb_agg(to_jsonb(x) order by x.name, x.id), '[]'::jsonb), coalesce(array_agg(x.id), '{}') into v_projects, v_listed from proj x;

  with months as (
    select m::date as month, ((m + interval '1 month')::date)::timestamp at time zone v_tz as ts
      from generate_series(v_from - interval '1 month', v_to, interval '1 month') as m
  ),
  ev_proj as (
    select p.id from unnest(v_listed) p(id) where exists (select 1 from public.boq_items b where b.project_id = p.id)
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
  )
  select coalesce(jsonb_agg(to_jsonb(g) order by g.project_id, g.month), '[]'::jsonb) into v_earned from earned g;

  with invoice_counts as (
    -- ⚑ 3019: submitted invoices per project and currency (all dates, paired ERP copies out), as the page counted them.
    select i.project_id, coalesce(i.currency, '') as currency, count(*)::int as invoice_count
      from public.sales_invoices i
     where i.org_id = v_org
       and i.status in ('Submitted', 'Unpaid', 'Paid')
       and i.paired_erp_invoice_id is null
     group by i.project_id, coalesce(i.currency, '')
  )
  select coalesce(jsonb_agg(to_jsonb(c) order by c.project_id nulls last, c.currency), '[]'::jsonb) into v_counts from invoice_counts c;

  with progress as (
    select e.project_id, e.month, e.pct_complete, e.entered_at, pr.full_name as entered_by_name
      from public.project_progress_entries e
      left join public.profiles pr on pr.id = e.entered_by
     where e.project_id = any(v_listed)
       and e.month <= v_to
       and (   e.month >= v_from
            or e.month = (select max(e2.month) from public.project_progress_entries e2
                           where e2.project_id = e.project_id and e2.month < v_from))
  )
  select coalesce(jsonb_agg(to_jsonb(g) order by g.project_id, g.month), '[]'::jsonb) into v_progress from progress g;

  return (
  with in_window as (
    select * from unnest(w_project, w_currency, w_month, w_net, w_count, w_other_net, w_other_count) w(project_id, currency, month, net, invoice_count, other_net, other_count)
  ),
  before_window as (
    select * from unnest(b_project, b_currency, b_net, b_count, b_other_net, b_other_count) b(project_id, currency, net, invoice_count, other_net, other_count)
  ),
  unpriced_by_project as (
    select * from unnest(u_project, u_currency, u_month, u_count) u(project_id, currency, month, invoice_count)
  ),
  unpriced as (
    -- ⚑ 0908: a dated work invoice with no net (no amount, or no tax basis) is billed work of unknown value.
    select u.currency, u.month, sum(u.invoice_count)::int as invoice_count from unpriced_by_project u group by u.currency, u.month
  )
  select jsonb_build_object(
    'from', v_from,
    'to', v_to,
    'timezone', v_tz,
    'org_currency', v_cur,
    'undated_invoice_count', v_undated,
    'projects', v_projects,
    'invoiced', coalesce((select jsonb_agg(to_jsonb(w) order by w.month, w.project_id, w.currency)
                            from in_window w
                           where w.project_id is null or w.project_id = any(v_listed)), '[]'::jsonb),
    'invoiced_before', coalesce((select jsonb_agg(to_jsonb(b) order by b.project_id, b.currency)
                                   from before_window b
                                  where b.project_id is null or b.project_id = any(v_listed)), '[]'::jsonb),
    -- ⚑ 0908: billed work before the window on projects the pack does not list (closed or archived, no
    -- billing in the window), per currency, so all-history and opening billed work count every project.
    'invoiced_history', coalesce((select jsonb_agg(jsonb_build_object('currency', h.currency, 'net', h.net, 'invoice_count', h.invoice_count)
                                                   order by h.currency)
                                    from (select b.currency, sum(b.net) as net, sum(b.invoice_count)::int as invoice_count
                                            from before_window b
                                           where b.project_id is not null and b.project_id <> all(v_listed)
                                           group by b.currency) h), '[]'::jsonb),
    -- ⚑ 0908: dated work invoices without a net, by currency and month, through the as-at month.
    'unpriced', coalesce((select jsonb_agg(to_jsonb(u) order by u.currency, u.month) from unpriced u), '[]'::jsonb),
    -- ⚑ 3122: those invoices per listed project (null = no project), as the priced ones are listed under 'invoiced'.
    'unpriced_by_project', coalesce((select jsonb_agg(to_jsonb(u) order by u.month, u.project_id, u.currency)
                                       from unpriced_by_project u
                                      where u.project_id is null or u.project_id = any(v_listed)), '[]'::jsonb),
    'progress', v_progress,
    'earned', v_earned,
    'invoice_counts', v_counts
  ));
end; $function$;
