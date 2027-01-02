-- Payment requests: a member saves, sends, follows and cancels a request.
-- SEND checks every rule in one transaction: the facts, the supplier, the handling, the purchase, the required documents and the supplier invoice
-- number. Then it makes the purchase when the request has none, takes the number, opens the first steps, adds the readers and tells the holders.
-- A failure anywhere leaves no purchase, no number and no step. When nobody can decide a step, the Admins get a notice and the refusal is the answer
-- of the call with the status 400, in the shape of an error of the API. A raised error would take the notice back.
-- THE PURCHASE LEADS. A request on a purchase takes project, supplier and currency from that purchase, at every save and every send. The one
-- exception is the purchase that the request made itself and that still waits for approval: when its facts change, the next send cancels it and
-- makes a new one, so the approvers decide on the new facts by the normal route.
-- INV-6. The purchase needs a recorded approval, and its approved amount covers the net amount of its live bills plus the net amount of the request.
-- A purchase that the request makes is for the request amount.
-- STEPS. payment_request_open_next (3241) opens what is due: a step that was returned or whose facts changed since its decision. A send is refused
-- when a step of the request has no person who can decide it. The holders and the steps are parts of 3240 and 3241, and 3247 makes the feature ready
-- only after them.
-- LOCKS. The purchase row first, then the request row. The request row is locked FOR NO KEY UPDATE, so another session can still add an event to it.
-- pmo.payment_request_internal is 'on' while a function of this epic changes a purchase. The trigger on procurements (3245) then does nothing,
-- because the function records the result itself. The setting gives no right.
-- Text in the history of a system step is a code in data.reason, never a sentence, so the screen can word it.
-- Event kinds written here: created, sent, sent_again, file_added, file_replaced, file_unlinked, cancelled.
-- The parts payment_request_log, payment_request_net, payment_request_live_bill_net and payment_request_erp_one_bill_refusal serve every later
-- migration of the epic.
-- READS. The list, the detail and the context answer the types of contract.ts. An amount that the caller may not read is null (payment_request_priced),
-- and so are the amounts in the data of an event and the hash of the facts. What the purchase has ordered, received and billed follows the price
-- right alone. payment_request_detail_checks holds the keys of the checks; 3241 restates that one function.
-- payment_request_references holds the accounting references; 3258 restates it.
-- drops: payment_request_save_draft(jsonb,uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_attach(uuid,text,text,bigint,text,uuid[],uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_detach_from_document(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_send(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_cancel(uuid,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_requests_list(jsonb,jsonb,integer) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_detail(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_context(uuid,uuid,text,numeric) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_may_cancel(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_channels_shown(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_subcontract_capture_required(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_project_holders(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3235_payment_request_send.test.sql. Rollback: rollback/3235_payment_request_send_down.sql.

-- ── small internal parts ───────────────────────────────────────────────────────────────────────────
create function public.payment_request_log(p_request_id uuid, p_kind text, p_comment text default null, p_data jsonb default '{}') returns void
  language sql volatile security definer set search_path = public, pg_temp as $$
  insert into public.payment_request_events (org_id, request_id, kind, actor_id, comment, data)
  select r.org_id, r.id, p_kind, auth.uid(), p_comment, jsonb_strip_nulls(p_data) from public.payment_requests r where r.id = p_request_id
$$;
revoke all on function public.payment_request_log(uuid, text, text, jsonb) from public, anon, authenticated, service_role;

-- The amount before tax: what counts against an approved amount.
create function public.payment_request_net(p_amount numeric, p_tax_treatment text, p_tax_amount numeric) returns numeric
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_tax_treatment = 'inclusive' then p_amount - coalesce(p_tax_amount, 0) else p_amount end                            -- mut:net
$$;
revoke all on function public.payment_request_net(numeric, text, numeric) from public, anon, authenticated, service_role;

-- The net amount of the live bills of a purchase: the sum of procurement_payment_within_ceiling (2953), without voided bills and for every caller.
create function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((select sum(public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount)) from public.procurement_invoices i
                    where i.procurement_id = p_procurement_id and i.amount is not null and i.voided_at is null                          -- mut:live_bill
                      and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                      and not (i.vi_number is not null and exists (
                        select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number
                           and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))), 0)
       + coalesce((select sum(coalesce(d.net_total, d.grand_total)) from public.procurement_erp_links l
                     join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                    where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1), 0)
$$;
revoke all on function public.payment_request_live_bill_net(uuid) from public, anon, authenticated, service_role;

-- One purchase takes one bill in a connected system. Returns the refusal, or null. The send, the link to an order, the approval and the dispatch of a
-- bill (3268) ask it. p_own_id is the request or the bill that asks, so it never counts itself.
-- A request needs a purchase without any bill: none recorded, none linked from the connected system and none on its way to it. A bill without a
-- request needs a purchase without a request and without the bill of one. A purchase without a request may be billed in parts.
create function public.payment_request_erp_one_bill_refusal(p_org uuid, p_procurement_id uuid, p_own_id uuid, p_for_request boolean) returns text
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  return (select 'PR_ERP_ONE_BILL: the purchase takes one bill in the connected system'
   where public.domain_externally_owned(p_org, 'procurement')
     and (exists (select 1 from public.payment_requests x
                   where x.procurement_id = p_procurement_id and x.id is distinct from p_own_id
                     and (x.status in ('waiting', 'returned') or x.status = 'approved' and x.bill_id is null))                          -- mut:erp_one_request
          or exists (select 1 from public.procurement_invoices i
                      where i.procurement_id = p_procurement_id and i.id is distinct from p_own_id
                        and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                        and case when p_for_request then i.payment_request_id is distinct from p_own_id else i.payment_request_id is not null end)  -- mut:erp_one_bill
          or p_for_request and (
               exists (select 1 from public.procurement_erp_links l join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                        where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1)       -- mut:erp_one_linked
               or exists (select 1 from public.external_command_outbox o
                           where o.org_id = p_org and o.domain = 'procurement' and public.procurement_case_uuid(o.payload ->> 'procurementId') = p_procurement_id
                             and o.operation = 'create' and o.payload ->> 'erp_doc_kind' = 'purchase-invoice'
                             and o.state in ('pending', 'committing', 'committed', 'quarantined', 'held')
                             and o.pmo_record_id is distinct from p_own_id::text))));                                                   -- mut:erp_one_on_its_way
end $$;
revoke all on function public.payment_request_erp_one_bill_refusal(uuid, uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- Every live bill of the purchases with what the supplier receives for it (gross less withheld tax and back-charges) and what is still open, in one
-- read. Back-charges are in it because guard_payment_net_of_deduction (1186) never lets that part be paid. A Paid payment without a bill applies to
-- the oldest bills first. So does a payment document of the accounting system that is linked to the purchase and is not a copy of a PMO payment. A bill without an amount has nothing open. Currencies are never mixed, as in create_payment.
create function public.payment_list_open_amounts(p_org uuid, p_purchases uuid[])
 returns table (invoice_id uuid, procurement_id uuid, open_amount numeric, net_amount numeric)
  language sql stable set search_path = public, pg_temp as $$
  with bill as materialized (
    select i.id, i.procurement_id, i.invoice_date, i.currency,
           i.amount + case when i.tax_treatment = 'exclusive' then i.tax_amount else 0 end                                            -- mut:pl_open_gross
             - i.withheld_amount                                                                                                      -- mut:pl_open_withheld
             - i.deduction_amount as net                                                                                              -- mut:pl_open_deduction
      from public.procurement_invoices i
     where i.procurement_id = any (p_purchases) and i.org_id = p_org
       and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null),                                 -- mut:pl_open_live
  paid as materialized (
    select y.procurement_id, y.invoice_id, y.currency, sum(y.amount) as amount from (
      select y.procurement_id, y.invoice_id, y.currency, y.amount
        from public.payments y
       where y.procurement_id = any (p_purchases) and y.org_id = p_org and y.status = 'Paid'                                          -- mut:pl_open_paid_only
         and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null
      union all
      select l.procurement_id, null, coalesce(d.currency, p.currency), d.grand_total
        from public.procurement_erp_links l
        join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
        join public.procurements p on p.id = l.procurement_id
       where l.procurement_id = any (p_purchases) and l.org_id = p_org
         and d.erp_doctype = 'Payment Entry' and d.erp_docstatus = 1 and not d.pmo_owned) y                                           -- mut:pl_open_linked
     group by y.procurement_id, y.invoice_id, y.currency),
  own as (
    select b.*, greatest(b.net - coalesce(p.amount, 0), 0) as rest
      from bill b left join paid p on p.invoice_id = b.id and p.currency = b.currency),
  queue as (
    select o.*, coalesce(sum(o.rest) over (partition by o.procurement_id, o.currency order by o.invoice_date nulls last, o.id         -- mut:pl_open_fifo
                                           rows between unbounded preceding and 1 preceding), 0) as before
      from own o)
  select q.id, q.procurement_id, q.rest - least(q.rest, greatest(coalesce(u.amount, 0) - q.before, 0)), q.net                          -- mut:pl_open_unnamed
    from queue q left join paid u on u.invoice_id is null and u.procurement_id = q.procurement_id and u.currency = q.currency
$$;
revoke all on function public.payment_list_open_amounts(uuid, uuid[]) from public, anon, authenticated, service_role;
-- A signed-in person may run it: it has the rights of the caller, so it adds up only the bills and payments that this person reads.
grant execute on function public.payment_list_open_amounts(uuid, uuid[]) to authenticated;

-- The tax number of a supplier: the one that the company page keeps, or else the one that a connected system sent. Null without one.
create function public.payment_request_supplier_tax_number(p_company_id uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select coalesce((select nullif(btrim(t.tax_number), '') from public.company_tax_numbers t where t.company_id = p_company_id),
                  (select nullif(btrim(c.erp_tax_id), '') from public.companies c where c.id = p_company_id))
$$;
revoke all on function public.payment_request_supplier_tax_number(uuid) from public, anon, authenticated, service_role;
create function public.payment_request_supplier_has_tax_number(p_company_id uuid) returns boolean
  language sql stable set search_path = public, pg_temp as $$
  select public.payment_request_supplier_tax_number(p_company_id) is not null
$$;
revoke all on function public.payment_request_supplier_has_tax_number(uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_request_channels_shown(p_org uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return public.payment_channel_on(p_org);
end $$;

create or replace function public.payment_request_subcontract_capture_required(p_procurement_id uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return exists (select 1 from public.procurements p where p.id = p_procurement_id and p.is_subcontract)                                -- mut:capture_required
     and (exists (select 1 from public.purchase_order_revisions r where r.procurement_id = p_procurement_id)
          or exists (select 1 from public.purchase_order_lines l join public.purchase_orders o on o.id = l.po_id where o.procurement_id = p_procurement_id));
end $$;

create or replace function public.payment_request_may_cancel(p_request_id uuid, p_user uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r record; v_role text;
begin
  select x.org_id, x.requester_id, x.status into r from public.payment_requests x where x.id = p_request_id;
  select p.role::text into v_role from public.profiles p where p.id = p_user and p.org_id = r.org_id and not coalesce(public.is_light_role_key(p.built_in_role), false);
  if v_role is null or not public.is_active_member(p_user) then return false; end if;
  return coalesce((r.requester_id = p_user and r.status in ('draft', 'waiting', 'returned'))                                            -- mut:cancel_requester
               or (v_role in ('Finance', 'Admin') and not public.billing_officer_key_held(p_user)                                     -- mut:cancel_billing
                   and (r.status = 'returned' or r.status = 'waiting' and public.payment_request_off_reason(r.org_id) is not null)), false);  -- mut:cancel_finance
end $$;

-- ── who holds a step ───────────────────────────────────────────────────────────────────────────────
-- A purchase that still waits for approval is decided by its own approval route, so the holders are the persons of that route. On an approved
-- purchase the spending is already decided: the default approvers, the approvers for the amount, the recorded approver and the Project Manager.
-- An Operational Manager reads no overhead of another person, so that job role never holds an overhead step.
create or replace function public.payment_request_project_holders(p_request_id uuid) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r record; p record; v_route record; v_ids uuid[] := '{}'; v_net numeric;
begin
  select x.org_id, x.requester_id, x.procurement_id, x.amount, x.tax_treatment, x.tax_amount, x.currency into r from public.payment_requests x where x.id = p_request_id;
  select x.id, x.org_id, x.project_id, x.status, x.budget_category, x.currency, x.requested_by_id, x.approved_by_id into p from public.procurements x where x.id = r.procurement_id and x.org_id = r.org_id;
  if p.id is null then return '{}'; end if;
  if p.status in ('Draft', 'Requested') then
    select * into v_route from public.spend_approval_route(p.org_id, p.project_id, p.budget_category, public.procurement_request_amount(p.id), p.currency,
                                 p.requested_by_id, p_procurement => p.id);
    v_ids := coalesce(v_route.approver_ids, '{}');
    if v_route.route = 'flat' and cardinality(v_ids) = 0 then
      v_ids := array(select x.id from public.profiles x where x.org_id = p.org_id and x.role in ('Project Manager', 'Finance', 'Executive'));
    end if;
  else
    v_net := public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount);
    v_ids := coalesce(public.purchase_default_approver_ids(p.org_id, p.project_id, p.id, r.requester_id), '{}')
      || array(select a.profile_id from public.spend_approvers_for_amount(p.org_id, p.project_id, v_net, r.currency) a)
      || array_remove(array[p.approved_by_id, (select j.project_manager_id from public.projects j where j.id = p.project_id)], null);
  end if;
  v_ids := array(select x.id from public.profiles x
                  where x.id = any (v_ids) and x.org_id = r.org_id and x.id is distinct from r.requester_id and x.id is distinct from
                        case when p.status in ('Draft', 'Requested') then p.requested_by_id end                                         -- mut:holder_not_requester
                    and public.holds_spend_approval_authority(x.role) and public.payment_request_person_may_hold(x.id)                  -- mut:holder_active
                    and (p.project_id is not null or x.built_in_role is distinct from 'operational_manager')                            -- mut:holder_overhead
                  order by x.id);
  if cardinality(v_ids) = 0 and p.status in ('Draft', 'Requested') then
    v_ids := array(select x.id from public.profiles x where x.org_id = r.org_id and x.role = 'Admin' and x.id is distinct from r.requester_id
                      and x.id is distinct from p.requested_by_id and public.payment_request_person_may_hold(x.id) order by x.id);
  end if;
  return v_ids;
end $$;

-- ── required documents ─────────────────────────────────────────────────────────────────────────────
-- A draft follows the settings: rows that no longer apply go with their links, and their files stay with the request. A request that was sent
-- keeps its rows. It gains only the documents that its new kind or amount asks for and its old ones did not, and it loses a document without a file
-- whose minimum is above its amount.
create function public.payment_request_follow_documents(p_request_id uuid, p_old_kind text default null, p_old_amount numeric default null) returns void
  language plpgsql volatile set search_path = public, pg_temp as $$
declare r public.payment_requests;
begin
  select * into r from public.payment_requests x where x.id = p_request_id;
  if r.round = 0 then
    delete from public.payment_request_documents x where x.request_id = r.id and not exists (
      select 1 from public.payment_required_documents d where d.id = x.required_document_id and d.archived_at is null and d.kind = r.doc_kind
         and (d.min_amount is null or d.min_amount <= r.amount));
    update public.payment_request_documents x set name = d.name, note = d.note, tax_document = d.tax_document, sort = d.sort
      from public.payment_required_documents d where x.request_id = r.id and d.id = x.required_document_id;
  end if;
  delete from public.payment_request_documents x using public.payment_required_documents d
   where x.request_id = r.id and d.id = x.required_document_id and d.min_amount > r.amount                                              -- mut:document_leaves
     and not exists (select 1 from public.payment_request_document_files l where l.document_id = x.id and l.unlinked_at is null);       -- mut:document_with_file
  insert into public.payment_request_documents (org_id, request_id, required_document_id, name, note, tax_document, sort)
  select r.org_id, r.id, d.id, d.name, d.note, d.tax_document, d.sort from public.payment_required_documents d
   where d.org_id = r.org_id and d.archived_at is null and d.kind = r.doc_kind and (d.min_amount is null or d.min_amount <= r.amount)   -- mut:document_applies
     and (r.round = 0 or not (d.kind is not distinct from p_old_kind and (d.min_amount is null or d.min_amount <= p_old_amount)))      -- mut:document_frozen
  on conflict (request_id, required_document_id) do nothing;
end $$;
revoke all on function public.payment_request_follow_documents(uuid, text, numeric) from public, anon, authenticated, service_role;

-- The own request of the caller, locked, while its facts may change. Another person gets the answer of a missing id.
create function public.payment_request_own_open(p_request_id uuid) returns public.payment_requests
  language plpgsql volatile set search_path = public, pg_temp as $$
declare r public.payment_requests;
begin
  select * into r from public.payment_requests x
   where x.id = p_request_id and x.org_id = (select public.auth_org_id()) and x.requester_id = (select auth.uid()) for no key update;   -- mut:own_request
  if r.id is null then raise exception 'payment request not found' using errcode = 'P0002'; end if;
  if r.status not in ('draft', 'returned') then                                                                                         -- mut:own_state
    raise exception 'PR_BAD_STATE: the request is %', r.status using errcode = '23514', detail = jsonb_build_object('status', r.status)::text;
  end if;
  return r;
end $$;
revoke all on function public.payment_request_own_open(uuid) from public, anon, authenticated, service_role;

-- Project, supplier and currency of the purchase, written over those of the request. Raises PR_CURRENCY when the request states another currency.
create function public.payment_request_take_purchase_facts(r public.payment_requests, p public.procurements) returns public.payment_requests
  language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p.id is null or (r.purchase_made_by_request and p.status = 'Requested') then return r; end if;
  r.project_id := p.project_id;                                                                                                         -- mut:purchase_project
  if p.vendor_id is not null then r.supplier_id := p.vendor_id; r.new_supplier_name := null; end if;                                    -- mut:purchase_supplier
  r.currency := coalesce(r.currency, p.currency);
  if r.currency is distinct from p.currency then                                                                                        -- mut:purchase_currency
    raise exception 'PR_CURRENCY: the request and its purchase must have the same currency' using errcode = '23514',
      detail = jsonb_build_object('request', r.currency, 'purchase', p.currency)::text;
  end if;
  return r;
end $$;
revoke all on function public.payment_request_take_purchase_facts(public.payment_requests, public.procurements) from public, anon, authenticated, service_role;

-- The facts that a sent request holds. Raises PR_INCOMPLETE with the first one that is missing.
create function public.payment_request_assert_complete(r public.payment_requests) returns void
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_missing text;
begin
  v_missing := case when r.doc_kind is null then 'doc_kind' when not coalesce(r.amount > 0, false) then 'amount' when r.tax_treatment is null then 'tax_treatment'
                    when not public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount) > 0 then 'tax_amount'                  -- mut:send_net
                    -- The limit of the tax on a bill: a rate of 100 percent, on top of the amount or inside it.
                    when r.tax_amount > public.calculate_standalone_tax_amount(r.amount, r.tax_treatment, 100, 1, 1) then 'tax_amount'  -- mut:send_tax_limit
                    when r.currency is null then 'currency' when r.description is null then 'description'
                    when r.invoice_number is null and r.no_number_kind is null then 'no_number_kind'                                    -- mut:send_no_number
                    when r.invoice_number is null and r.invoice_date is null then 'invoice_date' end;
  if v_missing is not null then                                                                                                         -- mut:send_incomplete
    raise exception 'PR_INCOMPLETE: % is missing', v_missing using errcode = '23514', detail = jsonb_build_object('field', v_missing)::text;
  end if;
end $$;
revoke all on function public.payment_request_assert_complete(public.payment_requests) from public, anon, authenticated, service_role;

-- ── save ───────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_save_draft(p_fields jsonb, p_request_id uuid default null, p_client_request_id uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); o public.payment_requests; r public.payment_requests; p public.procurements;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if jsonb_typeof(p_fields) is distinct from 'object' or exists (select 1 from jsonb_object_keys(p_fields) k where k <> all (array[
       'project_id', 'procurement_id', 'supplier_id', 'new_supplier_name', 'doc_kind', 'invoice_number', 'no_number_kind', 'invoice_date', 'amount', 'tax_treatment',
       'tax_amount', 'currency', 'budget_category', 'payment_channel_id', 'description', 'wanted_payment_date', 'handling', 'handling_reason'])) then  -- mut:save_fields
    raise exception 'unknown payment request field' using errcode = '22023';
  end if;
  if p_request_id is not null then
    -- The duplicate check of a returned request locks its purchase. The purchase row comes before the request row.
    perform 1 from public.procurements x where x.org_id = v_org and x.id = (
      select case when p_fields ? 'procurement_id' then (p_fields ->> 'procurement_id')::uuid else q.procurement_id end
        from public.payment_requests q where q.id = p_request_id and q.org_id = v_org and q.requester_id = v_uid and q.status = 'returned') for update;
    o := public.payment_request_own_open(p_request_id);
  else
    select * into o from public.payment_requests x where x.org_id = v_org and x.client_request_id = p_client_request_id;
    if o.id is not null then                                                                                                            -- mut:save_retry
      if o.requester_id is distinct from v_uid then raise exception 'payment request not found' using errcode = 'P0002'; end if;
      return public.payment_request_draft_answer(o.id);
    end if;
    o.id := gen_random_uuid(); o.org_id := v_org; o.status := 'draft'; o.origin := 'native'; o.requester_id := v_uid; o.purchase_made_by_request := false;
    o.tax_amount := 0; o.handling := 'normal'; o.round := 0; o.client_request_id := p_client_request_id; o.created_at := now(); o.updated_at := now();
  end if;
  r := jsonb_populate_record(o, p_fields);
  r.new_supplier_name := nullif(btrim(r.new_supplier_name), ''); r.invoice_number := nullif(btrim(r.invoice_number), '');
  r.no_number_kind := nullif(btrim(r.no_number_kind), ''); r.description := nullif(btrim(r.description), '');
  r.handling_reason := nullif(btrim(r.handling_reason), ''); r.handling := coalesce(r.handling, 'normal'); r.tax_amount := coalesce(r.tax_amount, 0);
  if r.procurement_id is distinct from o.procurement_id then
    if o.purchase_made_by_request then                                                                                                  -- mut:save_own_purchase
      raise exception 'PR_BAD_STATE: this request made its own purchase' using errcode = '23514';
    end if;
    if r.procurement_id is not null and not exists (select 1 from public.procurements_masked m where m.id = r.procurement_id) then     -- mut:save_reads_purchase
      raise exception 'purchase not found' using errcode = 'P0002';
    end if;
  end if;
  if r.procurement_id is not null then
    select * into p from public.procurements x where x.id = r.procurement_id and x.org_id = v_org;
    if p_request_id is null and not p_fields ? 'budget_category' then r.budget_category := p.budget_category; end if;
    if p_request_id is null and not p_fields ? 'payment_channel_id' then r.payment_channel_id := p.payment_channel_id; end if;
    r := public.payment_request_take_purchase_facts(r, p);
  end if;
  if r.supplier_id is not null then r.new_supplier_name := null; end if;
  if r.currency is null and p_request_id is null then select x.default_currency into r.currency from public.organizations x where x.id = v_org; end if;
  if not public.payment_request_channels_shown(v_org) then r.payment_channel_id := null; end if;                                        -- mut:channels_off
  if r.supplier_id is not null and not exists (select 1 from public.companies c where c.id = r.supplier_id and c.org_id = v_org)
     or r.project_id is not null and not exists (select 1 from public.projects j where j.id = r.project_id and j.org_id = v_org)
     or r.payment_channel_id is distinct from o.payment_channel_id and r.payment_channel_id is not null
        and not exists (select 1 from public.org_payment_channels c where c.id = r.payment_channel_id and c.org_id = v_org) then        -- mut:save_refs
    raise exception 'supplier, project or payment channel not found' using errcode = 'P0002';
  end if;
  if o.status = 'returned' then                                                                                                         -- mut:save_returned
    perform public.payment_request_assert_complete(r);
    perform public.payment_request_assert_no_duplicate_invoice(v_org, r.supplier_id, r.new_supplier_name, r.invoice_number, r.procurement_id, 'request', r.id);
  end if;
  r.updated_at := clock_timestamp();
  if p_request_id is null then
    insert into public.payment_requests select r.* on conflict (org_id, client_request_id) do nothing;
    if not found then
      select * into o from public.payment_requests x where x.org_id = v_org and x.client_request_id = p_client_request_id and x.requester_id = v_uid;
      if o.id is null then raise exception 'payment request not found' using errcode = 'P0002'; end if;
      return public.payment_request_draft_answer(o.id);
    end if;
    insert into public.payment_request_readers (org_id, request_id, user_id, reason) values (v_org, r.id, v_uid, 'requester');
    perform public.payment_request_log(r.id, 'created');
  else
    update public.payment_requests x set project_id = r.project_id, procurement_id = r.procurement_id, supplier_id = r.supplier_id, new_supplier_name = r.new_supplier_name,
           doc_kind = r.doc_kind, invoice_number = r.invoice_number, no_number_kind = r.no_number_kind, invoice_date = r.invoice_date, amount = r.amount,
           tax_treatment = r.tax_treatment, tax_amount = r.tax_amount, currency = r.currency, budget_category = r.budget_category, payment_channel_id = r.payment_channel_id,
           description = r.description, wanted_payment_date = r.wanted_payment_date, handling = r.handling, handling_reason = r.handling_reason, updated_at = r.updated_at
     where x.id = r.id;
    -- The item lines name the items of one purchase.
    if r.procurement_id is distinct from o.procurement_id then
      delete from public.payment_request_match_lines m where m.request_id = r.id;                                                       -- mut:save_lines
    end if;
  end if;
  perform public.payment_request_follow_documents(r.id, o.doc_kind, o.amount);
  return public.payment_request_draft_answer(r.id);
end $$;

create function public.payment_request_draft_answer(p_request_id uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('id', r.id, 'status', r.status, 'updated_at', r.updated_at, 'documents', coalesce((
           select jsonb_agg(jsonb_build_object('id', d.id, 'required_document_id', d.required_document_id, 'name', d.name, 'note', d.note,
                              'tax_document', d.tax_document, 'sort', d.sort) order by d.sort, d.name, d.id)
             from public.payment_request_documents d where d.request_id = r.id), '[]'::jsonb))
    from public.payment_requests r where r.id = p_request_id
$$;
revoke all on function public.payment_request_draft_answer(uuid) from public, anon, authenticated, service_role;

-- ── files ──────────────────────────────────────────────────────────────────────────────────────────
-- A replacement takes the place of the older file in the named documents, or in all of its documents when none is named. So one file that serves
-- two documents can be replaced in one and stay in the other.
create or replace function public.payment_request_attach(p_request_id uuid, p_path text, p_name text, p_size bigint, p_mime text, p_document_ids uuid[] default '{}', p_replaces_file_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; v_object storage.objects; v_file uuid; v_docs uuid[] := coalesce(p_document_ids, '{}'); v_size bigint; v_limit bigint;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  r := public.payment_request_own_open(p_request_id);
  select * into v_object from storage.objects x where x.bucket_id = 'payment-request-files' and x.name = p_path and not x.is_delete_marker limit 1;
  if split_part(coalesce(p_path, ''), '/', 1) is distinct from r.org_id::text or public.payment_request_path_request(p_path) is distinct from r.id   -- mut:attach_path
     or v_object.id is null then                                                                                                        -- mut:attach_exists
    raise exception 'PR_FILE_PATH: the file is not in the folder of this request' using errcode = '23514';
  end if;
  v_size := coalesce((v_object.metadata ->> 'size')::bigint, p_size);
  select b.file_size_limit into v_limit from storage.buckets b where b.id = 'payment-request-files';
  if v_size is null or v_size <= 0 or v_size > v_limit then raise exception 'PR_FILE_SIZE: the file is too large' using errcode = '23514'; end if;   -- mut:attach_size
  if exists (select 1 from unnest(v_docs) x where not exists (select 1 from public.payment_request_documents d where d.id = x and d.request_id = r.id))   -- mut:attach_document
     or p_replaces_file_id is not null and not exists (select 1 from public.payment_request_files f where f.id = p_replaces_file_id and f.request_id = r.id) then
    raise exception 'document or file not found' using errcode = 'P0002';
  end if;
  select f.id into v_file from public.payment_request_files f where f.org_id = r.org_id and f.path = p_path;
  if v_file is null then
    insert into public.payment_request_files (org_id, request_id, path, name, size, mime, uploaded_by, replaces_file_id)
    values (r.org_id, r.id, p_path, p_name, v_size, p_mime, auth.uid(), p_replaces_file_id) returning id into v_file;
    perform public.payment_request_log(r.id, case when p_replaces_file_id is null then 'file_added' else 'file_replaced' end, null, jsonb_strip_nulls(jsonb_build_object('file_id', v_file, 'name', p_name, 'replaces_file_id', p_replaces_file_id)));
  end if;
  if p_replaces_file_id is not null and p_replaces_file_id <> v_file then
    if cardinality(v_docs) = 0 then
      v_docs := array(select l.document_id from public.payment_request_document_files l where l.file_id = p_replaces_file_id and l.unlinked_at is null);
    end if;
    update public.payment_request_document_files l set unlinked_at = now()
     where l.file_id = p_replaces_file_id and l.unlinked_at is null and l.document_id = any (v_docs);                                   -- mut:replace_named_only
  end if;
  insert into public.payment_request_document_files (org_id, document_id, file_id) select distinct r.org_id, x, v_file from unnest(v_docs) x
  on conflict (document_id, file_id) where unlinked_at is null do nothing;
  return v_file;
end $$;

create or replace function public.payment_request_detach_from_document(p_document_id uuid, p_file_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  r := public.payment_request_own_open((select d.request_id from public.payment_request_documents d where d.id = p_document_id));
  update public.payment_request_document_files l set unlinked_at = now() where l.document_id = p_document_id and l.file_id = p_file_id and l.unlinked_at is null;
  if not found then raise exception 'file link not found' using errcode = 'P0002'; end if;
  perform public.payment_request_log(r.id, 'file_unlinked', null, jsonb_build_object('file_id', p_file_id, 'document_id', p_document_id));
end $$;

-- ── the account of a bill without an order ─────────────────────────────────────────────────────────
-- While an ERP owns purchases, a request without an order becomes one bill there. Its line names no item, so it needs the expense account of the
-- budget category: the push account of budget_category_account_map, which the budget push uses too. The send and the bill facts (3268) ask here.
-- Null: the bill needs no account, because PMO makes it or the purchase has an item to bill.
create function public.payment_request_erp_account(r public.payment_requests) returns text
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_account text;
begin
  if not public.domain_externally_owned(r.org_id, 'procurement')                                                                        -- mut:erp_account_owned
     or (r.procurement_id is not null and not r.purchase_made_by_request)                                                               -- mut:erp_account_purchase
     or exists (select 1 from public.purchase_orders o where o.procurement_id = r.procurement_id)                                       -- mut:erp_account_order
     or exists (select 1 from public.procurement_erp_links l join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                 where l.procurement_id = r.procurement_id and d.erp_doctype = 'Purchase Order' and d.erp_docstatus = 1) then                -- mut:erp_account_link
    return null;
  end if;
  select m.erp_account into v_account from public.budget_category_account_map m
   where m.org_id = r.org_id and m.category = r.budget_category and m.is_push_target;                                                   -- mut:erp_account_push
  if v_account is null then
    raise exception 'PR_ERP_NO_ACCOUNT: the budget category % has no account in the connected system', coalesce(r.budget_category::text, '(none)') using errcode = '23514',
      detail = jsonb_strip_nulls(jsonb_build_object('category', r.budget_category))::text;
  end if;
  return v_account;
end $$;
revoke all on function public.payment_request_erp_account(public.payment_requests) from public, anon, authenticated, service_role;

-- ── send ───────────────────────────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_send(p_request_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); r public.payment_requests; p public.procurements; v_purchase uuid; v_reason text; v_missing text;
        v_net numeric; v_steps text[]; v_new uuid; v_replaced uuid; v_on_order boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  -- The purchase row first, then the request row.
  select x.procurement_id into v_purchase from public.payment_requests x where x.id = p_request_id and x.org_id = v_org and x.requester_id = v_uid;
  select * into p from public.procurements x where x.id = v_purchase for update;
  r := public.payment_request_own_open(p_request_id);
  if r.procurement_id is distinct from v_purchase then raise exception 'PR_BAD_STATE: the purchase of the request changed' using errcode = '23514'; end if;
  if r.procurement_id is not null and p.id is null then raise exception 'PR_PURCHASE_UNKNOWN: the purchase is missing' using errcode = '23514'; end if;
  r := public.payment_request_take_purchase_facts(r, p);

  perform public.payment_request_assert_complete(r);
  if r.supplier_id is null and r.new_supplier_name is null then raise exception 'PR_NEEDS_SUPPLIER: the request has no supplier' using errcode = '23514'; end if;
  if r.handling <> 'normal' and r.handling_reason is null then raise exception 'PR_REASON_REQUIRED: urgent and fast track need a reason' using errcode = '23514'; end if;  -- mut:send_reason
  if r.handling = 'fast_track' and (public.domain_externally_owned(v_org, 'procurement')
       or not coalesce((select s.fast_track_enabled from public.payment_request_settings s where s.org_id = v_org), false)) then       -- mut:send_fast_off
    raise exception 'PR_FAST_OFF: the fast track is off' using errcode = '23514';
  end if;

  v_on_order := p.id is not null and not (r.purchase_made_by_request and p.status = 'Requested');
  if v_on_order then
    v_reason := public.payment_request_purchase_state_refusal(p.id, 'Vendor Invoiced', v_org);                                          -- mut:send_state
    if v_reason is null and (p.status = 'Draft' or p.approved_by_id is null or p.approved_total_value is null) then v_reason := 'PR_GATE: awaiting_approval'; end if;  -- mut:send_approved
    if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
    if public.payment_request_subcontract_capture_required(p.id) then                                                                   -- mut:send_capture
      raise exception 'PR_SUBCONTRACT_CAPTURE: record this bill through subcontract capture' using errcode = '23514';
    end if;
  end if;

  perform public.payment_request_follow_documents(r.id, r.doc_kind, r.amount);
  select d.name into v_missing from public.payment_request_documents d
   where d.request_id = r.id and not exists (select 1 from public.payment_request_document_files l where l.document_id = d.id and l.unlinked_at is null)
   order by d.sort, d.name, d.id limit 1;
  if v_missing is not null then                                                                                                         -- mut:send_document
    raise exception 'PR_MISSING_DOCUMENT: %', v_missing using errcode = '23514', detail = jsonb_build_object('document', v_missing)::text;
  end if;

  if v_on_order then
    v_net := public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount);
    if not public.payment_request_live_bill_net(p.id) + v_net <= p.approved_total_value then                                            -- mut:send_above
      raise exception 'PR_ABOVE_APPROVED: the bills of the purchase would be above its approved amount' using errcode = '23514',
        detail = jsonb_build_object('procurement_id', p.id)::text;
    end if;
    v_reason := public.payment_request_erp_one_bill_refusal(v_org, p.id, r.id, true);                                                   -- mut:send_erp_one
    if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
  end if;
  perform public.payment_request_erp_account(r);                                                                                        -- mut:send_erp_account

  perform public.payment_request_assert_no_duplicate_invoice(v_org, r.supplier_id, r.new_supplier_name, r.invoice_number, r.procurement_id, 'request', r.id);  -- mut:send_duplicate

  -- From here to the exception: what PR_NO_APPROVER takes back.
  begin
  -- The purchase of a request that has none, or that changed while its own purchase still waited.
  if p.id is null or (r.purchase_made_by_request and p.status = 'Requested'
       and (p.total_value, p.project_id, p.vendor_id, p.budget_category, p.currency) is distinct from (r.amount, r.project_id, r.supplier_id, r.budget_category, r.currency)) then
    perform set_config('pmo.payment_request_internal', 'on', true);
    if p.id is not null then
      perform public.transition_procurement(p.id, 'Cancelled', null);
      v_replaced := p.id;
    end if;
    v_new := gen_random_uuid();
    insert into public.procurements (id, org_id, requested_by_id, title, project_id, vendor_id, budget_category, currency, payment_channel_id)
    values (v_new, v_org, v_uid, r.description, r.project_id, r.supplier_id, r.budget_category, r.currency, r.payment_channel_id);
    insert into public.procurement_items (org_id, procurement_id, name, quantity, rate) values (v_org, v_new, r.description, 1, r.amount);
    if public.domain_externally_owned(v_org, 'procurement') then                                                                        -- mut:send_erp_request
      -- The purchase requests of this organisation are documents of its ERP (0098), so this purchase takes its number and its state without one.
      update public.procurements set status = 'Requested', pr_number = public.next_procurement_doc_number(v_org, 'PR'), updated_at = now() where id = v_new;
      insert into public.procurement_status_events (procurement_id, org_id, from_status, to_status, actor_id) values (v_new, v_org, 'Draft', 'Requested', v_uid);
    else
      perform public.transition_procurement(v_new, 'Requested', null);                                                                  -- mut:send_purchase_approval
    end if;
    perform set_config('pmo.payment_request_internal', '', true);
    r.procurement_id := v_new; r.purchase_made_by_request := true;
  elsif r.purchase_made_by_request and p.vendor_id is null and r.supplier_id is not null then                                           -- mut:send_own_supplier
    perform set_config('pmo.payment_request_internal', 'on', true);
    update public.procurements x set vendor_id = r.supplier_id where x.id = p.id;
    perform set_config('pmo.payment_request_internal', '', true);
  end if;

  if r.number is null then r.number := public.payment_request_mint_number(v_org); end if;                                               -- mut:send_keeps_number
  update public.payment_requests x set status = 'waiting', number = r.number, round = x.round + 1, sent_at = coalesce(x.sent_at, now()), procurement_id = r.procurement_id,
         purchase_made_by_request = r.purchase_made_by_request, project_id = r.project_id, supplier_id = r.supplier_id, new_supplier_name = r.new_supplier_name,
         currency = r.currency, updated_at = clock_timestamp()
   where x.id = r.id returning * into r;
  -- The steps that wait keep their row with the holders of today. A check that the fast track replaced is due again when the request leaves that route.
  perform public.payment_request_recompute_holders(v_org, r.id);
  v_steps := public.payment_request_open_next(r.id, exists (select 1 from public.payment_request_current_steps(r.id) s
                                                             where s.step = 'fast_track' and s.round = r.round - 1));                   -- mut:send_left_fast
  select s.step into v_missing from public.payment_request_steps s where s.request_id = r.id and s.status = 'waiting' and cardinality(s.holder_ids) = 0 order by s.step limit 1;
  if v_missing is not null then                                                                                                         -- mut:no_approver
    raise exception 'PR_NO_APPROVER' using errcode = 'PRNOA';
  end if;
  exception when sqlstate 'PRNOA' then
    perform public.payment_request_notify_stuck(r.id);                                                                                  -- mut:stuck_notice
    perform set_config('response.status', '400', true);
    return jsonb_build_object('code', '23514', 'message', 'PR_NO_APPROVER: no other person can decide the step ' || v_missing,
                              'details', jsonb_build_object('step', v_missing)::text, 'hint', null);
  end;
  perform public.payment_request_refresh_readers(r.id);
  perform public.payment_request_log(r.id, case when r.round = 1 then 'sent' else 'sent_again' end, null, jsonb_strip_nulls(jsonb_build_object('round', r.round, 'steps', to_jsonb(v_steps), 'handling', r.handling,
    'handling_reason', r.handling_reason, 'replaced_procurement_id', v_replaced)));
  return jsonb_build_object('id', r.id, 'number', r.number, 'status', r.status, 'round', r.round, 'procurement_id', r.procurement_id);
end $$;

-- ── cancel ─────────────────────────────────────────────────────────────────────────────────────────
-- Cancels the purchase that this request made when nothing is recorded on it, no other open request is on it and the caller may cancel it. Otherwise the
-- purchase stays and the answer is false. payment_request_cancel and payment_request_link_order (3241) ask it. The caller holds the lock of the purchase.
create function public.payment_request_cancel_unused_purchase(p_procurement_id uuid, p_request_id uuid) returns boolean
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_cancelled boolean := false;
begin
  if exists (select 1 from public.procurements p where p.id = p_procurement_id and p.status not in ('Rejected', 'Cancelled') and p.po_number is null)
     and not exists (select 1 from public.purchase_orders x where x.procurement_id = p_procurement_id) and not exists (select 1 from public.procurement_receipts x where x.procurement_id = p_procurement_id)
     and not exists (select 1 from public.procurement_invoices x where x.procurement_id = p_procurement_id) and not exists (select 1 from public.payments x where x.procurement_id = p_procurement_id)
     and not exists (select 1 from public.procurement_erp_links x where x.procurement_id = p_procurement_id)                            -- mut:cancel_used_purchase
     and not exists (select 1 from public.payment_requests x where x.procurement_id = p_procurement_id and x.id <> p_request_id
                        and x.status in ('waiting', 'returned', 'approved')) then                                                       -- mut:cancel_other_request
    begin
      perform set_config('pmo.payment_request_internal', 'on', true);
      perform public.transition_procurement(p_procurement_id, 'Cancelled', null);
      v_cancelled := true;
    exception when insufficient_privilege or raise_exception or check_violation then null;   -- the caller may not cancel this purchase: it stays
    end;
    perform set_config('pmo.payment_request_internal', '', true);
  end if;
  return v_cancelled;
end $$;
revoke all on function public.payment_request_cancel_unused_purchase(uuid, uuid) from public, anon, authenticated, service_role;

-- It works while the organisation is paused, so it does not call payment_request_require_on.
create or replace function public.payment_request_cancel(p_request_id uuid, p_reason text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); r public.payment_requests; p public.procurements; v_purchase uuid; v_result text := 'none'; v_id uuid;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  select x.procurement_id into v_purchase from public.payment_requests x where x.id = p_request_id and x.org_id = v_org;
  select * into p from public.procurements x where x.id = v_purchase for update;
  select * into r from public.payment_requests x where x.id = p_request_id and x.id in (select public.payment_request_readable(p_request_id)) for no key update;  -- mut:cancel_reads
  if r.id is null then raise exception 'payment request not found' using errcode = 'P0002'; end if;
  if r.status not in ('draft', 'waiting', 'returned') or r.procurement_id is distinct from v_purchase then                              -- mut:cancel_state
    raise exception 'PR_BAD_STATE: the request is %', r.status using errcode = '23514', detail = jsonb_build_object('status', r.status)::text;
  end if;
  if not public.payment_request_may_cancel(r.id, auth.uid()) then raise exception 'not authorized' using errcode = '42501'; end if;     -- mut:cancel_who
  if r.purchase_made_by_request and p.id is not null then
    v_result := case when public.payment_request_cancel_unused_purchase(p.id, r.id) then 'cancelled' else 'kept' end;
  end if;
  update public.payment_request_steps x set status = 'cancelled' where x.request_id = r.id and x.status = 'waiting';                    -- mut:cancel_steps
  update public.payment_requests x set status = 'cancelled', updated_at = clock_timestamp() where x.id = r.id;
  perform public.payment_request_log(r.id, 'cancelled', nullif(btrim(p_reason), ''), jsonb_build_object('purchase', v_result));
  if v_result = 'kept' and p.status not in ('Rejected', 'Cancelled') then
    foreach v_id in array public.payment_request_project_holders(r.id) loop
      perform public.notify_workflow_user(v_org, v_id, 'A cancelled payment request left its purchase open', p.title, 'info', 'procurement_case', p.id, p.title);
    end loop;
  end if;
  return jsonb_build_object('id', r.id, 'status', 'cancelled', 'purchase', v_result);
end $$;

-- ── reads ──────────────────────────────────────────────────────────────────────────────────────────
-- The open steps of the requests, each with the people who may take it now. stuck: nobody may take one of them.
create function public.payment_request_waiting(p_ids uuid[]) returns table (request_id uuid, waiting jsonb, stuck boolean)
  language sql stable set search_path = public, pg_temp as $$
  with s as materialized (
    select x.request_id, x.step, x.opened_at, x.holder_ids from public.payment_request_steps x where x.request_id = any (p_ids) and x.status = 'waiting'),
  h as materialized (
    select p.id, p.full_name from public.profiles p where p.id in (select i from s cross join unnest(s.holder_ids) i) and public.payment_request_person_may_hold(p.id)),   -- mut:detail_stuck
  o as (
    select s.request_id, s.step, s.opened_at, coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'name', h.full_name) order by h.full_name, h.id)
                                                          from h where h.id = any (s.holder_ids)), '[]'::jsonb) as holders from s)
  select o.request_id, jsonb_agg(jsonb_build_object('step', o.step, 'opened_at', o.opened_at, 'holders', o.holders) order by o.opened_at, o.step), bool_or(o.holders = '[]'::jsonb)
    from o group by o.request_id
$$;
revoke all on function public.payment_request_waiting(uuid[]) from public, anon, authenticated, service_role;

-- The priority of a request: 0 urgent, 1 fast track, 2 every other one. Only a request that waits has a priority. The request list and the Approvals
-- (my_waiting_decisions, 3244) both order by it, and then from the oldest.
create function public.payment_request_rank(p_status text, p_handling text) returns integer
  language sql immutable set search_path = public, pg_temp as $$
  select case when p_status = 'waiting' and p_handling = 'urgent' then 0 when p_status = 'waiting' and p_handling = 'fast_track' then 1 else 2 end   -- mut:rank
$$;
revoke all on function public.payment_request_rank(text, text) from public, anon, authenticated, service_role;

-- p_filter is PaymentRequestListFilter, and procurement_id. search reads the number, the description, the invoice number and the names of the supplier,
-- the project and the requester. The order is payment_request_rank, then the oldest. The cursor is the last row of the page with the rank it had there,
-- so the next page starts at that place also when the request is decided in between. The counts cover everything the caller may read.
-- total is what the supplier asks for: the net amount and its tax.
create or replace function public.payment_requests_list(p_filter jsonb default '{}', p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); v_group text := coalesce(p_filter ->> 'group', 'all'); v_limit integer := coalesce(p_limit, 200);
        v_project uuid := (p_filter ->> 'project_id')::uuid; v_purchase uuid := (p_filter ->> 'procurement_id')::uuid; v_supplier uuid := (p_filter ->> 'supplier_id')::uuid;
        v_requester uuid := (p_filter ->> 'requester_id')::uuid; v_handling text := p_filter ->> 'handling'; v_status text := p_filter ->> 'status';
        v_find text := nullif(lower(btrim(p_filter ->> 'search')), ''); v_out jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if v_limit not between 1 and 1000 or not p_cursor ?& array['rank', 'at', 'id'] or v_group not in ('all', 'mine', 'waiting_for_me', 'returned', 'done')
     or exists (select 1 from jsonb_object_keys(coalesce(p_filter, '{}'::jsonb)) k
                 where k not in ('group', 'search', 'project_id', 'procurement_id', 'supplier_id', 'requester_id', 'handling', 'status')) then
    raise exception 'unknown filter or limit' using errcode = '22023';
  end if;
  with w as materialized (
    select s.request_id, bool_or(v_uid = any (s.holder_ids)) as me from public.payment_request_steps s where s.org_id = v_org and s.status = 'waiting' group by s.request_id
  ), a as materialized (
    select r.id, r.requester_id, r.status, r.handling, r.project_id, r.procurement_id, r.supplier_id, public.payment_request_rank(r.status, r.handling) as rank,   -- mut:list_rank
           coalesce(r.sent_at, r.created_at) as at, r.status = 'waiting' and coalesce(w.me, false) as waiting_for_me
      from public.payment_requests r left join w on w.request_id = r.id
     where r.org_id = v_org and r.id in (select public.payment_request_readable())                                                      -- mut:list_readers
  ), page as materialized (
    select a.* from a
     where case v_group when 'mine' then a.requester_id = v_uid when 'waiting_for_me' then a.waiting_for_me when 'returned' then a.status = 'returned'
                        when 'done' then a.status in ('approved', 'rejected', 'cancelled', 'imported') else true end
       and (v_project is null or a.project_id = v_project) and (v_purchase is null or a.procurement_id = v_purchase) and (v_supplier is null or a.supplier_id = v_supplier)
       and (v_requester is null or a.requester_id = v_requester) and (v_handling is null or a.handling = v_handling) and (v_status is null or a.status = v_status)
       and (v_find is null or exists (                                                                                                  -- mut:list_search
             select 1 from public.payment_requests r left join public.companies c on c.id = r.supplier_id left join public.projects j on j.id = r.project_id
               left join public.profiles q on q.id = r.requester_id
              where r.id = a.id and position(v_find in lower(concat_ws(' ', r.number, r.description, r.invoice_number, coalesce(c.name, r.new_supplier_name, r.imported_supplier_name),
                                                                       j.name, coalesce(q.full_name, r.imported_requester_name)))) > 0))
       and (p_cursor is null or (a.rank, a.at, a.id) > ((p_cursor ->> 'rank')::int, (p_cursor ->> 'at')::timestamptz, (p_cursor ->> 'id')::uuid))   -- mut:list_cursor
     order by a.rank, a.at, a.id limit v_limit + 1
  ), shown as materialized (select * from page order by rank, at, id limit v_limit),
  step as materialized (select x.* from public.payment_request_waiting(array(select s.id from shown s)) x),
  bill as materialized (
    select o.* from public.payment_list_open_amounts(v_org, array(select distinct r.procurement_id from shown s join public.payment_requests r on r.id = s.id where r.bill_id is not null)) o)
  select jsonb_build_object(
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'number', r.number, 'status', r.status, 'origin', r.origin, 'handling', r.handling,
        'description', r.description, 'doc_kind', r.doc_kind, 'invoice_number', r.invoice_number, 'supplier_id', r.supplier_id,
        'supplier_name', coalesce(c.name, r.new_supplier_name, r.imported_supplier_name), 'project_id', r.project_id, 'project_name', j.name, 'procurement_id', r.procurement_id,
        'requester_id', r.requester_id, 'requester_name', coalesce(q.full_name, r.imported_requester_name),
        'total', case when r.id in (select public.payment_request_priced())                                                            -- mut:list_prices
                   then public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount) + r.tax_amount end, 'currency', r.currency,  -- mut:list_total
        'sent_at', r.sent_at, 'created_at', r.created_at, 'wanted_payment_date', r.wanted_payment_date,
        'waiting', coalesce(x.waiting, '[]'::jsonb), 'stuck', r.status = 'waiting' and coalesce(x.stuck, false),
        'payment_state', case when b.open_amount <= 0 then 'paid' when b.open_amount < b.net_amount then 'part_paid' when b.open_amount is not null then 'unpaid' end)   -- mut:list_paid
        order by s.rank, s.at, s.id)
      from shown s join public.payment_requests r on r.id = s.id left join step x on x.request_id = s.id left join public.profiles q on q.id = r.requester_id
      left join public.projects j on j.id = r.project_id left join public.companies c on c.id = r.supplier_id left join bill b on b.invoice_id = r.bill_id), '[]'::jsonb),
    'counts', (select jsonb_build_object('all', count(*), 'mine', count(*) filter (where a.requester_id = v_uid), 'waiting_for_me', count(*) filter (where a.waiting_for_me),
        'returned', count(*) filter (where a.status = 'returned'), 'done', count(*) filter (where a.status in ('approved', 'rejected', 'cancelled', 'imported'))) from a),
    'next_cursor', case when (select count(*) from page) > v_limit then
        (select jsonb_build_object('rank', s.rank, 'at', s.at, 'id', s.id) from shown s order by s.rank desc, s.at desc, s.id desc limit 1) end)
    into v_out;
  return v_out || jsonb_build_object('paused', public.payment_request_off_reason(v_org) is not null);
end $$;

-- The keys of PaymentRequestDetail that belong to the second story: nobody decides a step yet.
create function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('match_lines', '[]'::jsonb, 'received_items', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null,
    'bill_push', null, 'tax_choice', null, 'received_value_missing', false, 'seen', '{}'::jsonb,
    'may', jsonb_build_object('decide_step_id', null, 'fast_track_blocked', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))
$$;
revoke all on function public.payment_request_detail_checks(uuid, boolean) from public, anon, authenticated, service_role;

-- The accounting references of a request, its bill and its payments: nothing is stored yet. 3258 restates this function.
create function public.payment_request_references(p_request_id uuid) returns jsonb
  language sql stable set search_path = public, pg_temp as $$
  select jsonb_build_object('request', null, 'bill', null, 'payments', '[]'::jsonb, 'events', '[]'::jsonb)
$$;
revoke all on function public.payment_request_references(uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_request_detail(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; w record; v_uid uuid := auth.uid(); v_paused boolean; v_priced boolean; v_checks jsonb; v_paid numeric; v_code text; v_title text; v_channel text; v_reads boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  select x.* into r from public.payment_requests x where x.id in (select public.payment_request_readable(p_request_id));                -- mut:detail_reader
  if r.id is null then raise exception 'payment request not found' using errcode = 'P0002'; end if;
  v_paused := public.payment_request_off_reason(r.org_id) is not null;
  v_priced := exists (select 1 from public.payment_request_priced(r.id));                                                               -- mut:detail_prices
  v_checks := public.payment_request_detail_checks(r.id, v_paused);
  select * into w from public.payment_request_waiting(array[r.id]);
  if r.payment_channel_id is not null then select c.name into v_channel from public.org_payment_channels c where c.id = r.payment_channel_id; end if;
  select p.code, p.title, coalesce(p.requested_by_id = v_uid or p.project_id is not null and public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance'), false)
    into v_code, v_title, v_reads from public.procurements p where p.id = r.procurement_id and p.org_id = r.org_id;
  if not v_reads then   -- a purchase that not every reader of the request may open: the view decides
    select m.code, m.title into v_code, v_title from public.procurements_masked m where m.id = r.procurement_id;                        -- mut:detail_purchase
  end if;
  if not v_priced then
    r.amount := null; r.tax_amount := null;
  elsif r.bill_id is null then
    v_paid := 0;   -- only a bill is paid
  else
    select coalesce(max(o.net_amount - o.open_amount), 0) into v_paid from public.payment_list_open_amounts(r.org_id, array[r.procurement_id]) o where o.invoice_id = r.bill_id;
  end if;
  return jsonb_build_object(
    'request', to_jsonb(r) || jsonb_build_object(
      'requester_name', coalesce((select p.full_name from public.profiles p where p.id = r.requester_id), r.imported_requester_name),
      'project_name', (select p.name from public.projects p where p.id = r.project_id),
      'supplier_name', coalesce((select c.name from public.companies c where c.id = r.supplier_id), r.new_supplier_name, r.imported_supplier_name),
      'supplier_has_tax_number', case when r.supplier_id is not null then public.payment_request_supplier_has_tax_number(r.supplier_id) end,
      -- The number follows the read rule of company_tax_numbers (2788). Everyone else learns only that there is one.
      'supplier_tax_number', case when public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.org_feature_enabled(r.org_id, 'crm')   -- mut:detail_tax_number
                                  then public.payment_request_supplier_tax_number(r.supplier_id) end,
      'payment_channel_name', v_channel,
      'procurement_code', v_code, 'procurement_title', v_title),
    'steps', coalesce((select jsonb_agg(to_jsonb(s) || jsonb_build_object('decided_by_name', (select p.full_name from public.profiles p where p.id = s.decided_by), 'seen', v_checks -> 'seen' -> s.id::text)
                         || case when v_priced then '{}'::jsonb else '{"tax_amount": null, "facts_hash": null}'::jsonb end order by s.round, s.opened_at, s.step)
                         from public.payment_request_steps s where s.request_id = r.id), '[]'::jsonb),
    'documents', coalesce((select jsonb_agg(to_jsonb(d) || jsonb_build_object('file_ids', coalesce((select jsonb_agg(l.file_id order by l.linked_at, l.id)
                               from public.payment_request_document_files l where l.document_id = d.id and l.unlinked_at is null), '[]'::jsonb)) order by d.sort, d.name, d.id)
                             from public.payment_request_documents d where d.request_id = r.id), '[]'::jsonb),
    'files', coalesce((select jsonb_agg(to_jsonb(f) || jsonb_build_object('uploaded_by_name', (select p.full_name from public.profiles p where p.id = f.uploaded_by)) order by f.uploaded_at, f.id)
                         from public.payment_request_files f where f.request_id = r.id), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('actor_name', (select p.full_name from public.profiles p where p.id = e.actor_id))
                          || case when v_priced then '{}'::jsonb else jsonb_build_object('data', e.data || coalesce((
                               select jsonb_object_agg(k, null) from unnest(array['amount', 'tax_amount', 'withheld_amount', 'lines']) k where e.data ? k), '{}'::jsonb)) end order by e.at, e.id)   -- mut:detail_event_prices
                          from public.payment_request_events e where e.request_id = r.id), '[]'::jsonb),
    'references', public.payment_request_references(r.id),
    'holders', coalesce(w.waiting, '[]'::jsonb),
    'match_lines', v_checks -> 'match_lines', 'received_items', v_checks -> 'received_items', 'similar_bills', v_checks -> 'similar_bills', 'order_comparison', v_checks -> 'order_comparison',
    'bill_push', v_checks -> 'bill_push', 'tax_choice', v_checks -> 'tax_choice', 'received_value_missing', v_checks -> 'received_value_missing',
    'paid_amount', v_paid, 'paused', v_paused, 'stuck', r.status = 'waiting' and coalesce(w.stuck, false),
    'may', (v_checks -> 'may') || jsonb_build_object(
      'edit', r.requester_id is not distinct from v_uid and r.status in ('draft', 'returned') and not v_paused,
      'send', r.requester_id is not distinct from v_uid and r.status in ('draft', 'returned') and not v_paused,
      'cancel', public.payment_request_may_cancel(r.id, v_uid),
      'set_reference', r.number is not null and not v_paused and coalesce(public.auth_role() in ('Finance', 'Admin'), false)));
end $$;

create or replace function public.payment_request_context(p_procurement_id uuid default null, p_project_id uuid default null, p_doc_kind text default null, p_amount numeric default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_purchase jsonb;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if p_procurement_id is not null then
    select jsonb_build_object('id', m.id, 'code', m.code, 'title', m.title, 'status', m.status, 'project_id', m.project_id,
             'project_name', j.name, 'supplier_id', m.vendor_id, 'supplier_name', c.name, 'currency', m.currency, 'budget_category', m.budget_category,
             'payment_channel_id', case when public.payment_request_channels_shown(v_org) then p.payment_channel_id end, 'approved_total', m.approved_total_value,
             'billed_total', case when public.actor_may_see_prices_now() then public.payment_request_live_bill_net(m.id) end)          -- mut:context_prices
      into v_purchase
      from public.procurements_masked m join public.procurements p on p.id = m.id left join public.projects j on j.id = m.project_id left join public.companies c on c.id = m.vendor_id
     where m.id = p_procurement_id;                                                                                                     -- mut:context_reads
    if v_purchase is null then raise exception 'purchase not found' using errcode = 'P0002'; end if;
  end if;
  if p_project_id is not null and not exists (select 1 from public.projects j where j.id = p_project_id and j.org_id = v_org) then
    raise exception 'project not found' using errcode = 'P0002';
  end if;
  return jsonb_build_object(
    'purchase', v_purchase,
    'required_documents', coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'name', d.name, 'min_amount', d.min_amount, 'note', d.note,
                                      'tax_document', d.tax_document, 'sort', d.sort) order by d.kind, d.sort, d.name, d.id)
                                      from public.payment_required_documents d where d.org_id = v_org and d.archived_at is null
                                       and (p_doc_kind is null or d.kind = p_doc_kind) and (p_amount is null or d.min_amount is null or d.min_amount <= p_amount)), '[]'::jsonb),
    'channels', case when public.payment_request_channels_shown(v_org) then coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by lower(c.name), c.id)
                                      from public.org_payment_channels c where c.org_id = v_org and c.archived_at is null), '[]'::jsonb) end,
    'fast_track_enabled', not public.domain_externally_owned(v_org, 'procurement')
                          and coalesce((select s.fast_track_enabled from public.payment_request_settings s where s.org_id = v_org), false),
    'subcontract_capture_required', public.payment_request_subcontract_capture_required(p_procurement_id),
    'default_currency', (select o.default_currency from public.organizations o where o.id = v_org),
    'paused', public.payment_request_off_reason(v_org) is not null);
end $$;
