-- 3309_claim_link_in_work_order_cost.sql — work order cost counts a purchase and the claim line that names it once (owner, 2 January 2027; see 3306).
-- A line adds nothing when its purchase counts in any work order of the project. A purchase of no work order leaves the line on the work order of the claim.
-- The cost page then takes the line out of the part without a work order, so that the project total counts the spending once.
-- The performance indices read one day, so a line counts there until its purchase counts on that day.
-- A claim of which nothing counts stays in the list without an amount (reason counted-with-purchase). A claim of which a part counts shows that part.
-- An engineer reads that reason only when they can open each purchase, or read the work order that carries its cost. Otherwise the neutral reason outside-basis. The cost is the same.
-- Tests: supabase/tests/3306_claim_link_in_costs.test.sql. Rollback: rollback/3309_claim_link_in_work_order_cost_down.sql.

-- The lines that add nothing to work order cost. The caller passes the cost rows that its figure counts in a work order, so each figure keeps its own rule
-- and its own date. p_bills: the documents, which are bills and stock documents. p_balances: the purchase balances.
-- A receipt alone is no cost of a work order. A purchase in stock counts when its goods went to a work order: the item left the warehouse that held
-- the goods, after they came in and before the stock of that item was empty. The goods keep their purchase through a transfer and a return.
create function public.claim_lines_in_work_order_cost(p_project uuid, p_bills uuid[], p_balances uuid[]) returns table(line_id uuid, claim_id uuid, amount numeric)
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_buys uuid[];
begin
  v_buys := array(select distinct k.procurement_id from public.claim_line_purchases(v_org, array[p_project]) k);
  if v_buys = '{}' then return; end if;
  return query
  with recursive goods(purchase_id, item_id, warehouse_id, seq) as (
    select d.procurement_id, l.item_id, l.warehouse_id, l.seq
      from public.purchases_costed_as_stock(v_buys) s
      join public.stock_documents d on d.org_id = v_org and d.procurement_id = s.purchase_id and d.kind = 'receive' and d.status = 'Posted'
      join public.stock_ledger l on l.document_id = d.id and l.org_id = v_org and l.qty_delta > 0
    union
    select g.purchase_id, t.item_id, t.warehouse_id, t.seq
      from goods g
      join public.stock_ledger o on o.org_id = v_org and o.item_id = g.item_id and o.warehouse_id = g.warehouse_id and o.seq > g.seq and o.qty_delta < 0
      join public.stock_ledger t on t.org_id = v_org and t.item_id = o.item_id and t.qty_delta > 0 and t.seq > o.seq
       and ((o.kind = 'transfer' and t.document_id = o.document_id and t.line_id = o.line_id) or t.source_line_id = o.line_id)   -- mut:link_wo_moved
     where not exists (select 1 from public.stock_ledger e where e.org_id = v_org and e.item_id = g.item_id and e.warehouse_id = g.warehouse_id
                          and e.seq > g.seq and e.seq < o.seq and e.qty_after = 0)
  ), counted as materialized (
    select i.procurement_id as id from public.procurement_invoices i where i.org_id = v_org and i.id = any (p_bills) and i.procurement_id = any (v_buys)
    union select b.id from unnest(p_balances) b(id)
    union
    select g.purchase_id from goods g
      join public.stock_ledger o on o.org_id = v_org and o.item_id = g.item_id and o.warehouse_id = g.warehouse_id and o.seq > g.seq and o.qty_delta < 0
       and o.document_id = any (p_bills)                                                                                        -- mut:link_wo_stock
     where not exists (select 1 from public.stock_ledger e where e.org_id = v_org and e.item_id = g.item_id and e.warehouse_id = g.warehouse_id
                          and e.seq > g.seq and e.seq < o.seq and e.qty_after = 0)                                              -- mut:link_wo_empty
       and o.value_delta + coalesce((select sum(t.value_delta) from public.stock_ledger t                                       -- mut:link_wo_returned
                                      where t.org_id = v_org and t.source_line_id = o.line_id and t.document_id = any (p_bills)), 0) <> 0
  )
  select k.line_id, k.claim_id, k.amount from public.claim_line_purchases(v_org, array[p_project]) k where k.procurement_id in (select x.id from counted x);
end $$;
comment on function public.claim_lines_in_work_order_cost(uuid, uuid[], uuid[]) is 'The claim lines that add nothing to work order cost, because the purchase that they name counts in a work order of the project.';
revoke all on function public.claim_lines_in_work_order_cost(uuid, uuid[], uuid[]) from public, anon, authenticated;
grant execute on function public.claim_lines_in_work_order_cost(uuid, uuid[], uuid[]) to service_role;

-- work_order_cost_amounts_unrounded: last definition 3223.
-- drops: work_order_cost_amounts_unrounded(uuid) | "select 'stock_document',s.record_id,p_project_id,s.work_order_id,s.discipline_id,s.occurred_on,s.reference,s.currency,s.amount,'counted',null::numeric,null::text from public.stock_issue_cost_lines(p_project_id) s" | the same rows, read once for the cost and for the link.
-- drops: work_order_cost_amounts_unrounded(uuid) | "c.claim_number, c.currency, c.amount," | the same line, without the claim lines that a counted purchase carries.
-- drops: work_order_cost_amounts_unrounded(uuid) | "select 'expense_claim', k.id, p_project_id, k.work_order_id, k.discipline_id, k.on_date, k.claim_number, k.currency, k.amount," | the same line, without the claim lines that a counted purchase carries.
-- drops: work_order_cost_amounts_unrounded(uuid) | "from claim_rows k where k.counted" | the same line, without the claim lines that a counted purchase carries.
-- drops: work_order_cost_amounts_unrounded(uuid) | "select case when count(*) filter (where cost is null) > 0 then null else coalesce(sum(cost), 0) end as cost from allocated a where a.reason not in ('unresolved-direct', 'outside-basis')" | the same line, without the claim lines that a counted purchase carries.
-- drops: work_order_cost_amounts_unrounded(uuid) | "and (a.source <> 'expense_claim' or v_erp" | the same line, without the claim lines that a counted purchase carries.
-- drops: work_order_cost_amounts_unrounded(uuid) | "or exists (select 1 from public.expense_claims pc where pc.id = a.record_id and pc.status = 'Paid'))" | the same line, without the claim lines that a counted purchase carries.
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

-- work_order_performance_from_input: last definition 3056.
-- drops: work_order_performance_from_input(uuid,date,jsonb,jsonb) | "c.currency, case when l.id is null then c.amount else l.amount::text end, c.reason" | the same line, and a claim that a later purchase carries is read again for this day.
-- drops: work_order_performance_from_input(uuid,date,jsonb,jsonb) | "and c.reason in ('counted', 'unresolved-direct')" | the same rule, with the claims that a purchase carries on a later day.
-- drops: work_order_performance_from_input(uuid,date,jsonb,jsonb) | "b.order_net as bac," | the same column, beside the last day from the list of last days.
-- drops: work_order_performance_from_input(uuid,date,jsonb,jsonb) | "case when w.status = 'Closed' and w.closed_at is not null" | the same rule, moved to the list of last days, which the purchases use too.
create or replace function public.work_order_performance_from_input(p_project_id uuid, p_as_of date, p_cost jsonb, p_cost_error jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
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
  if p_cost_error is not null then
    raise exception using errcode = (p_cost_error->>'code'), message = (p_cost_error->>'message'),
      detail = coalesce(p_cost_error->>'details', ''), hint = coalesce(p_cost_error->>'hint', '');
  end if;

  select default_currency into v_cur from public.organizations where id = v_org;
  v_asof := coalesce(p_as_of, public.native_org_today(v_org));
  select count(*)::integer into v_total from public.work_orders w where w.project_id = p_project_id and w.org_id = v_org;

  with cost_source as materialized (
    select * from jsonb_to_recordset(p_cost) as c(source text, record_id uuid, work_order_id uuid, occurred_on date, currency text, amount text, reason text)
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

-- get_work_order_performance: last definition 3056.
-- drops: get_work_order_performance(uuid,date) | "c.currency, case when l.id is null then c.amount else l.amount::text end, c.reason" | the same line, and a claim that a later purchase carries is read again for this day.
-- drops: get_work_order_performance(uuid,date) | "and c.reason in ('counted', 'unresolved-direct')" | the same rule, with the claims that a purchase carries on a later day.
-- drops: get_work_order_performance(uuid,date) | "b.order_net as bac," | the same column, beside the last day from the list of last days.
-- drops: get_work_order_performance(uuid,date) | "case when w.status = 'Closed' and w.closed_at is not null" | the same rule, moved to the list of last days, which the purchases use too.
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

-- work_order_cost_left_out: last definition 3202.
-- drops: work_order_cost_left_out(uuid) | "else round(c.amount, 2) end as amount" | the same line, without the claim lines that a counted purchase carries.
create or replace function public.work_order_cost_left_out(p_work_order_id uuid)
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
  v_carried uuid[] := '{}';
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

  -- 3309: a waiting claim on a purchase that a work order counts already brings no cost. The cost is read only when such a line exists.
  if not v_erp and exists (select 1 from public.claim_line_purchases(v_org, array[v_project_id]) k join public.expense_claims c on c.id = k.claim_id
                            where c.work_order_id = p_work_order_id and c.status in ('Draft', 'Submitted')) then
    with cost as materialized (
      select a.source, a.record_id from public.work_order_cost_amounts(v_project_id) a
       where a.work_order_id is not null and a.reason in ('counted', 'unresolved-direct') and a.amount::numeric is distinct from 0
    )
    select coalesce(array_agg(o.line_id), '{}') into v_carried
      from public.claim_lines_in_work_order_cost(v_project_id, array(select c.record_id from cost c where c.source in ('vendor_bill', 'stock_document')),
                                                 array(select c.record_id from cost c where c.source = 'purchase_balance')) o;
  end if;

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
                else round(c.amount - coalesce(k.amount, 0), 2) end as amount
      from public.expense_claims c
      left join (select l.claim_id, sum(l.amount) as amount from public.expense_claim_lines l where l.id = any (v_carried) group by l.claim_id) k on k.claim_id = c.id
     where c.org_id = v_org and c.project_id = v_project_id and c.work_order_id = p_work_order_id
       and c.kind = 'claim'
       and c.amount is distinct from k.amount                                                              -- mut:link_wo_left_out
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
       and not exists (select 1 from public.people w where w.id = a.worker_id and w.kind = 'vendor')   -- the vendor's bill is the cost
       and (coalesce(a.hours, 0) + coalesce(a.overtime_hours, 0)) > 0
    union all
    select h.id from public.headcount_days h
     where h.org_id = v_org and h.work_order_id = p_work_order_id
       and h.approved_at is null and h.head_count > 0
       and not exists (select 1 from public.crews c where c.id = h.crew_id and c.kind = 'vendor')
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
       and not exists (select 1 from public.crews c where c.id = h.crew_id and c.kind = 'vendor')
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
