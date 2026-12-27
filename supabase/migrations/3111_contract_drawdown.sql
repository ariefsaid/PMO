-- 3111 (#3800): only Contract billing uses up a contract (DD-BKIND-1). sales_invoice_work_billed did not say which kind an invoice is,
-- so four readers counted Other billing against the contract. The view now carries billing_kind (its last column) and the readers use it:
-- get_project_billing, get_work_in_hand (contract rows), get_finance_hub_figures and get_management_pack. Other billing stays in revenue.
-- Two rules had a hole: a down payment could be cancelled while live claims still deduct it, and the over-quantity block skipped
-- claims without a work order. Tests: 3111_contract_drawdown.test.sql. Rollback: rollback/3111_contract_drawdown_down.sql.
-- drops: get_work_in_hand(date) | "select w.project_id, w.work_order_id, w.currency, w.net, w.recovery, w.invoice_date" | the row also carries the billing kind
-- drops: get_finance_hub_figures() | "w.net + w.recovery as net" | the row also carries the Other billing part
-- drops: get_finance_hub_figures() | "select s.project_id, s.currency, sum(s.cents)::bigint as cents" | the row also carries the Other billing part
-- drops: get_finance_hub_figures() | "select project_id, currency, round(sum(net) * 100)::bigint as cents" | the row also carries the Other billing part
-- drops: get_finance_hub_figures() | "select project_id, currency, round(sum(net) * 100)::bigint" | the row also carries the Other billing part
-- drops: get_finance_hub_figures() | "else coalesce(kc.cents, 0)" | only Contract billing counts against the earned contract work (DD-BKIND-1)
-- drops: get_finance_hub_figures() | "end - coalesce(kc.cents, 0))::bigint as unbilled_cents" | only Contract billing counts against the earned contract work (DD-BKIND-1)
-- drops: get_management_pack(date,date) | "w.net + w.recovery as net" | the row also carries the billing kind
-- drops: get_management_pack(date,date) | "select project_id, currency, month, sum(net) as net, count(*)::int as invoice_count" | the row also carries the Other billing part
-- drops: get_management_pack(date,date) | "select project_id, currency, sum(net) as net, count(*)::int as invoice_count" | the row also carries the Other billing part
-- drops: enforce_claim_line_cap() | "v_wo uuid; v_mode text; v_ceiling numeric; v_basis text; v_head numeric; v_unit text;" | two more variables
-- drops: enforce_claim_line_cap() | "select c.work_order_id into v_wo from public.progress_claims c where c.id = new.claim_id;" | a claim without a work order is now checked against the contract quantity
-- drops: enforce_claim_line_cap() | "if v_wo is null then return new; end if;" | a claim without a work order is now checked against the contract quantity
-- drops: get_project_billing(uuid) | "and e.month<=public.org_current_month((select o.default_timezone from public.organizations o where o.id=public.auth_org_id()),now()) order by e.month desc limit 1" | the same check, asked once per statement
-- drops: get_project_billing(uuid) | "where wl.org_id=public.auth_org_id() and wo.project_id=p_project_id and wo.status<>'Cancelled'" | the same check, asked once per statement
-- drops: get_work_in_hand(date) | "and (v_role <> 'Project Manager' or p.project_manager_id = auth.uid())" | the same check, asked once per statement
-- drops: get_work_in_hand(date) | "where pm.org_id = v_org and pm.project_manager_id = auth.uid()" | the same check, asked once per statement
-- drops: transition_native_sales_invoice(uuid,text) | "if v_row.org_id is distinct from public.auth_org_id() then" | the same check, asked once per statement

create or replace view public.sales_invoice_work_billed with (security_invoker = true) as
  select si.id, si.org_id, si.project_id, si.currency, si.invoice_date, si.status,
         coalesce(pc.kind = 'down_payment', false) as is_down_payment,
         case when si.tax_treatment = 'inclusive' then si.amount - si.tax_amount else si.amount end as net,
         coalesce(pc.dp_recovery_amount, 0) as recovery,
         si.work_order_id, si.billing_kind
    from public.sales_invoices si
    left join public.progress_claims pc on pc.id = si.id and pc.org_id = si.org_id
   where si.paired_erp_invoice_id is null;   -- 0498: a paired PMO copy counts through its ERP invoice only
revoke all on public.sales_invoice_work_billed from public, anon, authenticated;
grant select on public.sales_invoice_work_billed to authenticated;

-- Already claimed on one contract line, over every live claim and every live opening balance (the same facts as work_order_line_claimed_quantity).
create function public.project_line_claimed_quantity(p_boq_item_id uuid, p_except_claim uuid default null)
  returns numeric language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(l.quantity) from public.progress_claim_lines l
                     join public.progress_claims c on c.id = l.claim_id
                     left join public.sales_invoices si on si.id = c.id and si.org_id = c.org_id
                    where l.boq_item_id = p_boq_item_id and c.withdrawn_at is null
                      and si.status is distinct from 'Cancelled' and c.id is distinct from p_except_claim), 0)
       + coalesce((select sum(x.claimed_quantity) from public.opening_balance_lines x
                     join public.opening_balances ob on ob.id = x.opening_id
                    where x.boq_item_id = p_boq_item_id and ob.reversed_at is null and x.claimed_quantity > 0), 0)
$$;
revoke all on function public.project_line_claimed_quantity(uuid, uuid) from public, anon, authenticated;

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

CREATE OR REPLACE FUNCTION public.get_work_in_hand(p_as_of date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org    uuid := public.auth_org_id();
  v_role   public.user_role := public.auth_role();
  v_tz     text;
  v_cur    text;
  v_cap    numeric(18,2);
  v_as_of  date;
  v_month  date;
  v_from   date;
  v_last   date;
  v_bound  date;
  v_result jsonb;
begin
  -- Gate first; Project Managers receive only assigned project rows, while the other roles retain the company-wide position.
  if v_org is null or not public.is_active_member() then
    raise exception 'your account is not an active member of this organisation' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('Admin', 'Executive', 'Finance', 'Project Manager') then
    raise exception 'not authorized' using errcode = '42501';
  end if;

  select coalesce(o.default_timezone, 'UTC'), o.default_currency
    into v_tz, v_cur
    from public.organizations o where o.id = v_org;
  select o.work_in_hand_monthly_capacity
    into v_cap
    from public.organizations o where o.id = v_org;

  -- The as-of date is the organisation's calendar date today; a supplied date is used as given (NFR-WIH-003).
  v_as_of := coalesce(p_as_of, (now() at time zone v_tz)::date);
  v_month := date_trunc('month', v_as_of)::date;
  v_from  := (v_month - interval '6 months')::date;   -- first day of the window: the 6 complete months before the as-of month
  v_last  := (v_month - interval '1 month')::date;    -- first day of the last complete month
  v_bound := (v_month + interval '1 month')::date;    -- billed to date runs through the as-of month, as the pack's invoiced-to-date

  with proj_all as (
    -- The Contract on hand set (0919): on-hand status, not archived. Net of tax as get_project_billing.contract_net.
    select p.id, p.name, p.code, p.pmo_project_number, p.status::text as status, p.currency,
           case when p.tax_treatment = 'inclusive' then p.contract_value - coalesce(p.tax_amount, 0)
                else p.contract_value end as contract_net
      from public.projects p
     where p.org_id = v_org
       and p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out')
       and p.archived_at is null
       and (v_role <> 'Project Manager' or p.project_manager_id = (select auth.uid()))
     order by 7 desc nulls last, p.id
     limit 501
  ),
  proj as (select * from proj_all order by contract_net desc nulls last, id limit 500),
  inv as (
    -- Dated work invoices of the on-hand contracts: submitted, a down payment bills no work (0262).
    select w.project_id, w.work_order_id, w.currency, w.net, w.recovery, w.invoice_date, w.billing_kind
      from public.sales_invoice_work_billed w
     where w.org_id = v_org
       and w.status in ('Submitted', 'Unpaid', 'Paid')
       and not w.is_down_payment
       and w.invoice_date is not null
       and w.invoice_date < v_bound
       and w.project_id in (select id from proj)
  ),
  c_ok as (
    select i.project_id, date_trunc('month', i.invoice_date)::date as month, i.net + i.recovery as amt
      from inv i join proj p on p.id = i.project_id
     where i.net is not null and i.currency = p.currency
       and i.billing_kind = 'contract'   -- 3111: Other billing does not use up the contract   -- mut:wih_contract_only
  ),
  c_issue as (
    select i.project_id,
           count(*) filter (where i.net is not null and i.currency <> p.currency)::int as foreign_count,
           count(*) filter (where i.net is null)::int as unpriced_count
      from inv i join proj p on p.id = i.project_id
     where i.billing_kind = 'contract'
     group by i.project_id
  ),
  c_sum as (select project_id, sum(amt) as billed, min(month) as first_month from c_ok group by project_id),
  c_win as (
    select project_id, jsonb_agg(jsonb_build_object('month', month, 'billed', billed::text) order by month) as months
      from (select project_id, month, sum(amt) as billed from c_ok
             where month >= v_from and month <= v_last group by project_id, month) x
     group by project_id
  ),
  wo_all as (
    select b.work_order_id, b.project_id, b.wo_number, b.title, b.currency, b.order_net, b.figures_complete
      from public.work_order_billing b
     where b.org_id = v_org and b.status = 'Issued' and b.project_id in (select id from proj)
     order by b.order_net desc nulls last, b.work_order_id
     limit 3001
  ),
  wo as (select * from wo_all order by order_net desc nulls last, work_order_id limit 3000),
  -- drops: the w_ok CTE's inline per-invoice rows; the same figure now comes from work_order_billed_months_core (one calculation, shared with get_work_order_billed_months).
  -- 1790: the per-work-order monthly billed figure is ONE calculation, shared with get_work_order_billed_months.
  w_ok as (
    select c.work_order_id, c.month, c.billed as amt
      from public.work_order_billed_months_core((select coalesce(array_agg(wo.work_order_id), '{}'::uuid[]) from wo), v_bound) c
  ),
  w_issue as (
    select i.work_order_id,
           count(*) filter (where i.net is not null and i.currency <> wo.currency)::int as foreign_count,
           count(*) filter (where i.net is null)::int as unpriced_count
      from inv i join wo on wo.work_order_id = i.work_order_id
     group by i.work_order_id
  ),
  w_sum as (select work_order_id, sum(amt) as billed, min(month) as first_month from w_ok group by work_order_id),
  w_win as (
    select work_order_id, jsonb_agg(jsonb_build_object('month', month, 'billed', billed::text) order by month) as months
      from (select work_order_id, month, sum(amt) as billed from w_ok
             where month >= v_from and month <= v_last group by work_order_id, month) x
     group by work_order_id
  )
  select jsonb_build_object(
    'as_of', v_as_of,
    'timezone', v_tz,
    'org_currency', v_cur,
    'monthly_capacity', case when v_cap is null then null else v_cap::text end,
    'window_from', v_from,
    'window_to', v_last,
    'truncated', ((select count(*) from proj_all) > 500 or (select count(*) from wo_all) > 3000),
    -- 0251: an undated down-payment invoice is not undated WORK; same count as get_management_pack.undated_invoice_count.
    'undated_invoice_count', (select count(*)::int from public.sales_invoice_work_billed w
                               where w.org_id = v_org and w.status in ('Submitted', 'Unpaid', 'Paid')
                                 and w.net is not null and w.invoice_date is null and not w.is_down_payment
                                 and (v_role <> 'Project Manager' or w.project_id in (
                                   select pm.id from public.projects pm
                                    where pm.org_id = v_org and pm.project_manager_id = (select auth.uid())
                                      and pm.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out')
                                      and pm.archived_at is null
                                 ))),
    'no_value', coalesce((select jsonb_agg(jsonb_build_object('project_id', p.id, 'name', p.name, 'code', p.code,
                                  'pmo_project_number', p.pmo_project_number, 'status', p.status, 'currency', p.currency)
                                  order by p.name, p.id)
                            from proj p where p.contract_net is null or p.contract_net <= 0), '[]'::jsonb),
    'contracts', coalesce((select jsonb_agg(jsonb_build_object(
        'project_id', p.id, 'name', p.name, 'code', p.code, 'pmo_project_number', p.pmo_project_number,
        'status', p.status, 'currency', p.currency, 'contract_net', p.contract_net::text,
        'incomplete', (coalesce(i.foreign_count, 0) > 0 or coalesce(i.unpriced_count, 0) > 0),
        'foreign_currency_invoice_count', coalesce(i.foreign_count, 0),
        'unpriced_invoice_count', coalesce(i.unpriced_count, 0),
        'billed_to_date', case when coalesce(i.foreign_count, 0) > 0 or coalesce(i.unpriced_count, 0) > 0 then null
                               else coalesce(s.billed, 0::numeric(14,2))::text end,
        'first_billing_month', case when coalesce(i.foreign_count, 0) > 0 or coalesce(i.unpriced_count, 0) > 0 then null
                                    else s.first_month end,
        'window_months', case when coalesce(i.foreign_count, 0) > 0 or coalesce(i.unpriced_count, 0) > 0 then '[]'::jsonb
                              else coalesce(w.months, '[]'::jsonb) end)
        order by p.name, p.id)
      from proj p
      left join c_issue i on i.project_id = p.id
      left join c_sum s on s.project_id = p.id
      left join c_win w on w.project_id = p.id
     where p.contract_net > 0), '[]'::jsonb),
    'work_orders', coalesce((select jsonb_agg(jsonb_build_object(
        'work_order_id', o.work_order_id, 'project_id', o.project_id, 'wo_number', o.wo_number, 'title', o.title,
        'status', 'Issued', 'currency', o.currency, 'order_net', o.order_net::text,
        'incomplete', not o.figures_complete,
        'foreign_currency_invoice_count', coalesce(i.foreign_count, 0),
        'unpriced_invoice_count', coalesce(i.unpriced_count, 0),
        'billed_to_date', case when not o.figures_complete then null else coalesce(s.billed, 0::numeric(14,2))::text end,
        'first_billing_month', case when not o.figures_complete then null else s.first_month end,
        'window_months', case when not o.figures_complete then '[]'::jsonb else coalesce(w.months, '[]'::jsonb) end)
        order by o.wo_number nulls last, o.work_order_id)
      from wo o
      left join w_issue i on i.work_order_id = o.work_order_id
      left join w_sum s on s.work_order_id = o.work_order_id
      left join w_win w on w.work_order_id = o.work_order_id), '[]'::jsonb)
  ) into v_result;

  return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.get_finance_hub_figures()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org  uuid := public.auth_org_id();
  v_role text := public.auth_role()::text;
  v_tz   text;
  v_to   date;
  v_from date;
  v_today date;
  v_bad  boolean;
  v_project_map jsonb;
  v_period_start date;
  v_unpublished boolean;
  v_payload jsonb;
  v_col text;
  v_currency text;
  v_net  numeric;
  v_pack jsonb;
  v_statement jsonb;
begin
  if v_org is null or not public.is_active_member() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_role not in ('Admin', 'Finance', 'Executive') then
    raise exception 'not permitted' using errcode = '42501';
  end if;

  select coalesce(o.default_timezone, 'UTC')
    into v_tz
    from public.organizations o where o.id = v_org;

  v_to    := public.org_current_month(v_tz, now());
  v_from  := date_trunc('year', v_to)::date;
  v_today := (now() at time zone v_tz)::date;

  -- ── pack figures ── the client's derivation of the 0323 facts, computed where the data lives ──
  v_pack := (
    with counted as (
      select w.project_id, w.currency,
             date_trunc('month', w.invoice_date)::date as month,
             w.net + w.recovery as net,
             case when w.billing_kind = 'other' then w.net + w.recovery else 0 end as other_net
        from public.sales_invoice_work_billed w
       where w.org_id = v_org
         and w.status in ('Submitted', 'Unpaid', 'Paid')
         and w.net is not null
         and w.invoice_date is not null
         and w.invoice_date < (v_to + interval '1 month')::date
         and not w.is_down_payment
    ),
    proj as (
      select p.id, p.currency,
             (case when p.tax_treatment = 'inclusive'
                   then p.contract_value - coalesce(p.tax_amount, 0)
                   else p.contract_value end) as contract_net
        from public.projects p
       where p.org_id = v_org
         and (   (p.status in ('Won, Pending KoM', 'Ongoing Project', 'On Hold', 'Close Out') and p.archived_at is null)
              or exists (select 1 from counted w where w.project_id = p.id and w.month >= v_from))
    ),
    progress_latest as (
      select distinct on (e.project_id) e.project_id, e.pct_complete
        from public.project_progress_entries e
        join proj on proj.id = e.project_id
       where e.month <= v_to
       order by e.project_id, e.month desc
    ),
    earned_now as (
      -- ⚑ 0810: contract-line projects recognise per-line earned value, as the pack does
      select p.id as project_id, (select coalesce(sum(e.earned_value), 0) from public.project_line_earned(p.id, v_to) e) as earned_value
        from proj p
       where exists (select 1 from public.boq_items b where b.project_id = p.id)
    ),
    key_cents as (
      -- the client rounds each of the facts' month groups to cents, then sums the groups
      select s.project_id, s.currency, sum(s.cents)::bigint as cents, sum(s.other_cents)::bigint as other_cents
        from (
          select project_id, currency, round(sum(net) * 100)::bigint as cents, round(sum(other_net) * 100)::bigint as other_cents
            from counted where month >= v_from
           group by project_id, currency, month
          union all
          select project_id, currency, round(sum(net) * 100)::bigint, round(sum(other_net) * 100)::bigint
            from counted where month < v_from
           group by project_id, currency
        ) s
       where s.project_id is null or s.project_id in (select id from proj)
       group by s.project_id, s.currency
    ),
    project_unbilled as (
      select p.currency,
             (case
                when en.project_id is not null then round(en.earned_value * 100)::bigint
                when prog.pct_complete is not null
                  then floor((2 * (round(p.contract_net * 100)::bigint)::numeric
                                  * round(prog.pct_complete * 100)::bigint + 10000) / 20000)::bigint
                else coalesce(kc.cents - kc.other_cents, 0)
              -- 3111: only Contract billing is billed against the earned contract work   -- mut:hub_contract_only
              end - coalesce(kc.cents - kc.other_cents, 0))::bigint as unbilled_cents
        from proj p
        left join progress_latest prog on prog.project_id = p.id
        left join earned_now en on en.project_id = p.id
        left join key_cents kc on kc.project_id = p.id and kc.currency = p.currency
    ),
    figures as (
      -- rows without a contract recognise exactly what they billed, so they contribute their
      -- currency at zero; contract rows contribute recognised − invoiced in their own currency
      select x.currency, sum(x.unbilled_cents)::bigint as unbilled_cents
        from (
          select currency, unbilled_cents from project_unbilled
          union all
          select currency, 0::bigint from key_cents
           where project_id is null or project_id in (select id from proj)
        ) x
       group by x.currency
    )
    select jsonb_build_object(
      'as_at', v_to,
      'unbilled', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'cents', unbilled_cents)
                                              order by currency)
                              from figures), '[]'::jsonb),
      'contract_rows', (select count(*)::int from proj),
      'invoiced_basis_rows', (select count(*)::int from proj p
                               where not exists (select 1 from progress_latest pr where pr.project_id = p.id)
                                 and not exists (select 1 from earned_now en where en.project_id = p.id))
    )
  );

  -- ── statement figures ── the 0321 read's own contract, narrowed to the two fields the hub shows ──
  select exists(
    select 1 from public.erp_financial_statement_availability a
    join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
    where a.snapshot_id is not null and s.scope_kind = 'company' and s.project_id is null
      and (s.source_generation is distinct from a.source_generation or s.as_of is distinct from a.last_success_at
        or s.capture_started_at is distinct from a.capture_started_at
        or s.capture_completed_at is distinct from a.capture_completed_at)
  ) or exists(
    select 1 from public.erp_financial_statement_availability a
    join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
    where a.snapshot_id is not null and s.scope_kind = 'company' and s.project_id is null
    group by s.snapshot_id
    having count(distinct s.display_precision) > 1 or count(distinct s.display_rounding_method) > 1
      or count(distinct s.capture_started_at) > 1 or count(distinct s.capture_completed_at) > 1
  ) or exists(
    select 1 from public.erp_financial_statement_availability a
    join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
    where a.snapshot_id is not null and s.scope_kind = 'company' and s.project_id is null
    group by s.period_kind, s.current_start
    having count(distinct (s.current_end, s.prior_start, s.prior_end)) > 1
  ) into v_bad;
  if v_bad then raise exception 'Invalid statement selection' using errcode = '22023'; end if;

  select binding.config->'project_map' into v_project_map
    from public.external_org_bindings binding
   where binding.org_id = v_org and binding.external_tier = 'erpnext' and binding.activated_at is not null
   limit 1;

  -- `unpublished` mirrors the catalogue's empty period list (the hub's integrations pointer).
  select not exists (
    select 1
      from public.erp_financial_statement_availability a
      join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
     where a.snapshot_id is not null and s.capture_started_at is not null
       and ( (s.scope_kind = 'company' and s.project_id is null)
          or (s.scope_kind = 'project' and s.project_id is not null
              and coalesce(jsonb_typeof(v_project_map) = 'object'
                and v_project_map ? s.project_id::text
                and jsonb_typeof(v_project_map->s.project_id::text) = 'string'
                and btrim(v_project_map->>s.project_id::text) <> '', false)
              and exists (select 1 from public.projects p where p.id = s.project_id and p.org_id = v_org)) )
  ) into v_unpublished;

  -- the latest month period at or before today over the catalogue's candidate set — the same period
  -- the hub picks from the catalogue before reading the statement.
  select s.current_start into v_period_start
    from public.erp_financial_statement_availability a
    join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
   where a.snapshot_id is not null and s.capture_started_at is not null
     and s.period_kind = 'month' and s.current_start <= v_today
     and ( (s.scope_kind = 'company' and s.project_id is null)
        or (s.scope_kind = 'project' and s.project_id is not null
            and coalesce(jsonb_typeof(v_project_map) = 'object'
              and v_project_map ? s.project_id::text
              and jsonb_typeof(v_project_map->s.project_id::text) = 'string'
              and btrim(v_project_map->>s.project_id::text) <> '', false)
            and exists (select 1 from public.projects p where p.id = s.project_id and p.org_id = v_org)) )
   order by s.current_start desc
   limit 1;

  -- the 0321 read's company-scope selection of the profit-and-loss payload, plus the generation
  -- currency (the same latest-candidate row the read names in its envelope).
  with readable as materialized (
    select s.id, s.snapshot_id, s.as_of, s.capture_completed_at, s.currency,
           s.period_kind, s.current_start, s.payload, s.statement, s.view_kind
      from public.erp_financial_statement_availability a
      join public.erp_financial_statement_snapshot s on s.snapshot_id = a.snapshot_id and s.org_id = v_org
     where a.snapshot_id is not null and s.capture_started_at is not null
       and s.scope_kind = 'company' and s.project_id is null
  ), generation_row as (
    select currency from readable
     order by as_of desc, capture_completed_at desc, snapshot_id desc, id limit 1
  ), selected as (
    select payload from readable
     where period_kind = 'month' and current_start = v_period_start
       and statement = 'profit_and_loss' and view_kind = 'account_breakdown'
     limit 1
  )
  select (select currency from generation_row), (select payload from selected)
    into v_currency, v_payload;

  -- the client's own netProfit extraction: the first row whose label matches /profit for the period/i
  -- after apostrophe removal, at the first visible non-total currency column.
  if v_payload is not null then
    select c.value->>'fieldname' into v_col
      from jsonb_array_elements(v_payload->'current'->'columns') with ordinality c(value, ord)
     where c.value->>'type' = 'currency' and c.value->>'fieldname' <> 'total'
       -- JS `!column.hidden`: absent, null, false, 0 and "" are visible
       and coalesce(c.value->'hidden', 'null'::jsonb) in ('null'::jsonb, 'false'::jsonb, '0'::jsonb, '""'::jsonb)
     order by c.ord
     limit 1;
    if v_col is not null then
      -- Number(value) is null for non-numeric text; a bare cast would abort the whole read
      select case when jsonb_typeof(cell) = 'number'
                    or (jsonb_typeof(cell) = 'string' and (cell #>> '{}') ~ '^\s*-?[0-9]+(\.[0-9]+)?\s*$')
                  then btrim(cell #>> '{}')::numeric end
        into v_net
        from (
          select row_value -> v_col as cell
            from jsonb_array_elements(v_payload->'current'->'rows') with ordinality as t(row_value, ord)
           where (
             case when jsonb_typeof(row_value->'account_name') = 'string' then row_value->>'account_name'
                  when jsonb_typeof(row_value->'account') = 'string' then row_value->>'account' end
           ) is not null
             and position('profit for the period' in
                   lower(regexp_replace(
                     case when jsonb_typeof(row_value->'account_name') = 'string' then row_value->>'account_name'
                          when jsonb_typeof(row_value->'account') = 'string' then row_value->>'account' end,
                     '''', '', 'g'))) > 0
           order by ord
           limit 1
        ) profit_cell;
    end if;
  end if;

  v_statement := jsonb_build_object(
    'unpublished', v_unpublished,
    'period_start', v_period_start,
    'net_profit', v_net,
    'currency', v_currency
  );

  return jsonb_build_object('pack', v_pack, 'statement', v_statement);
end;
$function$;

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
    'progress', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from progress g), '[]'::jsonb),
    'earned', coalesce((select jsonb_agg(to_jsonb(g) order by g.project_id, g.month) from earned g), '[]'::jsonb),
    'invoice_counts', coalesce((select jsonb_agg(to_jsonb(c) order by c.project_id nulls last, c.currency) from invoice_counts c), '[]'::jsonb)
  ) into v_result;

  return v_result;
end; $function$;

CREATE OR REPLACE FUNCTION public.enforce_claim_line_cap()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_wo uuid; v_mode text; v_ceiling numeric; v_basis text; v_head numeric; v_unit text; v_project uuid; v_claimed numeric;
begin
  select c.work_order_id, c.project_id into v_wo, v_project from public.progress_claims c where c.id = new.claim_id;
  select o.claim_quantity_over_cap into v_mode from public.organizations o where o.id = new.org_id;
  if v_mode is distinct from 'block' then return new; end if;
  select b.unit into v_unit from public.boq_items b where b.id = new.boq_item_id and b.earning_basis <> 'lump_sum';
  if not found then return new; end if;                                  -- a lump-sum line is a fraction of one lot
  if v_wo is null then                                                   -- 3111: the contract quantity is the ceiling   -- mut:project_claim_cap
    perform 1 from public.projects p where p.id = v_project for update;   -- create_progress_claim already holds this lock
    select b.quantity into v_ceiling from public.boq_items b where b.id = new.boq_item_id;
    v_claimed := public.project_line_claimed_quantity(new.boq_item_id, new.claim_id);
    if round(new.quantity * 1000) > round(greatest(v_ceiling - v_claimed, 0) * 1000) then
      raise exception 'CLM_OVER_CONTRACT: only % % still claimable on this contract line (contract %, already claimed %); lower the quantity',
        trim_scale(greatest(v_ceiling - v_claimed, 0)), v_unit, trim_scale(v_ceiling), trim_scale(v_claimed)
        using errcode = '23514';
    end if;
    return new;
  end if;
  perform public.lock_work_order_billing(v_wo);
  select h.ceiling, h.basis, h.headroom into v_ceiling, v_basis, v_head
    from public.work_order_line_headroom(v_wo, new.boq_item_id, new.claim_id) h;
  if not found then return new; end if;
  if round(new.quantity * 1000) > round(v_head * 1000) then
    raise exception 'CLM_OVER_CAP: only % % still claimable on this work-order line (% %, already claimed %); lower the quantity or confirm the next acceptance',
      trim_scale(v_head), v_unit, v_basis, trim_scale(v_ceiling),
      trim_scale(public.work_order_line_claimed_quantity(v_wo, new.boq_item_id, new.claim_id))
      using errcode = '23514';
  end if;
  return new;
end; $function$;

CREATE OR REPLACE FUNCTION public.transition_native_sales_invoice(p_id uuid, p_to text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_row    public.sales_invoices%rowtype;
  v_after  public.sales_invoices%rowtype;
  v_uid    uuid      := auth.uid();
  v_role   user_role := public.auth_role();
  v_today  date;
  v_number text;
  v_legal  jsonb := jsonb_build_object('Draft',  jsonb_build_array('Unpaid','Cancelled'),
                                       'Unpaid', jsonb_build_array('Cancelled'));
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  -- 3111: a down payment shares the project lock with create_progress_claim, so a claim cannot start to recover it while it is cancelled.
  if p_to = 'Cancelled' then
    perform 1 from public.projects p
      where p.org_id = (select public.auth_org_id())
        and p.id = (select pc.project_id from public.progress_claims pc
                     where pc.id = p_id and pc.kind = 'down_payment' and pc.org_id = (select public.auth_org_id()))
      for update;
  end if;
  select * into v_row from public.sales_invoices where id = p_id for update;
  if not found then
    raise exception 'sales invoice not found' using errcode = 'P0002';
  end if;
  -- SECURITY: the org re-assertion MUST stay — a SECURITY DEFINER body bypasses RLS.
  if v_row.org_id is distinct from (select public.auth_org_id()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can approve or cancel a customer invoice' using errcode = '42501';
  end if;
  -- FR-PLN-006 closure: cancelling an existing invoice is a CLOSING transition, so a switched-off module
  -- must still let the work it already minted reach a terminal state. Only the forward (approval) path is
  -- gated.
  if coalesce(p_to, '') is distinct from 'Cancelled' then
    perform public.assert_feature_on(public.auth_org_id(), 'sales_invoices');
  end if;
  if public.domain_externally_owned(v_row.org_id, 'revenue') then
    raise exception 'customer invoices for this organisation are raised in the connected ERP, not in PMO'
      using errcode = '42501', detail = 'erp-owns-revenue';
  end if;
  if not v_row.pmo_native
     and not (p_to = 'Cancelled' and v_row.status = 'Draft' and v_row.si_number is null and v_row.erp_docstatus is null) then
    raise exception 'this invoice belongs to the ERP: approve or cancel it there' using errcode = 'P0001', detail = 'not-pmo-native';
  end if;
  -- NULL-safe: `? NULL` is NULL and `not NULL` would fall through (0176 §6).
  if p_to is null or not coalesce((v_legal -> v_row.status) ? p_to, false) then
    raise exception 'illegal transition % -> %', v_row.status, coalesce(p_to, '<NULL>')
      using errcode = 'P0001', detail = 'illegal-transition';
  end if;

  if p_to = 'Unpaid' then
    perform public.assert_sales_invoice_approver(p_id, v_row.author_user_id, v_uid);
    v_today  := public.native_org_today(v_row.org_id);
    v_number := public.native_revenue_doc_number(v_row.org_id, 'INV', v_today);
    update public.sales_invoices set
      status         = 'Unpaid',
      pmo_number     = v_number,
      invoice_date   = v_today,
      approved_by_id = v_uid,
      approved_at    = now()
    where id = p_id;
    -- Nothing is settled yet: the restated balance is the gross.
    v_after := public.native_invoice_restate(p_id);
  else
    if v_row.status = 'Unpaid' and public.native_invoice_settled(v_row.org_id, p_id) > 0 then
      raise exception 'cancel the receipts recorded against this invoice first'
        using errcode = 'P0001', detail = 'invoice-has-receipts';
    end if;
    -- 3111: live claims already gave the customer this advance back; without the advance the customer would be billed too little.
    if exists (select 1 from public.progress_claims dp
                 join public.progress_claims pc on pc.project_id = dp.project_id and pc.org_id = dp.org_id
                      and pc.kind = 'progress' and pc.withdrawn_at is null and pc.dp_recovery_amount > 0
                 left join public.sales_invoices si on si.id = pc.id and si.org_id = pc.org_id
                where dp.id = p_id and dp.org_id = v_row.org_id and dp.kind = 'down_payment'
                  and si.status is distinct from 'Cancelled') then   -- mut:dp_recovered
      raise exception 'progress claims already deduct this down payment: withdraw them or cancel their invoices first'
        using errcode = 'P0001', detail = 'down-payment-recovered';
    end if;
    update public.sales_invoices set
      status                 = 'Cancelled',
      erp_outstanding_amount = case when v_row.status = 'Unpaid' then 0 else erp_outstanding_amount end
    where id = p_id;
  end if;

  perform public.log_audit('sales_invoice.transition', v_row.org_id, v_uid, p_id,
    jsonb_build_object('from', v_row.status, 'to', p_to, 'pmo_number', coalesce(v_number, v_row.pmo_number),
                       'pmo_native', v_row.pmo_native,
                       'gross', public.native_invoice_gross(v_row.amount, v_row.tax_amount, v_row.tax_treatment)));
end; $function$;
