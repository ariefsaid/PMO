-- Rollback of 3360: puts back work_order_cost_amounts of 3321, work_order_cost_amounts_unrounded of 3325 and work_order_cost_amounts_pre_labour. No table changed.
-- Roll back 3361 first: its sources read calls work_order_cost_amounts_read.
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
  -- 3325: the reads that the statement below took into itself, one array for each column
  v_stocked uuid[];
  b_id uuid[]; b_purchase uuid[]; b_order uuid[]; b_discipline uuid[]; b_day date[]; b_number text[]; b_currency text[]; b_cost numeric[];
  r_id uuid[]; r_order uuid[]; r_discipline uuid[]; r_reference text[]; r_currency text[]; r_cost numeric[];
  w_claim uuid[]; w_amount numeric[]; j_claim uuid[]; j_amount numeric[];
  s_record uuid[]; s_order uuid[]; s_discipline uuid[]; s_day date[]; s_reference text[]; s_currency text[]; s_amount numeric[];
  u_source text[]; u_record uuid[]; u_order uuid[]; u_discipline uuid[]; u_day date[]; u_reference text[]; u_currency text[]; u_reason text[];
  u_quantity numeric[]; u_unit text[]; u_person uuid[];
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

  -- 3325: these three end here. Inside the statement below each of them added its memory to the plan of that statement, which is the largest of the read.
  select array_agg(s.record_id), array_agg(s.work_order_id), array_agg(s.discipline_id), array_agg(s.occurred_on), array_agg(s.reference),
         array_agg(s.currency), array_agg(s.amount)
    into s_record, s_order, s_discipline, s_day, s_reference, s_currency, s_amount
    from public.stock_issue_cost_lines(p_project_id) s;
  select array_agg(u.source), array_agg(u.record_id), array_agg(u.work_order_id), array_agg(u.discipline_id), array_agg(u.occurred_on), array_agg(u.reference),
         array_agg(u.currency), array_agg(u.reason), array_agg(u.quantity), array_agg(u.quantity_unit), array_agg(u.person_id)
    into u_source, u_record, u_order, u_discipline, u_day, u_reference, u_currency, u_reason, u_quantity, u_unit, u_person
    from public.work_order_cost_amounts_unpriced(p_project_id) u;
  -- The same rule as purchase_costs_as_stock, asked once for all the purchases of the project.
  v_stocked := array(select s.purchase_id from public.purchases_costed_as_stock(array(
                 select p.id from public.procurements p where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link')) s);

  -- 3325: with a connected ledger the purchases are not read, as before: every row that they give asks for `not v_erp`.
  if not v_erp then
  with purchase as (
    select p.*, public.procurement_paid_pre_tax(p) as paid
      from public.procurements p
     where p.project_id = p_project_id and p.org_id = v_org and p.origin is distinct from 'erp_link'
       and p.id <> all (v_stocked)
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
  ), bills as (
    select array_agg(b.id), array_agg(b.procurement_id), array_agg(b.work_order_id), array_agg(b.discipline_id), array_agg(b.invoice_date), array_agg(b.vi_number), array_agg(b.bill_currency), array_agg(b.cost)
      from bill_amounts b
  ), rests as (
    select array_agg(r.id), array_agg(r.work_order_id), array_agg(r.discipline_id), array_agg(r.reference), array_agg(r.currency), array_agg(r.cost)
      from remainders r
  )
  select bills.*, rests.* into b_id, b_purchase, b_order, b_discipline, b_day, b_number, b_currency, b_cost,
         r_id, r_order, r_discipline, r_reference, r_currency, r_cost
    from bills cross join rests;

  -- 3309: per claim, what a purchase carries that counts in a work order of the project
  select array_agg(x.claim_id), array_agg(x.amount) into w_claim, w_amount from (
    select o.claim_id, sum(o.amount) as amount
      from public.claim_lines_in_work_order_cost(p_project_id,
             array(select b.id from unnest(b_id, b_order, b_cost) b(id, work_order_id, cost) where b.work_order_id is not null and b.cost is distinct from 0         -- mut:link_wo_none mut:link_wo_bill
                   union all select s.record_id from unnest(s_record, s_order, s_amount) s(record_id, work_order_id, amount) where s.work_order_id is not null and s.amount is distinct from 0),         -- mut:link_wo_stock_none
             array(select r.id from unnest(r_id, r_order, r_cost) r(id, work_order_id, cost) where r.work_order_id is not null and r.cost is distinct from 0)) o      -- mut:link_wo_balance
     group by o.claim_id) x;
  -- 3309: and what a purchase carries that counts in project cost
  select array_agg(x.claim_id), array_agg(x.amount) into j_claim, j_amount from (
    select o.claim_id, sum(o.amount) as amount from public.claim_lines_in_project_cost(array[p_project_id]) o group by o.claim_id) x;
  end if;

  return query
  with bill_amounts as (
    select * from unnest(b_id, b_purchase, b_order, b_discipline, b_day, b_number, b_currency, b_cost)
           as b(id, procurement_id, work_order_id, discipline_id, invoice_date, vi_number, bill_currency, cost)
  ), remainders as (
    select * from unnest(r_id, r_order, r_discipline, r_reference, r_currency, r_cost)
           as r(id, work_order_id, discipline_id, reference, currency, cost)
  ), on_orders as (
    select * from unnest(w_claim, w_amount) as w(claim_id, amount)
  ), in_project as (
    select * from unnest(j_claim, j_amount) as j(claim_id, amount)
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
    select * from unnest(s_record, s_order, s_discipline, s_day, s_reference, s_currency, s_amount)
           as s(record_id, work_order_id, discipline_id, occurred_on, reference, currency, amount)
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
  select u.source, u.record_id, p_project_id, u.work_order_id, u.discipline_id, u.occurred_on, u.reference,
         u.currency, null::text,
         case when u.reason = 'counted' then 'outside-basis' else u.reason end,
         u.quantity, u.quantity_unit, u.person_id
    from unnest(u_source, u_record, u_order, u_discipline, u_day, u_reference, u_currency, u_reason, u_quantity, u_unit, u_person)
         as u(source, record_id, work_order_id, discipline_id, occurred_on, reference, currency, reason, quantity, quantity_unit, person_id)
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
create or replace function public.work_order_cost_amounts_pre_labour(p_project_id uuid)
returns table(source text, record_id uuid, project_id uuid, work_order_id uuid, discipline_id uuid, occurred_on date,
              reference text, currency text, amount text, reason text, quantity numeric, quantity_unit text, person_id uuid)
language sql stable security definer set search_path = public, pg_temp as $$
  select q.* from (select r.source, r.record_id, r.project_id, r.work_order_id, r.discipline_id, r.occurred_on,
         r.reference, r.currency,
         case when r.amount is null then null else round(r.amount::numeric, 2)::text end,
         r.reason, r.quantity, r.quantity_unit, r.person_id
    from public.work_order_cost_amounts_unrounded(p_project_id) r
) q where public.assert_not_light()
$$;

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
  -- 3321: the rows of the base read, one array for each column
  b_source text[]; b_record_id uuid[]; b_work_order_id uuid[]; b_discipline_id uuid[]; b_occurred_on date[]; b_reference text[]; b_currency text[]; b_amount text[]; b_reason text[]; b_quantity numeric[]; b_quantity_unit text[]; b_person_id uuid[];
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

  -- 3321: the base read holds the purchase, claim, stock and project cost reads. It ends here, before the labour lines are read, so the memory of
  -- the one does not come on top of the other.
  select array_agg(b.source), array_agg(b.record_id), array_agg(b.work_order_id), array_agg(b.discipline_id), array_agg(b.occurred_on), array_agg(b.reference), array_agg(b.currency), array_agg(b.amount), array_agg(b.reason), array_agg(b.quantity), array_agg(b.quantity_unit), array_agg(b.person_id)
    into b_source, b_record_id, b_work_order_id, b_discipline_id, b_occurred_on, b_reference, b_currency, b_amount, b_reason, b_quantity, b_quantity_unit, b_person_id
    from public.work_order_cost_amounts_pre_labour(p_project_id) b;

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
  select b.source, b.record_id, p_project_id, b.work_order_id, b.discipline_id, b.occurred_on, b.reference, b.currency,
         b.amount, b.reason, b.quantity, b.quantity_unit, b.person_id, null::uuid,
         coalesce(b.source = 'timesheet_entry' and b.occurred_on < v_start, false)                           -- a timesheet line without a rate
    from unnest(b_source, b_record_id, b_work_order_id, b_discipline_id, b_occurred_on, b_reference, b_currency, b_amount, b_reason, b_quantity, b_quantity_unit, b_person_id)
         as b(source, record_id, work_order_id, discipline_id, occurred_on, reference, currency, amount, reason, quantity, quantity_unit, person_id)
   where not (b.source = 'timesheet_entry' and exists (select 1 from lines x where x.sheet and x.record_id = b.record_id))
  ) q
  where not v_eng or q.work_order_id in (select public.actor_engineer_work_orders());   -- mut:rr_eng_wo_filter
end $function$;
drop function public.work_order_cost_amounts_read(uuid, jsonb);
drop function public.work_order_cost_amounts_from_finances(uuid, text, numeric, numeric, jsonb);
drop function public.cost_amount_text(text);
commit;
