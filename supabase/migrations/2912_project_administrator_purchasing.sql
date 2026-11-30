-- Project Administrator: the project purchasing role, no approval rights (#1409, owner ruling 2026-11-29). Access level unchanged (Engineer).
-- Rights added, every one held-only (actor_holds_job_role: a person with no job role gains nothing):
--   ordering right (actor_may_order_purchases): add and select supplier quotes, name the supplier, move an APPROVED purchase to
--     Vendor Quoted and Ordered and record its order (1842/2045 rules unchanged: never a purchase that skipped approval);
--   goods receipt on a project purchase (delivery_record_may_decide, create_procurement_receipt);
--   supplier invoice and payment on a project purchase with a recorded approval (pa_assert_records_step; create_procurement_invoice
--     while prices are shown), reading the purchase's bills and payments. Paying also needs a live supplier bill and a payer who did not
--     raise the purchase, choose its supplier, record its bill or add its quote (Vendor Invoiced also needs a bill); in an organisation whose purchases a connected ERP owns these steps are refused.
--   Receipts and bills by this role need a recorded approval too, so no record of theirs moves an unapproved purchase forward.
-- Approval stays with the access levels: transition to Approved/Rejected, approve_procurement_amount, decide_po_variation and the
-- bill match approval admit no Engineer. The receiving excess approval (order_receiving_purchaser) now excludes this role, so the
-- ordering right brings no approval with it.
-- Project only: a Project Administrator reads and writes purchases that belong to a project (and any it raised itself); never an
-- overhead purchase (no project). Restrictive read policies on the purchase tables, the same predicate in the four definer views, and a
-- write trigger on the purchase tables hold it on every path.
-- MONEY-VISIBILITY CHANGE FOR EVERY ORGANISATION: recording quotes, bills and payments needs their amounts, so the role holds
-- sees_prices (owner ruling). In an organisation that hides prices from requesters a Project Administrator now sees every figure that
-- right lifts on what it reads (purchase prices, and also committed spend, unit rates, plan line rates, certificate lines); with
-- hide-prices off nothing changes. It reads every project's purchases in its organisation (owner ruling), not only its own projects.
-- drops: delivery_record_may_decide(uuid) | "or (p.requested_by_id = auth.uid() and public.auth_role() in ('Executive', 'Finance', 'Engineer')))" | the same test, its closing parenthesis moves after the new project administrator line
-- drops: create_procurement_receipt(uuid,procurement_receipt_status,date,text,text,uuid,timestamptz) | "or coalesce(auth.uid() = v_requester, false))" | the same test, its closing parenthesis moves after the new project administrator line
-- drops: create_procurement_invoice(uuid,procurement_invoice_status,date,text,numeric,text,uuid,timestamptz,text,numeric,numeric,text,integer,integer,text,numeric,text) | "and not (public.actor_bill_job_role() = 'equipment_officer' and public.actor_bill_purchase_scope(p_procurement_id) and public.actor_shown_prices()))" | the same test, its closing parenthesis moves after the new project administrator line
-- drops: procurement_payment_within_ceiling(uuid) | "or not coalesce(public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance'), false)) then" | the same test, now also admitting the project administrator on a project purchase
-- Rollback: rollback/2912_project_administrator_purchasing_down.sql

-- mut:pa_sees_prices — delete the next row and supabase/tests/2912_project_administrator_purchasing.test.sql AC-PAR-001 goes red.
insert into public.built_in_role_capabilities (role_key, capability) values
('project_administrator','sees_prices');

-- 2824 body, one line added: the Project Administrator always holds the ordering right (the organisation's list names further roles).
create or replace function public.actor_may_order_purchases() returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce((select bool_or(public.holds_job_role(auth.uid(), k)
                                 and public.actor_built_in_role() is not distinct from k)                             -- mut:order_holds_key
    from unnest(coalesce((select s.order_job_roles from public.purchase_order_settings s
                          where s.org_id = public.auth_org_id()),
                         case when public.org_built_in_roles_enabled(public.auth_org_id()) then array['buyer']::text[]
                              else array[]::text[] end)) k), false)
    or public.actor_holds_job_role('project_administrator')                                                      -- mut:pa_orders
$$;

-- 2220 body, one line added: the receiving excess approval is not this role's.
create or replace function public.order_receiving_purchaser() returns boolean
language sql stable security invoker set search_path = public, pg_temp as $$
  select public.is_active_member() and not coalesce(public.actor_is_light(), false)
    and not coalesce(public.actor_holds_job_role('storekeeper'), false)
    and not coalesce(public.actor_holds_job_role('project_administrator'), false)                             -- mut:pa_no_excess_approval
    and (public.auth_role() in ('Admin','Executive','Project Manager','Finance') or public.actor_may_order_purchases())
$$;

-- 2765 body: the Project Administrator records a project purchase's receipt.
create or replace function public.delivery_record_may_decide(p_record uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select exists (
    select from public.procurements p
     where p.id = p_record and p.org_id = public.auth_org_id()
       and (public.auth_role() in ('Admin', 'Project Manager')
            or (p.requested_by_id = auth.uid() and public.auth_role() in ('Executive', 'Finance', 'Engineer'))
            or (p.project_id is not null and p.approved_by_id is not null                                       -- mut:pa_receives_approved
                and public.actor_holds_job_role('project_administrator')))                                      -- mut:pa_receives
  );
$$;
revoke all on function public.delivery_record_may_decide(uuid) from public, anon, authenticated, service_role;

-- Who added a supplier quote (the pay step refuses that person). Stamped from the caller's JWT, also inside definer functions.
alter table public.procurement_quotations add column sourced_by_id uuid default auth.uid();

-- The Project Administrator's supplier invoice and payment steps: a project purchase with a recorded approval only (approved_by_id is
-- stamped by the approval step alone), never one a connected ERP owns; paying also needs a live supplier bill and a payer who did not
-- raise the purchase or choose its supplier (any recorded change of its supplier or amount). Called by transition_procurement.
create function public.pa_assert_records_step(p_id uuid, p_to public.procurement_status) returns void
  language plpgsql stable set search_path = public, pg_temp as $$
declare v public.procurements;
begin
  select * into v from public.procurements x where x.id = p_id;
  if v.project_id is null then
    raise exception 'PA_PROJECT_ONLY: a project administrator works on project purchases only; this purchase has no project' using errcode = '42501';
  end if;
  if v.approved_by_id is null then                                                                         -- mut:pa_needs_approval
    raise exception 'PA_NOT_APPROVED: this purchase has no recorded approval' using errcode = '42501';
  end if;
  if public.domain_externally_owned(v.org_id, 'procurement') and not coalesce(public.pre_cutover_procurement(p_id), false) then  -- mut:pa_erp_owned
    raise exception 'PA_ERP_OWNED: this purchase is managed in your connected system' using errcode = '42501';
  end if;
  if p_to = 'Vendor Invoiced' and not exists (select 1 from public.procurement_invoices i
                    where i.procurement_id = p_id and i.voided_at is null
                      and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null) then             -- mut:pa_invoiced_needs_bill
    raise exception 'PA_INVOICED_NEEDS_BILL: record the supplier invoice before marking it invoiced' using errcode = '23514';
  end if;
  if p_to = 'Paid' then
    if not exists (select 1 from public.procurement_invoices i
                    where i.procurement_id = p_id and i.amount is not null and i.voided_at is null
                      and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null) then             -- mut:pa_needs_bill
      raise exception 'PA_PAY_NEEDS_BILL: record the supplier invoice before the payment' using errcode = '23514';
    end if;
    if v.requested_by_id = auth.uid() or exists (
         select 1 from public.record_changes c
          where c.org_id = v.org_id and c.entity_type = 'procurement' and c.entity_id = p_id and c.actor_id = auth.uid()
            and c.changes ?| array['vendor_id', 'total_value']) then                                          -- mut:pa_chooser_pays
      raise exception 'PA_PAYS_OWN_SUPPLIER: you raised this purchase or chose its supplier' using errcode = '42501';
    end if;
    -- Same rule as approve_procurement_amount: whoever recorded the supplier bill (or marked it invoiced) does not pay it;
    -- nor does the person who added the supplier quote (sourced_by_id, stamped from the caller's JWT).
    if exists (select 1 from public.record_changes rc join public.procurement_invoices i on i.id = rc.entity_id
                where rc.org_id = v.org_id and rc.entity_type = 'procurement_invoice' and rc.op = 'insert'
                  and i.procurement_id = p_id and rc.actor_id = auth.uid())
       or exists (select 1 from public.procurement_status_events e where e.procurement_id = p_id
                   and e.to_status = 'Vendor Invoiced'::public.procurement_status and e.actor_id = auth.uid()) then   -- mut:pa_recorder_pays
      raise exception 'PA_PAYS_OWN_BILL: you recorded this supplier bill' using errcode = '42501';
    end if;
    if exists (select 1 from public.procurement_quotations q where q.procurement_id = p_id and q.sourced_by_id = auth.uid()) then  -- mut:pa_sourcer_pays
      raise exception 'PA_PAYS_OWN_QUOTE: you added a supplier quote on this purchase' using errcode = '42501';
    end if;
  end if;
end $$;
revoke all on function public.pa_assert_records_step(uuid, public.procurement_status) from public, anon, authenticated;

-- 2824 body, one branch added before the ordering refusal.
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
  if v_org is distinct from auth_org_id() then raise exception 'not authorized' using errcode = '42501'; end if;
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

-- 2821 body, one line added.
create or replace function public.create_procurement_receipt(p_procurement_id uuid, p_status procurement_receipt_status, p_receipt_date date, p_reference_number text default null, p_import_key text default null, p_import_batch_id uuid default null, p_imported_at timestamptz default null)
 returns procurement_receipts
 language plpgsql security definer set search_path = public, pg_temp
as $function$
declare
  v_org       uuid;
  v_requester uuid;
  v_row       public.procurement_receipts;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();  -- ⚑ 0180 (FR-AMG-001): user-JWT-only caller.
  perform public.assert_feature_on(public.auth_org_id(), 'procurement');
  select org_id, requested_by_id into v_org, v_requester
    from public.procurements where id = p_procurement_id;
  if v_org is null then raise exception 'procurement not found' using errcode = 'P0002'; end if;
  if v_org is distinct from auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (auth_role() = 'Admin'
          or auth_role() = 'Project Manager'
          or coalesce(auth.uid() = v_requester, false)
          or public.actor_holds_job_role('project_administrator'))                                          -- mut:pa_receipt
  then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  -- 2912: a Project Administrator records a receipt only on an approved purchase (a receipt moves a purchase forward).
  if public.actor_holds_job_role('project_administrator')
     and not exists (select 1 from public.procurements x where x.id = p_procurement_id and x.approved_by_id is not null) then  -- mut:pa_receipt_approved
    raise exception 'PA_NOT_APPROVED: this purchase has no recorded approval' using errcode = '42501';
  end if;
  -- Slice 5 addition (AC-ENA-052): a flipped org's GR writes must route through the ERPNext adapter.
  if public.domain_externally_owned(v_org, 'procurement')
     and not coalesce(public.pre_cutover_procurement(p_procurement_id), false) then   -- ECA-4 (PD-ECA-9)
    raise exception 'procurement is externally-owned — goods receipts route through the ERPNext adapter'
      using errcode = '42501';
  end if;
  insert into public.procurement_receipts
    (procurement_id, status, receipt_date, gr_number, reference_number,
     import_key, import_batch_id, imported_at)
    values (p_procurement_id, p_status, p_receipt_date,
            next_procurement_doc_number(v_org, 'GR'), p_reference_number,
            p_import_key, p_import_batch_id, p_imported_at)
    returning * into v_row;
  return v_row;
end; $function$;
-- 2823 body, one line added: the bill is recorded only while prices are shown (as for the equipment officer).
create or replace function public.create_procurement_invoice(
  p_procurement_id uuid, p_status procurement_invoice_status, p_invoice_date date,
  p_reference_number text default null, p_amount numeric default null,
  p_import_key text default null, p_import_batch_id uuid default null, p_imported_at timestamptz default null,
  p_tax_treatment text default null, p_tax_amount numeric default null,
  p_tax_rate numeric default null, p_tax_template text default null,
  p_tax_base_numerator integer default 1, p_tax_base_denominator integer default 1,
  p_external_ref text default null,
  p_withheld_amount numeric default 0,
  p_withheld_pph_type text default null)
  returns procurement_invoices language plpgsql security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_row public.procurement_invoices; v_currency text;                                 -- 0373
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  select org_id, currency into v_org, v_currency from public.procurements where id = p_procurement_id;  -- 0373
  if v_org is null then raise exception 'procurement not found' using errcode = 'P0002'; end if;
  if v_org is distinct from auth_org_id()
     or (auth_role() not in ('Admin','Executive','Project Manager','Finance')
         and not (public.actor_bill_job_role() = 'equipment_officer' and public.actor_bill_purchase_scope(p_procurement_id) and public.actor_shown_prices())
         and not (public.actor_holds_job_role('project_administrator') and public.actor_shown_prices()                -- mut:pa_bill
                  and exists (select 1 from public.procurements x where x.id = p_procurement_id and x.approved_by_id is not null)))  -- mut:pa_bill_approved
  then raise exception 'not authorized' using errcode = '42501'; end if;
  perform public.assert_feature_on(public.auth_org_id(), 'procurement');
  if public.domain_externally_owned(v_org, 'procurement')
     and not coalesce(public.pre_cutover_procurement(p_procurement_id), false) then   -- ECA-4 (PD-ECA-9)
    raise exception 'procurement is externally-owned — vendor invoices route through the ERPNext adapter'
      using errcode = '42501';
  end if;
  if p_status is null or p_status::text not in ('Received','Scheduled') then
    raise exception
      'procurement_invoices.status "%" is not an origination status: a vendor invoice is recorded as Received or Scheduled, and Paid is reached only by paying it — the case transition that enforces that the approver does not pay their own request',
      p_status
      using errcode = 'P0001';
  end if;
  if p_tax_treatment is null or btrim(p_tax_treatment) not in ('inclusive','exclusive')
     or p_tax_amount is null then
    raise exception
      'a vendor invoice must state its tax treatment: p_tax_treatment must be ''inclusive'' or ''exclusive'' (does the amount already include the tax?) and p_tax_amount must be given (0 when there is no tax). Neither can be inferred from the total afterwards'
      using errcode = 'P0001';
  end if;
  if coalesce(p_withheld_amount, 0) <> 0
     and (p_withheld_pph_type is null or btrim(p_withheld_pph_type) not in ('pph23', 'pph4_2')) then
    raise exception 'a vendor invoice that withholds tax must state the withholding type: pph23 or pph4_2'
      using errcode = 'P0001';
  end if;
  insert into public.procurement_invoices
    (procurement_id, status, invoice_date, vi_number, reference_number, amount,
     import_key, import_batch_id, imported_at,
     tax_treatment, tax_amount, tax_rate, tax_template, tax_base_numerator, tax_base_denominator, external_ref,
     withheld_amount, withheld_pph_type, currency)                                                       -- 0373
    values (p_procurement_id, p_status, p_invoice_date,
            next_procurement_doc_number(v_org, 'VI'), p_reference_number, p_amount,
            p_import_key, p_import_batch_id, p_imported_at,
            p_tax_treatment, p_tax_amount, p_tax_rate, p_tax_template, p_tax_base_numerator, p_tax_base_denominator, nullif(btrim(p_external_ref), ''),
            coalesce(p_withheld_amount, 0),
            case when coalesce(p_withheld_amount, 0) <> 0 then btrim(p_withheld_pph_type) end,
            v_currency)                                                                                  -- 0373
    returning * into v_row;
  return v_row;
end; $$;

-- Live body (0361, the 1209 field-account guard and the 2690 search path), one test widened: paying checks the bill against the approved amount, which the
-- payment trigger reads through this function as the payer.
create or replace function public.procurement_payment_within_ceiling(p_procurement_id uuid)
returns table(ok boolean, reason text, billed_net numeric, approved_amount numeric)
language plpgsql stable security definer set search_path = public, pg_catalog, pg_temp as $function$
declare
  v_org uuid; v_currency text; v_ceiling numeric; v_total numeric; v_net numeric; v_count integer;
begin
  perform public.assert_not_light();
  select p.org_id, p.currency, p.approved_total_value, p.total_value
    into v_org, v_currency, v_ceiling, v_total
    from public.procurements p where p.id = p_procurement_id;
  if not found then return; end if;
  if auth.uid() is not null
     and (v_org is distinct from public.auth_org_id() or not public.is_active_member()
          or not (coalesce(public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance'), false)
                  or (public.actor_holds_job_role('project_administrator')                                        -- mut:pa_ceiling
                      and (select p.project_id from public.procurements p where p.id = p_procurement_id) is not null))) then
    return;
  end if;
  if exists (select 1 from public.procurement_invoices i
              where i.procurement_id = p_procurement_id
                and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                and i.currency is distinct from v_currency)
     -- 0361 I-1: a linked, submitted ERP purchase invoice is a bill too.
     or exists (select 1 from public.procurement_erp_links l
                  join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                 where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1
                   and d.currency is distinct from v_currency) then
    return query select false, 'bill currency differs from procurement currency', null::numeric, v_ceiling;
    return;
  end if;
  select coalesce(sum(case when i.tax_treatment = 'inclusive' then i.amount - i.tax_amount else i.amount end), 0),
         count(*)
    into v_net, v_count
    from public.procurement_invoices i
   where i.procurement_id = p_procurement_id
     and i.amount is not null
     and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
     and not (i.vi_number is not null and exists (
       select 1 from public.procurement_invoices successor
        where successor.procurement_id = i.procurement_id
          and successor.erp_amended_from = i.vi_number
          and coalesce(successor.erp_docstatus, 1) <> 2 and successor.erp_cancelled_at is null));
  -- 0361 I-1: linked, submitted ERP purchase invoices count at their pre-tax total.
  select v_net + coalesce(sum(coalesce(d.net_total, d.grand_total)), 0), v_count + count(*)
    into v_net, v_count
    from public.procurement_erp_links l
    join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
   where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1;
  if v_count = 0 then v_net := v_total; end if;
  if v_ceiling is null then
    return query select false, 'approved amount is missing', v_net, null::numeric;
    return;
  end if;
  return query select v_net <= v_ceiling,
                      case when v_net <= v_ceiling then null else 'vendor bill exceeds approved amount' end,
                      v_net, v_ceiling;
end; $function$;

-- Bills and payments of a purchase the role reads (the project fence below narrows both to project purchases).
alter policy procurement_invoices_engineer_read_scope on public.procurement_invoices
 using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
        or (select public.actor_bill_job_role()) = 'buyer'
        or (select public.actor_holds_job_role('project_administrator'))                                                -- mut:pa_reads_bills
        or ((select public.actor_bill_job_role()) = 'equipment_officer'
            and exists (select 1 from public.procurements p join public.purchase_types t on t.id = p.purchase_type_id and t.org_id = p.org_id
                         where p.id = procurement_invoices.procurement_id and t.is_rental)));

alter policy payments_engineer_read_scope on public.payments
  using ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance')
         or (select public.actor_holds_job_role('project_administrator')));                                                -- mut:pa_reads_payments

-- ── project only: reads ──
create policy procurements_pa_project_only on public.procurements as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator')) or (procurements.project_id is not null or procurements.requested_by_id = (select auth.uid())));  -- mut:pa_fence_procurements
create policy procurement_items_pa_project_only on public.procurement_items as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_items.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_quotations_pa_project_only on public.procurement_quotations as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_quotations.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_receipts_pa_project_only on public.procurement_receipts as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_receipts.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy purchase_requests_pa_project_only on public.purchase_requests as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = purchase_requests.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_documents_pa_project_only on public.procurement_documents as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_documents.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy rfqs_pa_project_only on public.rfqs as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = rfqs.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy purchase_orders_pa_project_only on public.purchase_orders as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = purchase_orders.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_status_events_pa_project_only on public.procurement_status_events as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_status_events.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_invoices_pa_project_only on public.procurement_invoices as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = procurement_invoices.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy payments_pa_project_only on public.payments as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id = payments.procurement_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy procurement_quotation_files_pa_project_only on public.procurement_quotation_files as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurement_quotations r join public.procurements p on p.id = r.procurement_id
                     where r.id = procurement_quotation_files.quotation_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy rfq_files_pa_project_only on public.rfq_files as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.rfqs r join public.procurements p on p.id = r.procurement_id
                     where r.id = rfq_files.rfq_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy purchase_order_files_pa_project_only on public.purchase_order_files as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.purchase_orders r join public.procurements p on p.id = r.procurement_id
                     where r.id = purchase_order_files.purchase_order_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy purchase_request_files_pa_project_only on public.purchase_request_files as restrictive for select to authenticated
  using (not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.purchase_requests r join public.procurements p on p.id = r.procurement_id
                     where r.id = purchase_request_files.purchase_request_id and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));
create policy storage_objects_proc_file_pa_project_only on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'procurement-files' or not (select public.actor_holds_job_role('project_administrator'))
         or exists (select 1 from public.procurements p where p.id::text = split_part(objects.name, '/', 2) and (p.project_id is not null or p.requested_by_id = (select auth.uid()))));

-- ── project only: the four definer views carry the same fence ──
create or replace view public.procurements_masked with (security_invoker = false, security_barrier = true) as
select
  x.amount_approved_by_id,
  x.approval_notes,
  x.approved_by_id,
  case when (select public.actor_may_see_prices_now()) then x.approved_total_value end as approved_total_value,
  x.budget_category,
  x.code,
  x.created_at,
  x.currency,
  x.id,
  x.import_batch_id,
  x.import_key,
  x.import_normalized_ref,
  x.imported_at,
  x.is_subcontract,
  x.org_id,
  x.origin,
  x.po_number,
  x.pr_number,
  x.project_id,
  x.rejection_notes,
  x.requested_by_id,
  x.status,
  x.title,
  case when (select public.actor_may_see_prices_now()) then x.total_value end as total_value,
  x.updated_at,
  case when (select public.actor_may_see_prices_now()) then x.vendor_id end as vendor_id,
  x.vendor_invoiced_at,
  x.purchase_type_id, x.rental_from, x.rental_to, x.extends_procurement_id, x.needed_by
from public.procurements x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases())
       or ((select public.actor_bill_job_role()) = 'equipment_officer'
           and exists (select 1 from public.purchase_types t where t.id = x.purchase_type_id and t.org_id = x.org_id and t.is_rental))
       or x.requested_by_id = (select auth.uid()))
  and public.actor_sees_spend(x.project_id, x.requested_by_id)  -- 2911
  and (not (select public.actor_holds_job_role('project_administrator')) or (x.project_id is not null or x.requested_by_id = (select auth.uid())));

create or replace view public.procurement_items_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.description,
  x.erp_docstatus,
  case when (select public.actor_may_see_prices_now()) then x.erp_line_amount end as erp_line_amount,
  x.erp_modified,
  x.id,
  x.name,
  x.org_id,
  x.procurement_id,
  x.quantity,
  case when (select public.actor_may_see_prices_now()) then x.rate end as rate,
  x.work_order_id,
  x.discipline_id,
  x.stock_item_id
from public.procurement_items x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases())
       or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and not (select public.order_receiving_line_blind(x.procurement_id))
  and public.actor_sees_procurement(x.procurement_id)  -- 2911
  and (not (select public.actor_holds_job_role('project_administrator')) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id));

create or replace view public.purchase_orders_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.created_at,
  x.currency,
  x.date,
  x.discipline_id,
  x.erp_amended_from,
  x.erp_cancelled_at,
  x.erp_docstatus,
  x.erp_modified,
  x.erp_attention,
  x.erp_census_seen_at,
  x.erp_read_at,
  x.erp_state,
  x.external_ref,
  x.id,
  x.import_batch_id,
  case when (select public.actor_may_see_prices_now()) then x.import_identity_facts end as import_identity_facts,
  x.import_identity_version,
  x.import_key,
  x.imported_at,
  x.org_id,
  x.po_number,
  x.procurement_id,
  x.reference_number,
  x.status,
  x.work_order_id
from public.purchase_orders x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and public.actor_sees_procurement(x.procurement_id)  -- 2911
  and (not (select public.actor_holds_job_role('project_administrator')) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id));

create or replace view public.purchase_requests_masked with (security_invoker = false, security_barrier = true) as
select
  case when (select public.actor_may_see_prices_now()) then x.amount end as amount,
  x.created_at,
  x.currency,
  x.date,
  x.discipline_id,
  x.erp_amended_from,
  x.erp_cancelled_at,
  x.erp_docstatus,
  x.erp_modified,
  x.external_ref,
  x.id,
  x.import_batch_id,
  case when (select public.actor_may_see_prices_now()) then x.import_identity_facts end as import_identity_facts,
  x.import_identity_version,
  x.import_key,
  x.imported_at,
  x.org_id,
  x.pr_number,
  x.procurement_id,
  x.reference_number,
  x.status,
  x.work_order_id
from public.purchase_requests x
where x.org_id = (select public.auth_org_id()) and (select public.is_active_member()) and (select public.actor_is_light()) is not true
  and ((select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance') or (select public.actor_may_order_purchases()) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id and p.requested_by_id = (select auth.uid())))
  and public.actor_sees_procurement(x.procurement_id)  -- 2911
  and (not (select public.actor_holds_job_role('project_administrator')) or exists (select 1 from public.procurements_masked p where p.id = x.procurement_id));

-- ── project only: writes ──
create function public.guard_pa_project_purchase() returns trigger
  language plpgsql security definer set search_path = public, pg_temp as $$
declare v_project uuid; v_requester uuid;
begin
  if auth.uid() is null or not public.actor_holds_job_role('project_administrator') then return new; end if;
  if tg_table_name = 'procurements' then
    v_project := new.project_id; v_requester := new.requested_by_id;
  elsif new.procurement_id is null then
    return new;
  else
    select p.project_id, p.requested_by_id into v_project, v_requester from public.procurements p where p.id = new.procurement_id;
  end if;
  if v_project is not null then return new; end if;                                                      -- mut:pa_write_fence
  -- A purchase with no project that the person raised themselves (before this role was theirs) keeps only the requester's own steps;
  -- a project purchase is never moved off its project.
  if v_requester = auth.uid() then
    if tg_table_name in ('procurement_items', 'purchase_requests', 'procurement_receipts') then return new; end if;
    if tg_table_name = 'procurements' and tg_op = 'UPDATE' then
      if old.project_id is null and (new.status = old.status or new.status::text in ('Draft', 'Requested', 'Cancelled', 'Received')) then
        return new;
      end if;
    end if;
  end if;
  raise exception 'PA_PROJECT_ONLY: a project administrator works on project purchases only; this purchase has no project'
    using errcode = '42501';
end $$;
revoke all on function public.guard_pa_project_purchase() from public, anon, authenticated;
create trigger a00_pa_project_purchase before insert or update on public.procurements for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.procurement_items for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.procurement_quotations for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.purchase_requests for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.purchase_orders for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.procurement_receipts for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.procurement_invoices for each row execute function public.guard_pa_project_purchase();
create trigger a00_pa_project_purchase before insert or update on public.payments for each row execute function public.guard_pa_project_purchase();
