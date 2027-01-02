-- The bill of a project works in steps, and not in one large statement (#3757).
-- The one statement read the invoices, the claims, the opening balances, the work orders, the acceptances and the contract lines together, each with the read
-- rules of the table. All of it was planned for every call, and the earned value was then read while that plan was held. The highest memory of one
-- connection was 12 to 13 MB. Now it is 7 to 8 MB, and a call takes 7 ms in place of 10 ms. The connection keeps 1 MB of plans for it, and it kept none before.
-- The claims are read once, and the lines of the claims once: the first version read both two times.
-- The answer, the money scope and the empty answer for a project outside it do not change: 3344_project_billing_in_steps.test.sql.
-- Rollback: rollback/3344_project_billing_in_steps_down.sql.
-- drops: get_project_billing(uuid) | "), counted as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select w.is_down_payment,w.net,w.recovery from public.sales_invoice_work_billed w join p on p.id=w.project_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "where w.status in ('Submitted','Unpaid','Paid') and w.net is not null and w.currency=p.currency" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select false,ob.claimed_amount,0 from public.opening_balances ob join public.work_orders wo on wo.id=ob.work_order_id join p on p.id=wo.project_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "where ob.kind='work_order' and ob.reversed_at is null and ob.currency=p.currency" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), claims as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), opening_claimed as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), claimed_line as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select boq_item_id,sum(claimed) claimed from (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select l.boq_item_id,l.quantity claimed from public.progress_claim_lines l join claims c on c.id=l.claim_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "union all select boq_item_id,claimed from opening_claimed) u group by boq_item_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select boq_item_id,work_order_id,sum(claimed) claimed from (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select l.boq_item_id,c.work_order_id,l.quantity claimed from public.progress_claim_lines l join claims c on c.id=l.claim_id where c.work_order_id is not null" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "union all select boq_item_id,work_order_id,claimed from opening_claimed) u group by boq_item_id,work_order_id" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), latest as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), assessed as (select q.boq_item_id,q.quantity_to_date from public.progress_assessment_quantities q join latest l on l.id=q.entry_id)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "), earned as (select * from public.project_line_earned(p_project_id)), lines as (" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "select jsonb_build_object(" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'currency',p.currency,'contract_net',p.contract_net," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'work_billed',coalesce((select sum(net+recovery) from counted where not is_down_payment),0)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'dp_billed',coalesce((select sum(net) from counted where is_down_payment),0)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'dp_recovered',coalesce((select sum(recovery) from counted where not is_down_payment),0)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'not_submitted',coalesce((select sum(gross_amount-dp_recovery_amount) from claims where status is null or status='Draft'),0)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'assessment',(select jsonb_build_object('month',l.month,'pct_complete',l.pct_complete) from latest l)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'earned_value',coalesce((select sum(earned_value) from earned),0)," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'boq',coalesce((select jsonb_agg(jsonb_build_object('boq_item_id',id,'claimed_quantity',claimed_quantity,'assessed_quantity',assessed_quantity," | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "'earned_quantity',earned_quantity,'contract_balance',contract_balance,'allocations',allocations) order by line_no nulls last,created_at,id)" | The same rule in a statement of its own, or on the list that an earlier step read.
-- drops: get_project_billing(uuid) | "from lines),'[]'::jsonb)) from p" | The same rule in a statement of its own, or on the list that an earlier step read.
CREATE OR REPLACE FUNCTION public.get_project_billing(p_project_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
 v_currency text; v_contract_net numeric; v_work numeric; v_dp numeric; v_recovered numeric; v_not_submitted numeric;
 v_latest uuid; v_assessment jsonb; v_earned_value numeric; v_boq jsonb;
 -- the rows of one step for the next, one list for each column: claims (c), claimed quantities (q), earned quantities (e)
 c_id uuid[]; c_order uuid[]; q_item uuid[]; q_order uuid[]; q_claimed numeric[]; e_item uuid[]; e_quantity numeric[];
begin
-- 3344: one statement for each step. One large statement was planned with every table of every step, and held all of it to the end.
with p as (
 select pr.id,pr.org_id,pr.currency,case when pr.tax_treatment='inclusive' then pr.contract_value-coalesce(pr.tax_amount,0) else pr.contract_value end contract_net
 from public.projects pr where pr.id=p_project_id
   and (public.money_read_is_internal() or public.project_money_in_scope(pr.id))   -- mut:pm_scope_billing
)
select p.currency,p.contract_net into v_currency,v_contract_net from p;
if not found then return null; end if;   -- the project is not there or not in the reader's money scope

with counted as (
 select w.is_down_payment,w.net,w.recovery from public.sales_invoice_work_billed w
 where w.project_id=p_project_id and w.status in ('Submitted','Unpaid','Paid') and w.net is not null and w.currency=v_currency
   and (w.billing_kind='contract' or w.is_down_payment)   -- 3111: Other billing does not use up the contract   -- mut:billing_contract_only
 union all
 select false,ob.claimed_amount,0 from public.opening_balances ob join public.work_orders wo on wo.id=ob.work_order_id
 where wo.project_id=p_project_id and ob.kind='work_order' and ob.reversed_at is null and ob.currency=v_currency
)
select coalesce(sum(net+recovery) filter (where not is_down_payment),0),
 coalesce(sum(net) filter (where is_down_payment),0),
 coalesce(sum(recovery) filter (where not is_down_payment),0)
 into v_work,v_dp,v_recovered from counted;

with claims as (
 select pc.id,pc.kind,pc.gross_amount,pc.dp_recovery_amount,pc.work_order_id,si.status
 from public.progress_claims pc left join public.sales_invoices si on si.id=pc.id and si.org_id=pc.org_id
 where pc.project_id=p_project_id and pc.withdrawn_at is null and si.status is distinct from 'Cancelled'
)
select coalesce(sum(gross_amount-dp_recovery_amount) filter (where status is null or status='Draft'),0),array_agg(id),array_agg(work_order_id)
 into v_not_submitted,c_id,c_order from claims;

with opening_claimed as (
 select ob.work_order_id,x.boq_item_id,x.claimed_quantity claimed from public.opening_balance_lines x join public.opening_balances ob on ob.id=x.opening_id
 join public.work_orders wo on wo.id=ob.work_order_id where wo.project_id=p_project_id and ob.reversed_at is null and x.claimed_quantity>0
), claimed as (   -- a claim without a work order counts for its line only
 select l.boq_item_id,c.work_order_id,l.quantity claimed from public.progress_claim_lines l join unnest(c_id,c_order) c(id,work_order_id) on c.id=l.claim_id
 union all select boq_item_id,work_order_id,claimed from opening_claimed
)
select array_agg(boq_item_id),array_agg(work_order_id),array_agg(claimed) into q_item,q_order,q_claimed from claimed;

with latest as (
 select e.id,e.month,e.pct_complete from public.project_progress_entries e where e.project_id=p_project_id
 and e.month<=public.org_current_month((select o.default_timezone from public.organizations o where o.id=(select public.auth_org_id())),now()) order by e.month desc limit 1
)
select l.id,jsonb_build_object('month',l.month,'pct_complete',l.pct_complete) into v_latest,v_assessment from latest l;

select array_agg(e.boq_item_id),array_agg(e.earned_quantity),coalesce(sum(e.earned_value),0) into e_item,e_quantity,v_earned_value
 from public.project_line_earned(p_project_id) e;

with claimed_line as (
 select boq_item_id,sum(claimed) claimed from unnest(q_item,q_claimed) q(boq_item_id,claimed) group by boq_item_id
), claimed_alloc as (
 select boq_item_id,work_order_id,sum(claimed) claimed from unnest(q_item,q_order,q_claimed) q(boq_item_id,work_order_id,claimed)
 where work_order_id is not null group by boq_item_id,work_order_id
), assessed as (select q.boq_item_id,q.quantity_to_date from public.progress_assessment_quantities q where q.entry_id=v_latest),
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
), earned as (select * from unnest(e_item,e_quantity) e(boq_item_id,earned_quantity)), lines as (
 select a.*,coalesce(e.earned_quantity,0) earned_quantity,
  a.contract_quantity-a.issued_ordered-a.closed_final contract_balance
 from agg a left join earned e on e.boq_item_id=a.id
)
select coalesce(jsonb_agg(jsonb_build_object('boq_item_id',id,'claimed_quantity',claimed_quantity,'assessed_quantity',assessed_quantity,
   'earning_basis',earning_basis,'line_no',line_no,'ordered_quantity',ordered_quantity,'accepted_quantity',accepted_quantity,'closed_final',closed_final,
   'earned_quantity',earned_quantity,'contract_balance',contract_balance,'allocations',allocations) order by line_no nulls last,created_at,id),'[]'::jsonb)
   into v_boq from lines;

return jsonb_build_object(
 'currency',v_currency,'contract_net',v_contract_net,
 'work_billed',v_work,
 'dp_billed',v_dp,
 'dp_recovered',v_recovered,
 'not_submitted',v_not_submitted,
 'assessment',v_assessment,
 'earned_value',v_earned_value,
 'boq',v_boq);
end
$function$;
