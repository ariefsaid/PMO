-- Payment requests, second story: who may not pay a bill that a payment request made.
-- The requester, each earlier requester of a request that was taken over, and the person who approved (Finance approval or fast track check) do not pay that bill. An Admin is not exempt. A bill that nobody
-- requested has none of these rules. The rule does not read the switch: it stays when an organisation turns payment requests off.
-- Every payment passes the trigger on payments, for each way to record one. A write without a signed-in person is the mirror of a connected system
-- and passes: the payer was asked before the document left.
-- On a purchase that has a bill of a request, a payment that names a bill, planned or paid, is at most what is open on that bill. So money for a direct
-- bill never pays the request bill beside it. A purchase without a request keeps the limits that it has.
-- transition_procurement is restated from 2953 with one new branch before the Paid branch: a purchase that has a bill of a request goes through
-- payment_request_pay_step. Every other purchase keeps the Paid branch of 2953. One line asks for the organisation of the caller in the form that
-- check-slow-sql requires, with the same answer.
-- A bill that the person may not pay keeps the purchase open, so the Paid step leaves no Scheduled payment on a purchase that it marks as Paid.
-- procurement_evidenced_step is restated from 0868 with that rule: a payment alone is no evidence of Paid while a request bill waits for its money.
-- New internal parts, no client role may call them: payment_request_bill_open_amount, payment_request_purchase_has_bill, payment_request_keeps_purchase_open, payment_request_pay_refusal,
-- payment_request_raise_refusal, payment_request_pay_step, payment_request_payment_guard.
-- Test: supabase/tests/3243_payment_request_payer_guard.test.sql. Rollback: rollback/3243_payment_request_payer_guard_down.sql.
-- drops: transition_procurement(uuid,procurement_status,text) | "if v_org is distinct from auth_org_id() then raise exception 'not authorized' using errcode = '42501'; end if;" | the same test with (select public.auth_org_id())
-- drops: procurement_evidenced_step(uuid) | "and coalesce(pay.erp_docstatus,1)<>2 and pay.erp_cancelled_at is null)" | the same test, and the purchase is not kept open by a payment request
-- drops: payment_request_payer_refusal(uuid,uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body

-- ── payment_request_payer_refusal ──────────────────────────────────────────────────────────────────
create or replace function public.payment_request_payer_refusal(p_procurement_id uuid, p_invoice_id uuid, p_actor uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_code text;
begin
  select case
           when public.payment_request_requested_by(r.id, p_actor) then 'PR_PAYER_REQUESTER: you requested this payment'                    -- mut:pr_payer_requester
           when p_actor in (r.finance_approver_id, r.fast_track_checker_id) then 'PR_PAYER_APPROVER: you approved this payment request'     -- mut:pr_payer_approver
           else 'PR_TAX_NOT_CHOSEN: choose the withheld tax of this bill first' end
    into v_code
    from public.procurement_invoices i
    join public.payment_requests r on r.id = i.payment_request_id
   where i.procurement_id = p_procurement_id and (i.id = p_invoice_id or p_invoice_id is null)                                              -- mut:pr_payer_null_bill
     and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     and (public.payment_request_requested_by(r.id, p_actor) or coalesce(p_actor in (r.finance_approver_id, r.fast_track_checker_id), false)
          or (r.handling = 'fast_track' and r.tax_confirmed_at is null))                                                                    -- mut:pr_payer_tax
   order by public.payment_request_requested_by(r.id, p_actor) desc, coalesce(p_actor in (r.finance_approver_id, r.fast_track_checker_id), false) desc limit 1;
  if v_code is not null then return v_code; end if;
  -- A request that is approved and has no bill yet: a payment without a bill, or of a mirrored bill that no request claims, could pay it unseen.
  if exists (select 1 from public.payment_requests r where r.procurement_id = p_procurement_id and r.status = 'approved' and r.bill_state = 'to_push')
     and (p_invoice_id is null
          or exists (select 1 from public.procurement_invoices i where i.id = p_invoice_id and i.payment_request_id is null and i.erp_docstatus is not null)) then  -- mut:pr_payer_pending
    return 'PR_BILL_PENDING: the bill of an approved payment request is not ready yet';
  end if;
  return null;
end $$;

-- Raises a refusal of a payment. Null is no refusal. A person who may not pay is not authorized; each other reason is a rule of the record.
create function public.payment_request_raise_refusal(p_why text) returns void
  language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if p_why is not null then
    raise exception '%', p_why using errcode = case when split_part(p_why, ':', 1) in ('PR_PAYER_REQUESTER', 'PR_PAYER_APPROVER') then '42501' else '23514' end;
  end if;
end $$;
revoke all on function public.payment_request_raise_refusal(text) from public, anon, authenticated, service_role;

-- The open amount of one bill, by the rule of payment_list_open_amounts. Null for a bill that is closed.
create function public.payment_request_bill_open_amount(p_invoice_id uuid) returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (select o.open_amount
            from public.procurement_invoices i
           cross join lateral public.payment_list_open_amounts(i.org_id, array[i.procurement_id]) o
           where i.id = p_invoice_id and o.invoice_id = i.id);
end $$;
revoke all on function public.payment_request_bill_open_amount(uuid) from public, anon, authenticated, service_role;

-- ── the guard on payments ──────────────────────────────────────────────────────────────────────────
create function public.payment_request_payment_guard() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_open numeric; v_planned numeric := 0;
begin
  if auth.uid() is null or (tg_op = 'UPDATE' and not (new.status = 'Paid' and old.status is distinct from 'Paid')) then return new; end if;
  perform 1 from public.procurements p where p.id = new.procurement_id for update;
  perform public.payment_request_raise_refusal(public.payment_request_payer_refusal(new.procurement_id, new.invoice_id, auth.uid()));       -- mut:pr_payer_trigger
  if new.invoice_id is null or not public.payment_request_purchase_has_bill(new.procurement_id) then return new; end if;                     -- mut:pr_over_scope
  -- What is open counts the Paid payments. A payment that is planned also leaves room for the other planned payments of the bill.
  v_open := public.payment_request_bill_open_amount(new.invoice_id);
  if new.status is distinct from 'Paid' then
    select coalesce(sum(y.amount), 0) into v_planned from public.payments y
     where y.invoice_id = new.invoice_id and y.status = 'Scheduled' and y.id is distinct from new.id;                                        -- mut:pr_over_planned
  end if;
  if new.amount > v_open - v_planned then                                                                                                    -- mut:pr_over_open
    raise exception 'PR_BILL_OVER_OPEN: the amount is above the open amount of the bill' using errcode = '23514'; end if;
  return new;
end $$;
revoke all on function public.payment_request_payment_guard() from public, anon, authenticated, service_role;
create trigger payment_request_payment_guard before insert or update of status on public.payments
  for each row execute function public.payment_request_payment_guard();

-- ── the Paid step of a purchase that has a bill of a request ───────────────────────────────────────
create function public.payment_request_purchase_has_bill(p_procurement_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.procurement_invoices i where i.procurement_id = p_procurement_id and i.payment_request_id is not null
                    and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null)
      or exists (select 1 from public.payment_requests r where r.procurement_id = p_procurement_id and r.status = 'approved' and r.bill_state = 'to_push')
$$;
revoke all on function public.payment_request_purchase_has_bill(uuid) from public, anon, authenticated, service_role;

-- A purchase with a request stays open while a request bill waits for its money, a bill is on its way or a payment is still planned.
create function public.payment_request_keeps_purchase_open(p_procurement_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select public.payment_request_purchase_has_bill(p_procurement_id) and (                                                                    -- mut:pr_keeps_open
         exists (select 1 from public.payments y where y.procurement_id = p_procurement_id and y.status = 'Scheduled')
      or exists (select 1 from public.payment_requests r where r.procurement_id = p_procurement_id and r.status = 'approved' and r.bill_state = 'to_push')
      or exists (select 1 from public.procurement_invoices i where i.procurement_id = p_procurement_id and i.payment_request_id is not null
                    and public.payment_request_bill_open_amount(i.id) > 0))
$$;
revoke all on function public.payment_request_keeps_purchase_open(uuid) from public, anon, authenticated, service_role;

create or replace function public.procurement_evidenced_step(p_procurement_id uuid) returns public.procurement_status
language sql stable security definer set search_path=public,pg_catalog,pg_temp as $$
  with linked as (
    select d.erp_doctype from public.procurement_erp_links l
      join public.erp_purchase_documents d on d.id=l.erp_purchase_document_id and d.org_id=l.org_id
     where l.procurement_id=p_procurement_id and d.erp_docstatus=1),
  captured as (select 1 from public.erp_purchase_captures c join public.procurements p on p.id=c.procurement_id and p.org_id=c.org_id
    where c.procurement_id=p_procurement_id and c.kind='supplier_invoice' and c.undone_at is null and p.record_only)
  select case
    when exists(select 1 from captured) then
      case when public.captured_invoice_fully_settled(p_procurement_id) then 'Paid'::public.procurement_status
        when exists(select 1 from linked where erp_doctype='Purchase Invoice') then 'Vendor Invoiced'::public.procurement_status
        else null end
    when exists (select 1 from public.payments pay where pay.procurement_id=p_procurement_id and pay.status='Paid'
                   and coalesce(pay.erp_docstatus,1)<>2 and pay.erp_cancelled_at is null and not public.payment_request_keeps_purchase_open(p_procurement_id))
      or exists (select 1 from linked where erp_doctype='Payment Entry') then 'Paid'::public.procurement_status
    when exists (select 1 from public.procurement_invoices i where i.procurement_id=p_procurement_id
                   and coalesce(i.erp_docstatus,1)<>2 and i.erp_cancelled_at is null)
      or exists (select 1 from linked where erp_doctype='Purchase Invoice') then 'Vendor Invoiced'::public.procurement_status
    when exists (select 1 from public.procurement_receipts r where r.procurement_id=p_procurement_id)
      or exists (select 1 from linked where erp_doctype='Purchase Receipt') then 'Received'::public.procurement_status
    when exists (select 1 from public.purchase_orders po where po.procurement_id=p_procurement_id)
      or exists (select 1 from linked where erp_doctype='Purchase Order') then 'Ordered'::public.procurement_status
    else null end
$$;
-- Why p_actor may not pay this bill now, as CODE: sentence, or null. It holds the guards of the purchase too, for a payment that does not move the
-- purchase to Paid. A payment list shows the same answer on the line before the payment.
create function public.payment_request_pay_refusal(p_org uuid, p_procurement_id uuid, p_invoice_id uuid, p_actor uuid) returns text
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_why text; v_bill_currency text; v_currency text; v_approved numeric;
begin
  v_why := public.payment_request_payer_refusal(p_procurement_id, p_invoice_id, p_actor);                                             -- mut:pr_pay_payer
  if v_why is not null then return v_why; end if;
  v_why := public.payment_request_purchase_state_refusal(p_procurement_id, 'Paid', p_org);                                            -- mut:pr_pay_gate
  if v_why is not null then return v_why; end if;
  v_why := public.procurement_payment_allowed(p_procurement_id);                                                                      -- mut:pr_pay_allowed
  if v_why is not null then return 'PR_GATE: ' || v_why; end if;
  if public.procurement_amount_approver(p_procurement_id, p_actor) then                                                               -- mut:pr_pay_approver
    return 'PR_PAYER_APPROVER: the person who approved the amount of the purchase does not pay it';
  end if;
  select i.currency, p.currency, p.approved_total_value into v_bill_currency, v_currency, v_approved
    from public.procurement_invoices i join public.procurements p on p.id = i.procurement_id where i.id = p_invoice_id;
  if v_bill_currency is distinct from v_currency then                                                                                -- mut:pr_pay_currency
    return 'PR_CURRENCY: the bill and its purchase have different currencies';
  end if;
  if v_approved is not null and not coalesce((select c.ok from public.procurement_payment_within_ceiling(p_procurement_id) c), false) then   -- mut:pr_pay_ceiling
    return 'PR_ABOVE_APPROVED: the bills of the purchase are above its approved amount';
  end if;
  return null;
end $$;
revoke all on function public.payment_request_pay_refusal(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;
-- Pays every Scheduled payment and every bill that the caller may pay, and leaves the rest. A purchase where the caller may pay nothing is refused with
-- the reason. A purchase without any payment gets one for each bill that the caller may pay, or one for the purchase when the caller may pay every bill:
-- that one names the bill when there is one. On a purchase with payments, a bill of a request that has none is paid too, because it keeps the purchase
-- open. Each amount is the open amount of the bill.
create function public.payment_request_pay_step(p_procurement_id uuid, p_every_bill boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare p public.procurements; v_uid uuid := auth.uid(); v_today date; v_reason text; v_refused text; v_paid integer := 0; x record;
begin
  perform public.payment_request_refuse_billing_officer('records payments');                                                                -- mut:pr_step_billing
  select * into p from public.procurements y where y.id = p_procurement_id;
  v_today := public.native_org_today(p.org_id);
  if p_every_bill and not exists (select 1 from public.payments y where y.procurement_id = p.id) then
    insert into public.payments (procurement_id, invoice_id, pay_number, status, date, amount, currency)
    select p.id, case when count(*) = 1 then (array_agg(o.invoice_id))[1] end, public.next_procurement_doc_number(p.org_id, 'PAY'), 'Paid', v_today, sum(o.open_amount), p.currency
      from public.payment_list_open_amounts(p.org_id, array[p.id]) o where o.open_amount > 0 having count(*) > 0;
    return;
  end if;
  for x in select w.* from (
    select y.id as payment_id, y.invoice_id, null::numeric as owed, y.created_at as made from public.payments y where y.procurement_id = p.id and y.status = 'Scheduled'
    union all
    select null, o.invoice_id, o.open_amount, i.created_at
      from public.payment_list_open_amounts(p.org_id, array[p.id]) o join public.procurement_invoices i on i.id = o.invoice_id
     where o.open_amount > 0
       and not exists (select 1 from public.payments y where y.procurement_id = p.id                                                        -- mut:pr_step_bills
                          and (i.payment_request_id is null or y.invoice_id = o.invoice_id or y.invoice_id is null))
    ) w order by w.payment_id is null, w.made, w.payment_id, w.invoice_id
  loop
    v_reason := public.payment_request_payer_refusal(p.id, x.invoice_id, v_uid);                                                            -- mut:pr_step_scheduled
    if v_reason is not null then v_refused := coalesce(v_refused, v_reason); continue; end if;
    if not p_every_bill then perform public.payment_request_raise_refusal(public.payment_request_pay_refusal(p.org_id, p.id, x.invoice_id, v_uid)); end if;   -- mut:pr_step_guards
    if x.payment_id is not null then
      update public.payments set status = 'Paid', date = coalesce(date, v_today) where id = x.payment_id;
    else
      insert into public.payments (procurement_id, invoice_id, pay_number, status, date, amount, currency)
      values (p.id, x.invoice_id, public.next_procurement_doc_number(p.org_id, 'PAY'), 'Paid', v_today, x.owed, p.currency);
    end if;
    v_paid := v_paid + 1;
  end loop;
  if v_paid = 0 then                                                                                                                        -- mut:pr_step_refuse
    perform public.payment_request_raise_refusal(coalesce(v_refused, public.payment_request_payer_refusal(p.id, null, v_uid)));
  end if;
end $$;
revoke all on function public.payment_request_pay_step(uuid, boolean) from public, anon, authenticated, service_role;

-- ── transition_procurement ─────────────────────────────────────────────────────────────────────────
create or replace function public.transition_procurement(p_id uuid, p_to procurement_status, p_notes text default null)
  returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_from procurement_status; v_org uuid; v_requester uuid; v_approver uuid;
  v_project uuid; v_category public.budget_category; v_currency text; v_amount numeric; v_route record;
  v_pr_id uuid; v_pr_no text;                                                                          -- 0766
  v_role user_role := auth_role(); v_uid uuid := auth.uid(); v_is_admin boolean;
  v_gate text;                                                                                         -- 0362
  v_wo uuid; v_disc uuid;                                                               -- 1580
  v_legal jsonb := jsonb_build_object(
    'Draft',           jsonb_build_array('Requested','Cancelled','Ordered','Received','Vendor Invoiced','Paid'),   -- 0362 skips
    'Requested',       jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',        jsonb_build_array('Vendor Quoted','Ordered','Cancelled','Received','Vendor Invoiced','Paid'), -- 0362 skips
    'Vendor Quoted',   jsonb_build_array('Cancelled'),
    'Quote Selected',  jsonb_build_array('Ordered','Cancelled','Received','Vendor Invoiced','Paid'),               -- 0362 skips
    'Ordered',         jsonb_build_array('Received','Cancelled','Vendor Invoiced','Paid'),                         -- 0362 skips
    'Received',        jsonb_build_array('Vendor Invoiced','Cancelled','Paid'),                                    -- 0362 skip
    'Vendor Invoiced', jsonb_build_array('Paid','Cancelled'),
    'Rejected',        jsonb_build_array('Draft'),
    'Paid',            jsonb_build_array(),
    'Cancelled',       jsonb_build_array());
  v_allowed_roles text[];
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');
  select status, org_id, requested_by_id, approved_by_id, project_id, budget_category, currency, work_order_id, discipline_id   -- 1580
    into v_from, v_org, v_requester, v_approver, v_project, v_category, v_currency, v_wo, v_disc
    from public.procurements where id = p_id for update;
  if v_from is null then raise exception 'procurement not found' using errcode = 'P0002'; end if;
  if v_org is distinct from (select public.auth_org_id()) then raise exception 'not authorized' using errcode = '42501'; end if;
  -- FR-PLN-006 closure: cancelling or rejecting an EXISTING purchase is a CLOSING transition (paid closes
  -- an already-invoiced one); a switch-off must not strand it. Every forward/minting transition is gated.
  if p_to is null or p_to::text not in ('Cancelled','Rejected','Paid') then
    perform public.assert_feature_on(public.auth_org_id(), 'procurement');
  end if;

  if exists(select 1 from public.procurements where id=p_id and record_only) then
    v_gate := public.record_only_step_refusal(p_id,case p_to::text when 'Ordered' then 'purchase-order' when 'Received' then 'goods-receipt' when 'Vendor Invoiced' then 'purchase-invoice' when 'Paid' then 'paid' when 'Cancelled' then 'cancel' else 'unknown' end,null);
    if v_gate is not null then raise exception '%' ,v_gate using errcode='42501'; end if;
  end if;

  -- 0362 FR-PFE-006: a document step the purchase already holds is a no-op — its current step, or a lower step it
  -- has evidence for (e.g. Received, then a request for Ordered once an order is recorded).
  if p_to::text in ('Ordered','Received','Vendor Invoiced','Paid')
     and (v_from = p_to
          or (public.procurement_step_rank(p_to) < public.procurement_step_rank(v_from)
              and (exists (select 1 from public.purchase_orders x where p_to = 'Ordered' and x.procurement_id = p_id)
                   or exists (select 1 from public.procurement_receipts x where p_to = 'Received' and x.procurement_id = p_id)
                   or exists (select 1 from public.procurement_invoices x where p_to = 'Vendor Invoiced' and x.procurement_id = p_id
                                and coalesce(x.erp_docstatus, 1) <> 2 and x.erp_cancelled_at is null)
                   or exists (select 1 from public.procurement_erp_links l
                                join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                               where l.procurement_id = p_id and d.erp_docstatus = 1
                                 and d.erp_doctype = case p_to::text when 'Ordered' then 'Purchase Order'
                                                     when 'Received' then 'Purchase Receipt' else 'Purchase Invoice' end)))) then
    return;
  end if;

  if public.record_only_step_refusal(p_id) is not null then
    raise exception 'record_only_forward_step_refused' using errcode = '42501';
  end if;

  if v_from = 'Vendor Quoted' and p_to = 'Quote Selected' then
    raise exception 'select a quote to move to Quote Selected' using errcode = 'P0001';
  end if;
  if not (v_legal -> v_from::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_from, p_to using errcode = 'P0001';
  end if;
  -- 0749 (#1607): an ERP-owned purchase places its order through the connected system, never as a PMO-only row.
  if p_to = 'Ordered' and public.domain_externally_owned(v_org, 'procurement')
     and not coalesce(public.pre_cutover_procurement(p_id), false) then
    raise exception 'This purchase is managed in your connected system. Record the purchase order to place the order there.'
      using errcode = '42501';
  end if;

  if v_from='Requested' and p_to in ('Approved','Rejected')
    and (public.equipment_plan_purchase_submit_context(p_id)->>'is_submitter')::boolean then
    raise exception 'separation of duties: submitter cannot approve own procurement' using errcode='42501';
  end if;

  -- SoD-a (requester ≠ approver), outside the Admin skip (OD-PROC-8).
  if v_from = 'Requested' and p_to in ('Approved','Rejected') and v_uid = v_requester then
    raise exception 'separation of duties: requester cannot approve/reject own procurement' using errcode = '42501';
  end if;
  -- SoD-b (approver ≠ payer) on every path to Paid; the update guard re-checks it (0362, FR-PFE-016).
  if p_to = 'Paid' and v_uid = v_approver then
    raise exception 'separation of duties: approver cannot pay own procurement' using errcode = '42501';
  end if;

  -- 0362 FR-PFE-010: org purchase rules.
  if p_to::text in ('Ordered','Received','Vendor Invoiced','Paid') then
    v_gate := public.procurement_gate_violation(p_id, p_to);
    if v_gate is not null then
      raise exception '%', public.procurement_gate_message(v_gate) using errcode = '23514', detail = v_gate;
    end if;
  end if;

  if v_from = 'Requested' and p_to in ('Approved','Rejected') then
    if v_project is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_project::text, 0));
      if v_category is not null then
        perform pg_advisory_xact_lock(hashtextextended('spend-line:' || v_project::text || ':' || v_category::text, 0));
      end if;
    end if;
    v_amount := public.procurement_request_amount(p_id);
    select * into v_route from public.spend_approval_route(v_org, v_project, v_category, v_amount, v_currency, v_requester,
             v_uid, public.procurement_submitted_at(p_id), p_id);
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown') using errcode = '42501';
    end if;
    perform public.log_audit('procurement.approval_route', v_org, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_category::text,
        'acting_for', public.spend_route_acting_for(v_route.stand_ins, v_uid),                                    -- 2910
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  end if;

  if v_from = 'Ordered' and p_to = 'Received' then
    if not public.delivery_record_may_decide(p_id) then
      raise exception 'not authorized for transition % -> %', v_from, p_to using errcode = '42501';
    end if;
  elsif not v_is_admin then
    declare v_is_requester boolean := (v_uid is not null and v_uid = v_requester);
    begin
      if p_to = 'Cancelled' then
        if v_from in ('Draft','Requested') and v_is_requester then
          v_allowed_roles := array['Executive','Project Manager','Finance','Engineer'];
        else
          v_allowed_roles := array['Project Manager','Finance','Executive'];
        end if;
      else
        v_allowed_roles := case
          when v_from = 'Draft'     and p_to = 'Requested' then case when v_is_requester or (public.equipment_plan_purchase_submit_context(p_id)->>'may_submit')::boolean then array['Executive','Project Manager','Finance','Engineer'] else array[]::text[] end
          when v_from = 'Requested' and p_to in ('Approved','Rejected') then array['Project Manager','Finance','Executive']
          when v_from = 'Rejected'  and p_to = 'Draft' then case when v_is_requester then array['Executive','Project Manager','Finance','Engineer'] else array[]::text[] end
          when v_from = 'Approved'  and p_to = 'Vendor Quoted' then array['Project Manager','Finance']
          when p_to = 'Ordered'                                then array['Project Manager','Finance']                    -- 0362: also from Draft
          when p_to = 'Received'                               then array['Project Manager','Finance']                    -- 0362: skip into Received
          when p_to = 'Vendor Invoiced'                        then array['Finance']
          when p_to = 'Paid'                                   then array['Finance']
          else array[]::text[]
        end;
      end if;
      if not (v_role::text = any (v_allowed_roles)) then
        -- 1842 roles-that-decide FR-RTD-009/010: a person who fills one of the organisation's ordering job roles orders an
        -- approved purchase; never one that skipped approval. Everyone else meets today's refusal, worded for ordering.
        if v_from = 'Approved' and p_to = 'Vendor Quoted' and public.actor_may_order_purchases() then
          null; -- the ordering right also starts sourcing
        elsif p_to = 'Ordered' and public.actor_may_order_purchases() then                              -- mut:order_gate
          if v_from not in ('Approved', 'Quote Selected') then                                        -- mut:order_approved
            raise exception 'PO_ORDER_NOT_APPROVED: this purchase has not been approved yet, so it cannot be ordered'
              using errcode = '42501';
          end if;
        elsif p_to in ('Vendor Invoiced', 'Paid') and public.actor_holds_job_role('project_administrator') then  -- mut:pa_invoice_pay
          perform public.pa_assert_records_step(p_id, p_to); -- 2912: an approved project purchase's supplier invoice and payment
        elsif p_to = 'Ordered' then
          raise exception 'PO_ORDER_FORBIDDEN: you cannot order purchases; ask an Admin to name your built-in role as one that orders'
            using errcode = '42501';
        else
          raise exception 'not authorized for transition % -> %', v_from, p_to using errcode = '42501';
        end if;
      end if;
    end;
  end if;

  -- 0766 (#1986): a purchase request captured while the purchase was still Draft is the request this transition submits.
  if p_to = 'Requested' then
    select r.id, r.pr_number into v_pr_id, v_pr_no from public.purchase_requests r
     where r.procurement_id = p_id and r.status = 'Draft' and r.import_key is null and r.pr_number is not null
       and (select pr_number from public.procurements where id = p_id) is null
     order by r.created_at limit 1 for update;
  end if;

  -- 3243: a bill of a payment request that this person may not pay keeps the purchase open. What the person may pay is paid.
  if p_to = 'Paid' and public.payment_request_purchase_has_bill(p_id)
     and public.payment_request_payer_refusal(p_id, null, v_uid) is not null then                       -- mut:pr_paid_open
    perform public.payment_request_pay_step(p_id, false);
    return;
  end if;

  update public.procurements set
    status             = p_to,
    pr_number          = case when p_to = 'Requested' then coalesce(pr_number, v_pr_no, next_procurement_doc_number(org_id, 'PR')) else pr_number end,
    po_number          = case when p_to = 'Ordered'   then coalesce(po_number, next_procurement_doc_number(org_id, 'PO')) else po_number end,
    approved_by_id     = case when p_to = 'Approved'  then v_uid  else approved_by_id end,
    approval_notes     = case when p_to = 'Approved'  then p_notes else approval_notes end,
    rejection_notes    = case when p_to = 'Rejected'  then p_notes else rejection_notes end,
    vendor_invoiced_at = case when p_to in ('Vendor Invoiced','Paid') then coalesce(vendor_invoiced_at, now()) else vendor_invoiced_at end,  -- 0362: skips to Paid keep the stamp
    updated_at         = now()
  where id = p_id;

  if p_to = 'Requested' and v_pr_id is not null then
    update public.purchase_requests set status = 'Submitted' where id = v_pr_id;
  elsif p_to = 'Requested' then
    insert into public.purchase_requests (procurement_id, pr_number, status, date, work_order_id, discipline_id)   -- 1580: the request carries its cost attribution
    select p_id, p.pr_number, 'Submitted', public.native_org_today(v_org),
           case when exists (select 1 from public.work_orders w where w.id = v_wo and w.status <> 'Cancelled') then v_wo end, v_disc
      from public.procurements p
     where p.id = p_id and not exists (select 1 from public.purchase_requests pr where pr.procurement_id = p_id and pr.pr_number = p.pr_number);
  elsif p_to = 'Ordered' then
    insert into public.purchase_orders (procurement_id, po_number, status, date, work_order_id, discipline_id, amount)   -- the order carries the selected quote
    select p_id, p.po_number, 'Issued', public.native_org_today(v_org),
           case when exists (select 1 from public.work_orders w where w.id = v_wo and w.status <> 'Cancelled') then v_wo end, v_disc,
           (select q.total_amount from public.procurement_quotations q where q.procurement_id = p_id and q.is_selected)
      from public.procurements p
     where p.id = p_id and not exists (select 1 from public.purchase_orders po where po.procurement_id = p_id and po.po_number = p.po_number);
  elsif p_to = 'Paid' and public.payment_request_purchase_has_bill(p_id) then                          -- mut:pr_paid_branch
    perform public.payment_request_pay_step(p_id, true);   -- 3243: a bill of a payment request is paid only by a person who may pay it
  elsif p_to = 'Paid' then
    update public.payments set status = 'Paid', date = coalesce(date, public.native_org_today(v_org))
     where procurement_id = p_id and status = 'Scheduled';
    insert into public.payments (procurement_id, invoice_id, pay_number, status, date, amount, currency)
    select p_id,
           case when count(i.id) filter (where i.amount is not null) = 1
                then (array_agg(i.id) filter (where i.amount is not null))[1] else null end,
           next_procurement_doc_number(v_org, 'PAY'), 'Paid', public.native_org_today(v_org),
           coalesce(sum(i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end
                        - coalesce(i.withheld_amount, 0)) filter (where i.amount is not null), p.total_value),
           p.currency
      from public.procurements p left join public.procurement_invoices i on i.procurement_id = p.id
     where p.id = p_id and not exists (select 1 from public.payments pay where pay.procurement_id = p_id)
     group by p.id;
  end if;

  insert into public.procurement_status_events (procurement_id, org_id, from_status, to_status, actor_id, notes)
  values (p_id, v_org, v_from, p_to, auth.uid(), p_notes);
end; $$;
