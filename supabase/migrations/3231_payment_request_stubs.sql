-- Payment requests, first story: the shared helpers, and the signature, the answer and the refusals of every function (stubs).
--
-- REAL HERE. Internal: no role may call them, they run inside the functions of this epic.
--   payment_request_off_reason             why an organisation may not write requests now, or null
--   payment_request_erp_reason             the part of it that does not read the switch: a connected system owns purchases
--   payment_request_require_on             raises that reason; every write function starts with it
--   payment_request_person_may_hold        who may hold the documents check, the tax check and the Finance approval
--   payment_request_refuse_billing_officer refuses a caller whose job role runs billing steps only
--   payment_request_duplicate_blocks       the table of rules for one supplier invoice that is entered twice
--   payment_request_purchase_state_refusal the rule on the state of the purchase, the same for every caller
--
-- STUBS. Each one refuses with PR_NOT_BUILT. The part that builds a function restates it with create or replace, keeps the signature, the grants
-- and the three guard calls, and carries this line:
--   -- drops: <signature> | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
--
-- Rules for every function of the epic (3231, 3239, 3249, 3257, 3262, 3267):
--   A client function calls assert_not_light(), assert_is_active_member() and assert_feature_on(org, 'procurement'). A write function then calls
--   payment_request_require_on(). Reads do not, so history stays readable. The notes name each write function that does not.
--   A record of another organisation, or one that the caller may not read, answers as a missing id: P0002.
--   A refusal is 'CODE: sentence'. Its values go in details as a JSON object of strings, because the app reads values from there and never from
--   the sentence. PR_GATE is the exception: its text is the name of the gate, as payment_request_purchase_state_refusal returns it.
--   errcode: 42501 for who may do it (PR_SELF, PR_NOT_HOLDER, PR_PAYER_REQUESTER, PR_PAYER_APPROVER, PR_LIST_DECIDER), P0001 for PR_OFF,
--   PR_ERP_OWNED and PR_NOT_READY, 0A000 for PR_NOT_BUILT, 23514 for every other code.
--   Locks: the purchase row first, then the request row.
-- The same shapes are TypeScript types in pmo-portal/src/lib/paymentRequests/contract.ts.
-- Test: supabase/tests/3230_payment_request_contract.test.sql. Rollback: rollback/3231_payment_request_stubs_down.sql.

-- ── payment_request_off_reason ─────────────────────────────────────────────────────────────────────
-- A connected system owns purchases and its kind is not released. The switch is not read here, so a step that finishes earlier work can ask only this.
create function public.payment_request_erp_reason(p_org uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when public.domain_externally_owned(p_org, 'procurement')
     and exists (select 1 from public.external_domain_ownership x
                   left join public.payment_request_erp_release r on r.kind = x.external_tier
                  where x.org_id = p_org and x.domain = 'procurement' and not coalesce(r.ready, false)) then                          -- mut:pr_erp
      'PR_ERP_OWNED: a connected system owns purchases in this organisation'
  end
$$;
revoke all on function public.payment_request_erp_reason(uuid) from public, anon, authenticated, service_role;

-- Returns PR_OFF when the switch is off or the organisation is unknown, PR_ERP_OWNED when an ERP owns purchases and its kind is not released, else
-- null. A kind without a release row is not released. With more than one owner each of them must be released.
create function public.payment_request_off_reason(p_org uuid) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select case
    when not coalesce((select o.payment_requests_enabled from public.organizations o where o.id = p_org), false) then                  -- mut:pr_off
      'PR_OFF: payment requests are not on in this organisation'
    else public.payment_request_erp_reason(p_org)
  end
$$;
revoke all on function public.payment_request_off_reason(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_require_on ─────────────────────────────────────────────────────────────────────
-- Reads the caller's own organisation at call time, so an organisation that becomes ERP-owned later is refused at once.
create function public.payment_request_require_on() returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_reason text := public.payment_request_off_reason((select public.auth_org_id()));
begin
  if v_reason is not null then raise exception '%', v_reason using errcode = 'P0001'; end if;
end $$;
revoke all on function public.payment_request_require_on() from public, anon, authenticated, service_role;

-- ── payment_request_person_may_hold ────────────────────────────────────────────────────────────────
-- True for an active member with a full account whose access level is Admin, Executive, Project Manager or Finance. A job role alone gives
-- nothing. A Billing Officer runs billing steps only (2895), so that job role holds no step. A signed-in caller gets false for a person of another organisation.
create function public.payment_request_person_may_hold(p_user uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(public.is_active_member(p_user), false) and exists (                                                               -- mut:pr_hold_active
    select 1 from public.profiles p
     where p.id = p_user
       and p.org_id = coalesce((select public.auth_org_id()), p.org_id)                                                              -- mut:pr_hold_org
       and p.role in ('Admin', 'Executive', 'Project Manager', 'Finance')                                                            -- mut:pr_hold_role
       and not coalesce(public.is_light_role_key(p.built_in_role), false)                                                            -- mut:pr_hold_light
       and not public.billing_officer_key_held(p.id))                                                                                -- mut:pr_hold_billing
$$;
revoke all on function public.payment_request_person_may_hold(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_refuse_billing_officer ─────────────────────────────────────────────────────────
-- The job role runs billing steps only. Its access level is Finance, so each step of Finance outside billing calls this after its role check. p_step
-- ends the sentence 'Finance ...'. The text and the detail are those of refuse_billing_officer() (2895), which the app already words.
create function public.payment_request_refuse_billing_officer(p_step text) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if public.billing_officer_key_held((select auth.uid())) then                                                                        -- mut:pr_billing_refused
    raise exception 'the Billing Officer runs billing steps; Finance %', p_step using errcode = '42501', detail = 'billing-officer-steps-only';
  end if;
end $$;
revoke all on function public.payment_request_refuse_billing_officer(text) from public, anon, authenticated, service_role;

-- ── payment_request_duplicate_blocks ───────────────────────────────────────────────────────────────
-- The one place for the rule on a supplier invoice that is entered twice. p_match_kind is request or bill (a bill that is not voided and not
-- cancelled in the ERP). p_match_state is the status of the matching request, and live for a bill. p_route is request (a request is sent) or
-- direct_bill (a bill is recorded without a request). Returns:
--   block        refuse the new entry
--   ignore       go on
--   allow_event  go on, and write an event on the matching request
-- Any other input blocks: a missing answer is never a pass.
create function public.payment_request_duplicate_blocks(p_match_kind text, p_match_state text, p_route text, p_same_purchase boolean) returns text
  language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_match_kind = 'request' and p_match_state in ('draft', 'rejected', 'cancelled') and p_route = 'request' then 'ignore'
    when p_match_kind = 'request' and p_match_state in ('draft', 'rejected', 'cancelled') and p_route = 'direct_bill' then 'allow_event'
    when p_match_kind = 'request' and p_match_state in ('waiting', 'returned') then 'block'
    when p_match_kind = 'bill' and p_same_purchase then 'block'
    when p_match_kind = 'bill' and not p_same_purchase then 'block'
    else 'block'
  end
$$;
revoke all on function public.payment_request_duplicate_blocks(text, text, text, boolean) from public, anon, authenticated, service_role;

-- ── payment_request_purchase_state_refusal ─────────────────────────────────────────────────────────
-- Whether the purchase may take this step (Vendor Invoiced: a bill, Paid: a payment). p_org is the organisation of the request or the list.
-- Send, decide, make bill, link order and record payment call it and raise what it returns with errcode 23514. Null means every line passed.
-- It reads the purchase as its owner and does not use procurement_gate_violation, which answers null to a caller who may not read the purchase.
-- procurement_gate answers false to a signed-in caller of another organisation or without an active membership. Such a caller is refused here
-- first, so a gate that was not read is never a gate that is off.
create function public.payment_request_purchase_state_refusal(p_procurement_id uuid, p_step public.procurement_status, p_org uuid) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v public.procurements;
begin
  select * into v from public.procurements p where p.id = p_procurement_id and p.org_id = p_org;                                      -- mut:pr_state_org
  if v.id is null or v.status is null or p_step is null
     or ((select auth.uid()) is not null
         and (p_org is distinct from (select public.auth_org_id()) or not coalesce((select public.is_active_member()), false))) then  -- mut:pr_state_caller
    return 'PR_PURCHASE_UNKNOWN: the purchase is missing or its state cannot be read';
  end if;
  if v.status in ('Rejected', 'Cancelled') then return 'PR_GATE: purchase_closed'; end if;                                            -- mut:pr_state_closed
  if p_step in ('Vendor Invoiced', 'Paid') and v.status = 'Requested' then return 'PR_GATE: awaiting_approval'; end if;               -- mut:pr_state_requested
  if p_step = 'Vendor Invoiced' then
    if public.procurement_gate(p_org, 'approval_before_order') and v.approved_by_id is null then                                      -- mut:pr_state_order
      return 'PR_GATE: gate_approval_before_order';
    end if;
    if public.procurement_gate(p_org, 'request_before_order') and v.pr_number is null
       and not exists (select 1 from public.purchase_requests r where r.procurement_id = v.id) then                                   -- mut:pr_state_request
      return 'PR_GATE: gate_request_before_order';
    end if;
    if public.procurement_gate(p_org, 'receipt_before_invoice')
       and not exists (select 1 from public.procurement_receipts r where r.procurement_id = v.id)
       and not exists (select 1 from public.procurement_erp_links l
                         join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                        where l.procurement_id = v.id and d.erp_doctype = 'Purchase Receipt' and d.erp_docstatus = 1) then             -- mut:pr_state_receipt
      return 'PR_GATE: gate_receipt_before_invoice';
    end if;
  end if;
  if p_step = 'Paid' and public.procurement_gate(p_org, 'approval_before_payment') and v.approved_by_id is null then                  -- mut:pr_state_payment
    return 'PR_GATE: gate_approval_before_payment';
  end if;
  return null;
end $$;
revoke all on function public.payment_request_purchase_state_refusal(uuid, public.procurement_status, uuid) from public, anon, authenticated, service_role;

-- ── set_payment_request_settings ───────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3234.
-- Who: Admin.
-- Writes the switch on organizations and the row of payment_request_settings. Null keeps the stored value. It does not need the switch to
--   be on.
-- Returns: PaymentRequestSettings, as payment_request_settings_read answers it after the change.
-- Refuses: PR_NOT_READY (on before the checks exist), PR_ERP_OWNED, PR_NUMBER_USED (next number at or below a number in use), PR_FAST_ERP
--   (fast track while an ERP owns purchases), PR_SKIP_NEEDS_CHECKS (skip rule on while both checks are off).
create function public.set_payment_request_settings(p_enabled boolean default null, p_number_prefix text default null, p_number_width integer default null, p_next_number bigint default null, p_skip_project_approval boolean default null, p_documents_check_on boolean default null, p_tax_check_on boolean default null, p_fast_track_enabled boolean default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.set_payment_request_settings(boolean, text, integer, bigint, boolean, boolean, boolean, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_payment_request_settings(boolean, text, integer, bigint, boolean, boolean, boolean, boolean) to authenticated;

-- ── payment_required_document_save ─────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3234.
-- Who: Admin.
-- Adds a required document, or changes the one that p_id names. p_kind is goods, service or rental. A change never reaches a request that
--   was sent.
-- It does not need the switch to be on, so an Admin can prepare the list first.
-- Returns: the id of the required document.
-- Refuses: none of its own. Another kind is 23514. An id of another organisation is P0002.
create function public.payment_required_document_save(p_kind text, p_name text, p_min_amount numeric default null, p_note text default '', p_tax_document boolean default false, p_sort integer default 0, p_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_required_document_save(text, text, numeric, text, boolean, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_required_document_save(text, text, numeric, text, boolean, integer, uuid) to authenticated;

-- ── payment_required_document_archive ──────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3234.
-- Who: Admin.
-- Sets archived_at. The document no longer applies to a draft.
-- Returns: nothing.
-- Refuses: none of its own.
create function public.payment_required_document_archive(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_required_document_archive(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_required_document_archive(uuid) to authenticated;

-- ── payment_request_save_draft ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: any active member with a full account; an existing request only by its requester.
-- Creates a draft, or updates the facts of the caller's own draft or returned request. p_fields is PaymentRequestFields: a key that is
--   missing keeps its value, a key that is null clears it.
-- A returned request that moves to another purchase loses its item lines.
-- p_client_request_id makes a retry return the first draft. While the request is a draft its required documents follow the kind and the
--   amount.
-- Returns: {id, status, updated_at, documents: [{id, required_document_id, name, note, tax_document, sort}]}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE (not draft or returned), PR_CURRENCY. Not the requester: P0002.
create function public.payment_request_save_draft(p_fields jsonb, p_request_id uuid default null, p_client_request_id uuid default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_save_draft(jsonb, uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_save_draft(jsonb, uuid, uuid) to authenticated;

-- ── payment_request_attach ─────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: the requester.
-- Records a file that is already in the bucket payment-request-files and links it to each document of p_document_ids. A path that is
--   already recorded adds only the missing links.
-- p_replaces_file_id names the older file: its live links end and the new file takes them.
-- Returns: the id of the file.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE (not draft or returned), PR_FILE_PATH (the path is outside the request), PR_FILE_SIZE.
create function public.payment_request_attach(p_request_id uuid, p_path text, p_name text, p_size bigint, p_mime text, p_document_ids uuid[] default '{}', p_replaces_file_id uuid default null) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_attach(uuid, text, text, bigint, text, uuid[], uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_attach(uuid, text, text, bigint, text, uuid[], uuid) to authenticated;

-- ── payment_request_detach_from_document ───────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: the requester.
-- Ends the live link. The file stays on the request.
-- Returns: nothing.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE (not draft or returned).
create function public.payment_request_detach_from_document(p_document_id uuid, p_file_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_detach_from_document(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_detach_from_document(uuid, uuid) to authenticated;

-- ── payment_request_send ───────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: the requester.
-- Checks every rule, gives the number at the first send, fixes the required documents, makes the purchase when the request has none, opens
--   the first steps, fills the readers and tells the holders. A returned request keeps its number, gets the next round and repeats only the
--   steps whose facts changed.
-- Returns: {id, number, status, round, procurement_id}.
-- Refuses: PR_OFF, PR_ERP_OWNED, PR_BAD_STATE, PR_INCOMPLETE (a fact is missing; details {field}), PR_MISSING_DOCUMENT (details
--   {document}), PR_DUPLICATE_INVOICE (details {number} when the caller may read that request), PR_ABOVE_APPROVED, PR_GATE,
--   PR_PURCHASE_UNKNOWN, PR_SUBCONTRACT_CAPTURE, PR_NEEDS_SUPPLIER, PR_REASON_REQUIRED (urgent or fast track), PR_FAST_OFF, PR_CURRENCY,
--   PR_ERP_ONE_BILL. PR_NO_APPROVER (details {step}) is the answer of the call with the status 400, so the notice to the Admins stays.
--   PR_ERP_NO_ACCOUNT (an ERP owns purchases, the request has no order and its budget category has no
--   account; details {category}).
create function public.payment_request_send(p_request_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_send(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_send(uuid) to authenticated;

-- ── payment_request_cancel ─────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: the persons payment_request_may_cancel admits.
-- Cancels a request before the Finance approval and closes its open steps. It also works while the organisation is paused, so it does not
--   call payment_request_require_on.
-- A purchase that the request made is cancelled with it when nothing is recorded on it, no other open request is on it and the caller may cancel it.
--   Otherwise it stays and the project approvers are told.
-- Returns: {id, status, purchase: 'cancelled' | 'kept' | 'none'}.
-- Refuses: PR_BAD_STATE (approved, rejected, cancelled or imported).
create function public.payment_request_cancel(p_request_id uuid, p_reason text default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_cancel(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_cancel(uuid, text) to authenticated;

-- ── payment_requests_list ──────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: a reader of each request.
-- One page of the requests that the caller may read: urgent first, fast track next, then the rest, each from the oldest. p_filter is PaymentRequestListFilter. p_limit is 1 to 1000. It does not
--   need the switch to be on.
-- Returns: PaymentRequestListPage: {rows: [PaymentRequestListRow], counts: {all, mine, waiting_for_me, returned, done}, paused,
--   next_cursor}.
-- Refuses: none of its own.
create function public.payment_requests_list(p_filter jsonb default '{}', p_cursor jsonb default null, p_limit integer default 200) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_requests_list(jsonb, jsonb, integer) from public, anon, authenticated, service_role;
grant execute on function public.payment_requests_list(jsonb, jsonb, integer) to authenticated;

-- ── payment_request_detail ─────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235 (DB-2 adds the keys of the second story).
-- Who: a reader of the request.
-- Everything the request page shows, in one value. It does not need the switch to be on.
-- Returns: PaymentRequestDetail: {request, steps, documents, files, events, holders, match_lines, received_items, similar_bills,
--   order_comparison, bill_push, tax_choice, received_value_missing, paid_amount, paused, stuck, may}. order_comparison is null when the caller may not see prices.
--   A waiting step has seen for a person who may decide it: the text that payment_request_decide takes as p_seen.
-- Refuses: none of its own. Not a reader: P0002.
create function public.payment_request_detail(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_detail(uuid) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_detail(uuid) to authenticated;

-- ── payment_request_context ────────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Who: any active member with a full account; purchase facts only for a purchase the caller may read.
-- What the request form needs before the person types. Both ids null means overhead.
-- Returns: PaymentRequestContext: {purchase, required_documents, channels, fast_track_enabled, subcontract_capture_required,
--   default_currency, paused}. channels is null when the organisation has payment channels off.
-- Refuses: none of its own. A purchase the caller may not read: P0002.
create function public.payment_request_context(p_procurement_id uuid default null, p_project_id uuid default null, p_doc_kind text default null, p_amount numeric default null) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_context(uuid, uuid, text, numeric) from public, anon, authenticated, service_role;
grant execute on function public.payment_request_context(uuid, uuid, text, numeric) to authenticated;

-- ── payment_request_settings_read ──────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3234.
-- Who: Admin and Executive, the roles that open the setup page in Administration. Only an Admin saves.
-- The settings section in one value.
-- Returns: PaymentRequestSettings: {enabled, ready, erp_owned, erp_ready, number_prefix, number_width, next_number, number_used,
--   skip_project_approval, documents_check_on, tax_check_on, fast_track_enabled, required_documents, step_people}.
-- Refuses: none of its own. Another role: 42501.
create function public.payment_request_settings_read() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_settings_read() from public, anon, authenticated, service_role;
grant execute on function public.payment_request_settings_read() to authenticated;

-- ── payment_request_assert_no_duplicate_invoice ────────────────────────────────────────────────────────────
-- Built by: DB-1, 3236.
-- Called by: payment_request_send and create_procurement_invoice.
-- Locks the organisation, supplier and lower-case number, then asks payment_request_duplicate_blocks for each match. p_route is request or
--   direct_bill. It returns at once for a blank number, for no supplier, and when payment_request_duplicate_active is false.
-- Returns: nothing.
-- Refuses: PR_DUPLICATE_INVOICE.
create function public.payment_request_assert_no_duplicate_invoice(p_org uuid, p_supplier_id uuid, p_new_supplier_name text, p_invoice_number text, p_procurement_id uuid, p_route text, p_except_request_id uuid default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_assert_no_duplicate_invoice(uuid, uuid, text, text, uuid, text, uuid) from public, anon, authenticated, service_role;

-- ── payment_request_duplicate_active ───────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3236.
-- Called by: payment_request_assert_no_duplicate_invoice.
-- Whether the duplicate check acts in this organisation: the switch is on.
-- Returns: true or false.
-- Refuses: none.
create function public.payment_request_duplicate_active(p_org uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_duplicate_active(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_may_cancel ─────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Called by: payment_request_cancel and payment_request_detail.
-- The requester until the Finance approval. Finance and Admin for a returned request, and for any open request while the organisation is
--   paused.
-- Returns: true or false.
-- Refuses: none.
create function public.payment_request_may_cancel(p_request_id uuid, p_user uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_may_cancel(uuid, uuid) from public, anon, authenticated, service_role;

-- ── payment_request_channels_shown ─────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Called by: the read functions.
-- Whether the organisation uses payment channels.
-- Returns: true or false.
-- Refuses: none.
create function public.payment_request_channels_shown(p_org uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_channels_shown(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_subcontract_capture_required ───────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Called by: payment_request_context, payment_request_send and payment_request_decide.
-- True for a subcontract purchase that has order lines or revisions: the test of the bill trigger in 0472.
-- Returns: true or false.
-- Refuses: none.
create function public.payment_request_subcontract_capture_required(p_procurement_id uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_subcontract_capture_required(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_mint_number ────────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3234.
-- Called by: payment_request_send.
-- Takes next_number in the same transaction by an update that locks the settings row, so no number repeats and a failed send leaves no gap.
-- Returns: prefix and padded number.
-- Refuses: none.
create function public.payment_request_mint_number(p_org uuid) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_mint_number(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_project_holders ────────────────────────────────────────────────────────────────────────
-- Built by: DB-1, 3235.
-- Called by: payment_request_send and payment_request_refresh_holders.
-- The approvers of the spend route of the purchase, without the requester.
-- Returns: the user ids.
-- Refuses: none.
create function public.payment_request_project_holders(p_request_id uuid) returns uuid[]
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';
end $$;
revoke all on function public.payment_request_project_holders(uuid) from public, anon, authenticated, service_role;
