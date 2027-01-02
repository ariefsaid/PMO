-- 3223_work_order_labour_start.sql — the labour rows of a work order say whether they are part of project cost (ADR-0120, amendment).
--   work_order_cost_amounts: before_start is true on a labour row with a work date before the start date of labour in project cost.
--   It is false on every row while labour is not counted. A head count without a rate before that date has people times 8 as its quantity.
--   The masked groups of a Project Manager are split by it.
--   work_order_cost_amounts_unrounded: the project actual holds labour now, so labour leaves it before "unassigned" is worked out.
--   A figure that must equal project cost leaves the flagged rows out: work_order_cost_category_rollup, work_order_dashboard_costs (and
--   project_orders_table, which reads it), project_work_order_panels.
--   Performance and idle cost keep all labour. work_order_cost_tab_bundle and project_plan_actual_sources pass the flag on.
-- Proven by supabase/tests/3223_work_order_labour_start.test.sql. Reverse: rollback/3223_work_order_labour_start_down.sql.
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where d.org_id = public.auth_org_id() and d.archived_at is null" | the same line, with the caller read once
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where s.org_id = public.auth_org_id()" | the same line, with the caller read once
-- drops: work_order_cost_amounts(uuid) | "select l.*, l.source = 'timesheet_entry' as sheet from public.labour_cost_lines(p_projects => array[p_project_id]) l" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "case when l.amount is null then 'no-rate' else 'counted' end, l.hours, 'hours'::text," | the same line, with the hours of a head count without a rate
-- drops: work_order_cost_amounts(uuid) | "case when v_pm then null::uuid when l.sheet then l.profile_id else l.worker_id end, l.class_id" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "sum(l.amount)::text, 'counted', null::numeric, 'hours'::text, null::uuid, null::uuid" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "group by l.source, l.work_order_id, l.discipline_id" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "null::text, 'hours-only', sum(l.hours), 'hours'::text, null::uuid, null::uuid" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "group by l.source, l.work_order_id" | the same line with the start of labour in project cost
-- drops: work_order_cost_amounts(uuid) | "b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid" | the same line with the start of labour in project cost
-- drops: work_order_cost_category_rollup(uuid) | "and c.currency is not distinct from v_currency" | the same line with the start of labour in project cost
-- drops: work_order_dashboard_costs(uuid[]) | "where c.reason in ('counted', 'unresolved-direct') and c.work_order_id is not null" | the same line with the start of labour in project cost
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where d.org_id = public.auth_org_id() and d.archived_at is null" | the same line, with the caller asked once
-- drops: project_work_order_panels(uuid,boolean,boolean,boolean) | "where s.org_id = public.auth_org_id()" | the same line, with the caller asked once
drop function public.work_order_cost_amounts(uuid);

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts(p_project_id uuid)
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

CREATE OR REPLACE FUNCTION public.work_order_cost_amounts_unrounded(p_project_id uuid)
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
           c.claim_number, c.currency, c.amount,
           c.status in ('Approved', 'Paid') and (not v_erp or exists (
             select 1 from public.expense_posting_erp_mirror m
              where m.org_id = v_org and m.claim_id = c.id and m.posting = 'approval' and m.push_state = 'pushed')) as counted
      from public.expense_claims c
     where c.org_id = v_org and c.project_id = p_project_id and c.kind = 'claim' and c.work_order_id is not null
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
    select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.amount,
           'counted'::text, null::numeric, null::text
      from claim_rows k where k.counted
    union all
    select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from public.stock_issue_cost_lines(p_project_id) s
  ), allocated_sum as (
    select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis')
       and (a.source <> 'expense_claim' or v_erp   -- 3112: v_actual holds the paid claims, so they are allocated, not left over   -- mut:claims_wo_once
            or exists (select 1 from public.expense_claims pc where pc.id = a.record_id and pc.status = 'Paid'))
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

CREATE OR REPLACE FUNCTION public.work_order_cost_category_rollup(p_work_order_id uuid)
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

CREATE OR REPLACE FUNCTION public.work_order_dashboard_costs(p_project_ids uuid[])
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

CREATE OR REPLACE FUNCTION public.project_work_order_panels(p_project_id uuid, p_include_cost boolean DEFAULT false, p_include_discipline boolean DEFAULT false, p_include_revenue boolean DEFAULT false)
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
      where not c.before_start   -- 3223: these rows stand beside the project finances below, so they add up to the same cost   -- mut:panels_start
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

revoke all on function public.work_order_cost_amounts(uuid) from public, anon;
grant execute on function public.work_order_cost_amounts(uuid) to authenticated, service_role;
