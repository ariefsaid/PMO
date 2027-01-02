-- Payment requests, second story: the decision on a step, the return, and the one bill of an approved request.
-- payment_request_decide locks the purchase, then the request. A Finance approval and a fast track check make the bill in the same transaction, so a
-- bill that is refused leaves the request waiting. One bill: the request row is locked, its status is waiting, bill_id is empty, and the unique index
-- on procurement_invoices.payment_request_id takes one row.
-- The step that counts is the newest row of its kind (payment_request_current_steps). A done step stays valid, also from an earlier round, until its
-- facts change or it is opened again. payment_request_open_next opens what is due: the project approval, then both checks together, then Finance.
-- A purchase that the request made for its own amount (payment_request_approves_purchase) and that still waits for its approval is approved by the decision
-- on the project step or the fast track step, through transition_procurement in the session of the person who decides. Any other purchase waits for its own approval.
-- A decision carries the text that the page had for its step (payment_request_step_seen), so it belongs to the values that the person read.
-- The setting pmo.payment_request_internal only keeps the trigger of 3245 from
-- recording the same step twice. It gives no right.
-- A project approval that the received value made unnecessary is compared again when the steps open and at the Finance approval. When the value no longer
-- covers the request, the project step opens, and the Finance approval is asked again after it.
-- payment_request_link_order keeps the project approval while it was given on the facts that the request has now. The documents check repeats, because
-- the purchase is one of its facts. payment_request_take_over asks again for each step that the new requester decided.
-- New internal parts, no client role may call them: payment_request_lock, payment_request_current_steps,
-- payment_request_received_covers, payment_request_project_covered, payment_request_open_next, payment_request_assert_tax,
-- payment_request_assert_bill_fits, payment_request_requested_by, payment_request_similar_bills, payment_request_step_seen,
-- payment_request_received_items, payment_request_bill_push.
-- Test: supabase/tests/3241_payment_request_decide.test.sql and 3241_payment_request_detail_facts.test.sql. Rollback: rollback/3241_payment_request_decide_down.sql.
-- drops: payment_request_detail_checks(uuid,boolean) | "select jsonb_build_object('match_lines', '[]'::jsonb, 'received_items', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null," | the keys have their values now
-- drops: payment_request_detail_checks(uuid,boolean) | "'bill_push', null, 'tax_choice', null, 'received_value_missing', false, 'seen', '{}'::jsonb," | the keys have their values now
-- drops: payment_request_detail_checks(uuid,boolean) | "'may', jsonb_build_object('decide_step_id', null, 'fast_track_blocked', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))" | the rules of the writes
-- drops: payment_request_decide(uuid,text,text,text,text,numeric) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_record_match_lines(uuid,jsonb,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_take_over(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_link_order(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_make_bill(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_received_value(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_step_facts(uuid,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body

-- ── locks, steps and amounts ───────────────────────────────────────────────────────────────────────
-- Purchase first, then request. A request that moved to another purchase while this call waited is refused.
create function public.payment_request_lock(p_request_id uuid) returns public.payment_requests
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_procurement uuid; r public.payment_requests;
begin
  select x.procurement_id into v_procurement from public.payment_requests x where x.id = p_request_id;
  perform 1 from public.procurements p where p.id = v_procurement for update;                                                               -- mut:pr_lock_purchase
  select * into r from public.payment_requests x where x.id = p_request_id for update;
  if r.procurement_id is distinct from v_procurement then raise exception 'PR_BAD_STATE: the request changed' using errcode = '23514'; end if;
  return r;
end $$;
revoke all on function public.payment_request_lock(uuid) from public, anon, authenticated, service_role;

create function public.payment_request_current_steps(p_request_id uuid) returns setof public.payment_request_steps
  language sql stable security definer set search_path = public, pg_temp as $$
  select distinct on (s.step) s.* from public.payment_request_steps s where s.request_id = p_request_id order by s.step, s.round desc, s.opened_at desc, s.id desc
$$;
revoke all on function public.payment_request_current_steps(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_received_value ─────────────────────────────────────────────────────────────────
-- The received quantity is the one that bill_match_evaluate reads.
create or replace function public.payment_request_received_value(p_procurement_id uuid) returns numeric
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return (select coalesce(sum(rl.quantity * pi.rate), 0)
            from public.procurement_receipts r
            join public.procurement_receipt_lines rl on rl.receipt_id = r.id
            join public.procurement_items pi on pi.id = rl.item_id and pi.procurement_id = r.procurement_id
           where r.procurement_id = p_procurement_id and coalesce(r.erp_docstatus, 1) <> 2 and r.erp_cancelled_at is null);                  -- mut:pr_received_live
end $$;

-- Whether what was received and not yet asked for covers the net of this request. Bills that are live and other open requests of the purchase take their
-- part first.
create function public.payment_request_received_covers(p_request_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select r.currency = p.currency
       and public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount)
           <= public.payment_request_received_value(p.id)
              - public.payment_request_live_bill_net(p.id)                                                                                       -- mut:pr_skip_bills
              - coalesce((select sum(public.payment_request_net(o.amount, o.tax_treatment, o.tax_amount)) from public.payment_requests o
                           where o.procurement_id = p.id and o.id <> r.id and o.status in ('waiting', 'returned')), 0)                           -- mut:pr_skip_requests
      from public.payment_requests r
      join public.procurements p on p.id = r.procurement_id
     where r.id = p_request_id), false)
$$;
revoke all on function public.payment_request_received_covers(uuid) from public, anon, authenticated, service_role;

-- The rule that skips the project approval: the setting is on, the purchase is approved, and the received value covers the request. A step that was
-- skipped is compared by the received value alone, so a change of the setting reaches only the steps that open later.
create function public.payment_request_project_covered(p_request_id uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce((
    select st.skip_project_approval                                                                                                              -- mut:pr_skip_setting
       and p.approved_by_id is not null and p.status not in ('Draft', 'Requested', 'Rejected', 'Cancelled')                                      -- mut:pr_skip_approved
       and public.payment_request_received_covers(r.id)
      from public.payment_requests r
      join public.procurements p on p.id = r.procurement_id
      join public.payment_request_settings st on st.org_id = r.org_id
     where r.id = p_request_id), false)
$$;
revoke all on function public.payment_request_project_covered(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_step_facts ─────────────────────────────────────────────────────────────────────
-- finance and fast_track decide on everything, so their hash holds the facts of the three other steps.
create or replace function public.payment_request_step_facts(p_request_id uuid, p_step text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r record; v_supplier text; v jsonb;
begin
  select x.id, x.procurement_id, x.supplier_id, x.new_supplier_name, x.amount, x.currency, x.budget_category, x.tax_treatment, x.tax_amount, x.invoice_number, x.invoice_date
    into r from public.payment_requests x where id = p_request_id;
  if r.id is null or p_step is null or p_step not in ('project', 'documents', 'tax', 'finance', 'fast_track') then
    raise exception 'no facts for this step' using errcode = '22023'; end if;
  v_supplier := coalesce(r.supplier_id::text, 'new:' || lower(btrim(r.new_supplier_name)));
  v := case p_step
    when 'project' then jsonb_build_array(r.procurement_id, trim_scale(r.amount), r.currency, v_supplier, r.budget_category, r.tax_treatment, trim_scale(r.tax_amount))
    when 'documents' then jsonb_build_array(r.procurement_id, r.invoice_number, r.invoice_date, trim_scale(r.amount),
      (select jsonb_agg(jsonb_build_array(d.id, l.file_id) order by d.id, l.file_id)
         from public.payment_request_documents d left join public.payment_request_document_files l on l.document_id = d.id and l.unlinked_at is null
        where d.request_id = r.id),
      (select jsonb_agg(jsonb_build_array(m.item_id, trim_scale(m.quantity), trim_scale(m.rate)) order by m.item_id)
         from public.payment_request_match_lines m where m.request_id = r.id))
    when 'tax' then jsonb_build_array(trim_scale(r.amount), r.tax_treatment, trim_scale(r.tax_amount), v_supplier,
      (select jsonb_agg(jsonb_build_array(d.id, l.file_id) order by d.id, l.file_id)
         from public.payment_request_documents d join public.payment_request_document_files l on l.document_id = d.id and l.unlinked_at is null
        where d.request_id = r.id and d.tax_document))                                                                                       -- mut:pr_facts_tax_file
    else jsonb_build_array(public.payment_request_step_facts(r.id, 'project'), public.payment_request_step_facts(r.id, 'documents'),
      public.payment_request_step_facts(r.id, 'tax')) end;
  return encode(sha256(convert_to(v::text, 'UTF8')), 'hex');
end $$;

-- What a person has read when this step is on the page: the facts of the step, and for a step that can approve the purchase also the approved total, the
-- supplier and the state of the purchase. They are not in the facts of the step, because a purchase that moves on does not ask for a decision again.
create function public.payment_request_step_seen(p_request_id uuid, p_step text) returns text
  language sql stable security definer set search_path = public, pg_temp as $$
  select encode(sha256(convert_to(jsonb_build_array(public.payment_request_step_facts(r.id, p_step),
           case when p_step in ('project', 'fast_track') then jsonb_build_array(trim_scale(p.approved_total_value), p.vendor_id, p.status) end)::text, 'UTF8')), 'hex')   -- mut:pr_seen_purchase
    from public.payment_requests r left join public.procurements p on p.id = r.procurement_id where r.id = p_request_id
$$;
revoke all on function public.payment_request_step_seen(uuid, text) from public, anon, authenticated, service_role;

-- ── payment_request_open_next ──────────────────────────────────────────────────────────────────────
-- Opens the steps that are due and returns their names. The caller holds the lock of the request. A step that waits on the other route is not_used.
-- Due is a step that has no row, was returned, was cancelled, was done or skipped on facts that have changed since, was done and has no facts any more,
-- or was skipped for a received value that no longer covers the request. not_used is a check that was off when the
-- checks opened, or a step that the fast track replaced. p_reopen asks for those again: after a project approval and after a move back from the fast
-- track. Turning a check on or off therefore reaches only the checks that open later.
create function public.payment_request_open_next(p_request_id uuid, p_reopen boolean default false) returns text[]
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; p public.procurements; v_opened text[] := '{}'; v_step text; v_on boolean; v jsonb;
begin
  select * into r from public.payment_requests where id = p_request_id;
  if r.status <> 'waiting' then return v_opened; end if;
  update public.payment_request_steps x set status = 'not_used' where x.request_id = r.id and x.status = 'waiting' and (x.step = 'fast_track') <> (r.handling = 'fast_track');  -- mut:pr_other_route
  if r.handling = 'fast_track' then
    if exists (select 1 from public.payment_request_steps x where x.request_id = r.id and x.status = 'waiting') then return v_opened; end if;
    perform public.payment_request_open_step(r.id, 'fast_track');
    return array['fast_track'];
  end if;
  -- done, skipped, waiting, off (not_used), or due
  select coalesce(jsonb_object_agg(s.step, case
           when s.status = 'waiting' then s.status
           when s.status = 'skipped' and not public.payment_request_received_covers(r.id) then 'due'                                             -- mut:pr_skip_again
           when s.status in ('done', 'skipped') and s.facts_hash = public.payment_request_step_facts(r.id, s.step) then s.status            -- mut:pr_facts_reopen
           when s.status = 'not_used' and s.step in ('documents', 'tax') and not p_reopen then 'off'
           else 'due' end), '{}') into v from public.payment_request_current_steps(r.id) s where s.step <> 'fast_track';

  if coalesce(v ->> 'project', 'due') = 'due' then
    select * into p from public.procurements x where x.id = r.procurement_id;
    if r.purchase_made_by_request and p.approved_by_id is distinct from r.requester_id and p.approved_by_id is not null
       and p.status not in ('Draft', 'Requested', 'Rejected', 'Cancelled')
       and not exists (select 1 from public.payment_request_current_steps(r.id) s where s.step = 'project' and s.status in ('done', 'skipped', 'returned'))
       and (p.total_value, p.project_id, p.vendor_id, p.budget_category, p.currency) is not distinct from
           (r.amount, r.project_id, r.supplier_id, r.budget_category, r.currency) then                                                      -- mut:pr_purchase_facts
      -- The approval of the no-order purchase is the project approval, while that purchase still states the facts of the request. A project step that
      -- was returned or decided on other facts is asked again.
      insert into public.payment_request_steps (org_id, request_id, round, step, status, decided_by, decided_at, facts_hash, opened_at)
      values (r.org_id, r.id, r.round, 'project', 'done', p.approved_by_id, clock_timestamp(), public.payment_request_step_facts(r.id, 'project'), clock_timestamp());
    elsif public.payment_request_project_covered(r.id)
      and (select s.status from public.payment_request_steps s where s.request_id = r.id and s.step = 'project' and s.status in ('done', 'skipped', 'returned')
            order by s.round desc, s.opened_at desc, s.id desc limit 1) is distinct from 'returned' then                                    -- mut:pr_returned_asked
      insert into public.payment_request_steps (org_id, request_id, round, step, status, facts_hash, opened_at)
      values (r.org_id, r.id, r.round, 'project', 'skipped', public.payment_request_step_facts(r.id, 'project'), clock_timestamp());
      perform public.payment_request_log(r.id, 'step_skipped', null, jsonb_build_object('step', 'project', 'reason', 'received_value'));
    else
      perform public.payment_request_open_step(r.id, 'project');
      update public.payment_request_steps set status = 'cancelled' where request_id = r.id and step = 'finance' and status = 'waiting';          -- mut:pr_project_first
      return array['project'];
    end if;
  elsif v ->> 'project' = 'waiting' then return v_opened;
  end if;

  foreach v_step in array array['documents', 'tax'] loop
    continue when coalesce(v ->> v_step, 'due') <> 'due';
    select case v_step when 'documents' then st.documents_check_on else st.tax_check_on end into v_on from public.payment_request_settings st where st.org_id = r.org_id;
    if coalesce(v_on, true) then                                                                                                            -- mut:pr_check_off
      perform public.payment_request_open_step(r.id, v_step);
      v_opened := v_opened || v_step;
    else
      insert into public.payment_request_steps (org_id, request_id, round, step, status, opened_at) values (r.org_id, r.id, r.round, v_step, 'not_used', clock_timestamp());
    end if;
  end loop;

  if exists (select 1 from public.payment_request_current_steps(r.id) s where s.step in ('documents', 'tax') and s.status = 'waiting') then  -- mut:pr_both_checks
    update public.payment_request_steps set status = 'cancelled' where request_id = r.id and step = 'finance' and status = 'waiting';
  elsif coalesce(v ->> 'finance', 'due') = 'due' then
    perform public.payment_request_open_step(r.id, 'finance');
    v_opened := v_opened || 'finance'::text;
  end if;
  return v_opened;
end $$;
revoke all on function public.payment_request_open_next(uuid, boolean) from public, anon, authenticated, service_role;

-- ── the rules of a bill ────────────────────────────────────────────────────────────────────────────
-- A withheld tax is a type and an amount above 0 that the bill can hold, or neither of them.
create function public.payment_request_assert_tax(p_type text, p_withheld numeric, p_amount numeric) returns void
  language plpgsql immutable set search_path = public, pg_temp as $$
begin
  if (p_type is null and coalesce(p_withheld, 0) <> 0)
     or (p_type is not null and not coalesce(p_type in ('pph23', 'pph4_2') and p_withheld > 0 and p_withheld <= p_amount
                                             and p_withheld = round(p_withheld, 2), false)) then                                            -- mut:pr_tax_pair
    raise exception 'PR_TAX_TYPE: choose a withheld tax type and its amount, or none' using errcode = '23514';
  end if;
end $$;
revoke all on function public.payment_request_assert_tax(text, numeric, numeric) from public, anon, authenticated, service_role;

-- Whether this purchase may take the bill of this request: currency, supplier, state, subcontract capture, approval, and the approved total (INV-6).
create function public.payment_request_assert_bill_fits(p_request_id uuid, p_procurement_id uuid) returns void
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; p public.procurements; v_reason text; v_billed numeric; v_approved numeric;
begin
  select * into r from public.payment_requests where id = p_request_id;
  select * into p from public.procurements where id = p_procurement_id and org_id = r.org_id;
  v_reason := public.payment_request_purchase_state_refusal(p_procurement_id, 'Vendor Invoiced', r.org_id);
  if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;                                               -- mut:pr_gate
  if p.currency is distinct from r.currency then                                                                                            -- mut:pr_currency
    raise exception 'PR_CURRENCY: the request and its purchase have different currencies' using errcode = '23514'; end if;
  if p.vendor_id is not null and p.vendor_id is distinct from r.supplier_id then                                                            -- mut:pr_bill_supplier
    raise exception 'PR_ORDER_MISMATCH: the purchase has another supplier than the request' using errcode = '23514'; end if;
  if public.payment_request_subcontract_capture_required(p.id) is distinct from false then                                                  -- mut:pr_subcontract
    raise exception 'PR_SUBCONTRACT_CAPTURE: record this bill through subcontract capture' using errcode = '23514'; end if;
  if p.status = 'Draft' or p.approved_by_id is null then                                                                                    -- mut:pr_inv6_approval
    raise exception 'PR_GATE: awaiting_approval' using errcode = '23514'; end if;
  -- procurement_payment_within_ceiling counts the bills as the payment rule does, linked ERP bills too. Without a bill it answers the purchase total.
  select c.billed_net, c.approved_amount into v_billed, v_approved from public.procurement_payment_within_ceiling(p.id) c;
  if not exists (select 1 from public.procurement_invoices i where i.procurement_id = p.id and i.amount is not null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null)
     and not exists (select 1 from public.procurement_erp_links l join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
                      where l.procurement_id = p.id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1) then v_billed := 0; end if;
  if v_billed is null and v_approved is not null then
    raise exception 'PR_CURRENCY: a bill of this purchase has another currency' using errcode = '23514'; end if;
  if not coalesce(v_billed + public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount) <= v_approved, false) then                -- mut:pr_inv6_amount
    raise exception 'PR_ABOVE_APPROVED: the bills would pass the approved amount' using errcode = '23514'; end if;
end $$;
revoke all on function public.payment_request_assert_bill_fits(uuid, uuid) from public, anon, authenticated, service_role;

-- ── payment_request_make_bill ──────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_make_bill(p_request_id uuid) returns uuid
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; p public.procurements; t public.payment_request_steps; v_id uuid; v_reason text; v_lines jsonb; v_recorder uuid;
begin
  select * into r from public.payment_requests where id = p_request_id for update;
  if r.id is null or r.status <> 'waiting' or r.bill_id is not null then                                                                    -- mut:pr_one_bill
    raise exception 'PR_BAD_STATE: this request takes no bill' using errcode = '23514'; end if;
  select * into p from public.procurements where id = r.procurement_id and org_id = r.org_id;
  v_reason := public.payment_request_purchase_state_refusal(r.procurement_id, 'Vendor Invoiced', r.org_id);
  if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
  if public.payment_request_subcontract_capture_required(p.id) is distinct from false then
    raise exception 'PR_SUBCONTRACT_CAPTURE: record this bill through subcontract capture' using errcode = '23514'; end if;
  -- A fast track bill takes its tax at the first payment (3242).
  if r.handling <> 'fast_track' then
    select * into t from public.payment_request_current_steps(r.id) s where s.step = 'tax' and s.status = 'done';
  end if;
  insert into public.procurement_invoices (org_id, procurement_id, status, invoice_date, vi_number, reference_number, amount, tax_treatment, tax_amount,
      withheld_amount, withheld_pph_type, currency, payment_request_id)
  values (r.org_id, p.id, 'Received', r.invoice_date, public.next_procurement_doc_number(r.org_id, 'VI'), r.invoice_number, r.amount, r.tax_treatment, r.tax_amount,
      coalesce(t.tax_amount, 0), case when coalesce(t.tax_amount, 0) > 0 then t.tax_type end, p.currency, r.id)
  returning id into v_id;

  -- The lines that the checker kept on the request become the lines of the bill, after the test of record_bill_match_lines.
  select jsonb_agg(jsonb_build_object('item_id', m.item_id, 'quantity', m.quantity, 'rate', m.rate) order by m.item_id), (array_agg(m.recorded_by))[1]
    into v_lines, v_recorder from public.payment_request_match_lines m where m.request_id = r.id;
  if v_lines is not null and public.purchase_match_on(p.id) and not p.is_subcontract and not p.record_only then
    if public.three_way_match_lines_unreadable(v_lines, true)
       or exists (select 1 from public.payment_request_match_lines m where m.request_id = r.id
                     and not exists (select 1 from public.procurement_items pi where pi.id = m.item_id and pi.procurement_id = p.id)) then
      raise exception 'PR_MATCH_LINE: an item line cannot be used' using errcode = '23514'; end if;
    insert into public.procurement_bill_matches (invoice_id, org_id, recorded_by) values (v_id, r.org_id, v_recorder);
    insert into public.procurement_bill_match_lines (invoice_id, item_id, org_id, quantity, rate)
    select v_id, m.item_id, r.org_id, m.quantity, m.rate from public.payment_request_match_lines m where m.request_id = r.id;
    perform public.log_audit('procurement_invoice.match_lines', r.org_id, v_recorder, v_id, jsonb_build_object('procurement_id', p.id, 'before', '[]'::jsonb, 'lines', v_lines));
  end if;
  return v_id;
end $$;

-- ── payment_request_approves_purchase ──────────────────────────────────────────────────────────────
-- Whether a decision on a request also approves its purchase: the request made the purchase, and for the amount of the request. The waiting decisions (3244)
-- ask the same with the rights of the reader, so a client role may call it. It reads no table.
create function public.payment_request_approves_purchase(p_made boolean, p_total numeric, p_amount numeric) returns boolean
  language sql immutable set search_path = public, pg_temp as $$
  select coalesce(p_made and p_total = p_amount, false)
$$;
revoke all on function public.payment_request_approves_purchase(boolean, numeric, numeric) from public, anon, service_role;
grant execute on function public.payment_request_approves_purchase(boolean, numeric, numeric) to authenticated;

-- ── payment_request_decide ─────────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_decide(p_step_id uuid, p_decision text, p_seen text, p_comment text default null, p_tax_type text default null, p_tax_amount numeric default null) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_uid uuid := auth.uid(); v_comment text := nullif(btrim(p_comment), ''); v_break_glass boolean := false; v_opened text[] := '{}';
  s public.payment_request_steps; r public.payment_requests; p public.procurements; v_reason text; v_name text; v_bill uuid; v_facts text; v_decider text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();                                                                                              -- mut:pr_decide_on
  v_org := public.auth_org_id();
  if p_decision is null or p_decision not in ('approve', 'return') then raise exception 'unknown decision' using errcode = '22023'; end if;
  select * into s from public.payment_request_steps x where x.id = p_step_id and x.org_id = v_org;
  if s.id is null or not public.payment_request_actor_reads(s.request_id) then raise exception 'step not found' using errcode = 'P0002'; end if;
  r := public.payment_request_lock(s.request_id);
  if r.requester_id is not distinct from v_uid then                                                                                         -- mut:pr_self
    raise exception 'PR_SELF: you made this request' using errcode = '42501'; end if;
  select x.* into s from public.payment_request_current_steps(r.id) x where x.id = p_step_id;
  if s.id is null or s.status <> 'waiting' or r.status <> 'waiting' then                                                                    -- mut:pr_decide_state
    raise exception 'PR_BAD_STATE: this step is not waiting' using errcode = '23514'; end if;
  v_decider := public.payment_request_decider(r.id, s.step);
  if v_decider is null then raise exception 'PR_NOT_HOLDER: this step belongs to another person' using errcode = '42501'; end if;           -- mut:pr_holder
  v_break_glass := v_decider = 'break_glass';
  if p_seen is distinct from public.payment_request_step_seen(r.id, s.step) then                                                            -- mut:pr_decide_seen
    raise exception 'PR_CHANGED: This request changed. Read it again.' using errcode = '23514'; end if;
  if s.step = 'tax' and p_decision = 'approve' then perform public.payment_request_assert_tax(p_tax_type, p_tax_amount, r.amount);
  elsif p_tax_type is not null or p_tax_amount is not null then
    raise exception 'PR_TAX_TYPE: only the tax check records a withheld tax' using errcode = '23514'; end if;

  if p_decision = 'return' then
    if v_comment is null then raise exception 'PR_COMMENT_REQUIRED: write what must change' using errcode = '23514'; end if;                -- mut:pr_return_comment
    update public.payment_request_steps set status = 'returned', decided_by = v_uid, decided_at = clock_timestamp(), comment = v_comment where id = s.id;
    update public.payment_requests set status = 'returned', updated_at = now() where id = r.id;
    perform public.payment_request_log(r.id, 'step_returned', v_comment, jsonb_build_object('step', s.step, 'round', s.round, 'break_glass', nullif(v_break_glass, false)));
    perform public.payment_request_notify(r.id, array[r.requester_id], 'Your payment request was returned', v_comment, 'warning');
  else
    if s.step = 'tax' and v_comment is null
       and not coalesce(public.payment_request_supplier_has_tax_number(r.supplier_id), false) then    -- mut:pr_no_tax_number
      raise exception 'PR_COMMENT_REQUIRED: the supplier has no tax number' using errcode = '23514'; end if;
    v_reason := public.payment_request_purchase_state_refusal(r.procurement_id, 'Ordered', v_org);                                          -- mut:pr_decide_closed
    if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
    select * into p from public.procurements x where x.id = r.procurement_id;

    if s.step in ('project', 'fast_track') and p.status in ('Draft', 'Requested') then
      if not public.payment_request_approves_purchase(r.purchase_made_by_request, p.total_value, r.amount) then                             -- mut:pr_approves_purchase
        raise exception 'PR_GATE: awaiting_approval' using errcode = '23514'; end if;
      -- The approval of the purchase itself, with every rule of it: route, limits, separation of duties.
      perform set_config('pmo.payment_request_internal', 'on', true);
      perform public.transition_procurement(p.id, 'Approved', v_comment);
      perform set_config('pmo.payment_request_internal', '', true);
    end if;

    if s.step = 'finance' and exists (select 1 from public.payment_request_current_steps(r.id) x where x.step = 'project' and x.status = 'skipped')
       and not public.payment_request_received_covers(r.id) then                                                                                 -- mut:pr_skip_finance
      v_opened := public.payment_request_open_next(r.id);
      perform public.payment_request_refresh_readers(r.id);
      return jsonb_build_object('request_id', r.id, 'status', r.status, 'bill_id', null, 'bill_state', null, 'opened_steps', to_jsonb(v_opened));
    end if;

    if s.step in ('finance', 'fast_track') then
      if s.step = 'finance' and exists (select 1 from public.payment_request_current_steps(r.id) x
            where x.step in ('project', 'documents', 'tax') and x.status not in ('done', 'skipped', 'not_used')) then                        -- mut:pr_finance_last
        raise exception 'PR_BAD_STATE: an earlier step is not complete' using errcode = '23514'; end if;
      if s.step = 'fast_track' and public.domain_externally_owned(v_org, 'procurement') then
        raise exception 'PR_FAST_ERP: the fast track is not available while a connected system owns purchases' using errcode = '23514'; end if;
      if r.supplier_id is null then raise exception 'PR_NEEDS_SUPPLIER: the supplier has no record yet' using errcode = '23514'; end if;     -- mut:pr_needs_supplier
      select d.name into v_name from public.payment_request_documents d
       where d.request_id = r.id and not exists (select 1 from public.payment_request_document_files l where l.document_id = d.id and l.unlinked_at is null)
       order by d.sort, d.name limit 1;
      if found then raise exception 'PR_MISSING_DOCUMENT: %', v_name using errcode = '23514', detail = jsonb_build_object('document', v_name)::text; end if;  -- mut:pr_missing_document
      if s.step = 'finance' and (select count(distinct x.who) from (
            select v_uid as who
            union all
            select c.decided_by from public.payment_request_current_steps(r.id) c where c.status = 'done' and c.step in ('project', 'documents', 'tax')) x
          where x.who is distinct from r.requester_id) < 2 then                                                                              -- mut:pr_second_person
        raise exception 'PR_SECOND_PERSON: one person gave every decision of this request' using errcode = '42501'; end if;
      v_reason := public.payment_request_erp_one_bill_refusal(v_org, r.procurement_id, r.id, true);                                         -- mut:pr_decide_erp_one
      if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
      perform public.payment_request_assert_bill_fits(r.id, r.procurement_id);
      -- A bill that came after the send, for example from a connected system or an import, is found here.
      perform public.payment_request_assert_no_duplicate_invoice(v_org, r.supplier_id, r.new_supplier_name, r.invoice_number, r.procurement_id, 'request', r.id);  -- mut:pr_decide_duplicate
    end if;

    v_facts := public.payment_request_step_facts(r.id, s.step);
    update public.payment_request_steps set status = 'done', decided_by = v_uid, decided_at = clock_timestamp(), comment = v_comment, facts_hash = v_facts,
           tax_type = p_tax_type, tax_amount = case when s.step = 'tax' then coalesce(p_tax_amount, 0) end
     where id = s.id;
    perform public.payment_request_log(r.id, 'step_approved', v_comment, jsonb_build_object('step', s.step, 'round', s.round, 'tax_type', p_tax_type,
      'tax_amount', case when s.step = 'tax' then coalesce(p_tax_amount, 0) end, 'break_glass', nullif(v_break_glass, false)));
    if v_break_glass then
      perform public.log_audit('payment_request.break_glass', v_org, v_uid, r.id, jsonb_build_object('step', s.step, 'step_id', s.id)); end if;

    if s.step in ('finance', 'fast_track') then
      if not public.domain_externally_owned(v_org, 'procurement') then v_bill := public.payment_request_make_bill(r.id); end if;
      update public.payment_requests set status = 'approved', bill_id = v_bill, bill_state = case when v_bill is null then 'to_push' else 'done' end, updated_at = now(),
             finance_approver_id = case when s.step = 'finance' then v_uid end, fast_track_checker_id = case when s.step = 'fast_track' then v_uid end
       where id = r.id;
      perform public.payment_request_log(r.id, 'approved', null, jsonb_build_object('bill_id', v_bill, 'step', s.step));
      perform public.payment_request_notify(r.id, array[r.requester_id], 'Your payment request was approved');
    else
      v_opened := public.payment_request_open_next(r.id, s.step = 'project');
    end if;
  end if;
  perform public.payment_request_refresh_readers(r.id);
  return (select jsonb_build_object('request_id', x.id, 'status', x.status, 'bill_id', x.bill_id, 'bill_state', x.bill_state, 'opened_steps', to_jsonb(v_opened))
            from public.payment_requests x where x.id = r.id);
end $$;

-- ── payment_request_record_match_lines ─────────────────────────────────────────────────────────────
create or replace function public.payment_request_record_match_lines(p_request_id uuid, p_lines jsonb, p_seen text) returns text
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); r public.payment_requests; p public.procurements; v_step text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if not public.payment_request_actor_reads(p_request_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  r := public.payment_request_lock(p_request_id);
  if r.status <> 'waiting' then raise exception 'PR_BAD_STATE: the request is not waiting' using errcode = '23514'; end if;                 -- mut:pr_lines_state
  -- The documents step, or the Finance step of a request whose documents check is off.
  select case when coalesce((select c.status from public.payment_request_current_steps(r.id) c where c.step = 'documents'), 'not_used') = 'not_used'
              then 'finance' else 'documents' end into v_step;
  if not exists (select 1 from public.payment_request_current_steps(r.id) c where c.step = v_step and c.status = 'waiting')
     or public.payment_request_decider(r.id, v_step) is distinct from 'holder' then                                                         -- mut:pr_lines_holder
    raise exception 'PR_NOT_HOLDER: this step belongs to another person' using errcode = '42501'; end if;
  select * into p from public.procurements x where x.id = r.procurement_id;
  if p.id is null or p.is_subcontract or p.record_only or not public.purchase_match_on(p.id) or public.domain_externally_owned(r.org_id, 'procurement') then
    raise exception 'PR_MATCH_OFF: this purchase does not use item matching' using errcode = '23514'; end if;                                -- mut:pr_lines_match_off
  if public.three_way_match_lines_unreadable(p_lines, true)
     or exists (select 1 from jsonb_array_elements(p_lines) x
                 where not exists (select 1 from public.procurement_items pi where pi.id = (x ->> 'item_id')::uuid and pi.procurement_id = p.id)) then  -- mut:pr_lines_item
    raise exception 'PR_MATCH_LINE: an item line cannot be used' using errcode = '23514'; end if;
  if p_seen is distinct from public.payment_request_step_seen(r.id, v_step) then                                                            -- mut:pr_lines_changed
    raise exception 'PR_CHANGED: This request changed. Read it again.' using errcode = '23514'; end if;
  delete from public.payment_request_match_lines m where m.request_id = r.id;
  insert into public.payment_request_match_lines (org_id, request_id, item_id, quantity, rate, recorded_by)
  select r.org_id, r.id, (x ->> 'item_id')::uuid, round((x ->> 'quantity')::numeric, 3), round((x ->> 'rate')::numeric, 2), v_uid from jsonb_array_elements(p_lines) x;
  perform public.payment_request_log(r.id, 'match_lines_recorded', null, jsonb_build_object('lines', p_lines));
  return public.payment_request_step_seen(r.id, v_step);
end $$;

-- ── who requested it ───────────────────────────────────────────────────────────────────────────────
-- Whether this person is the requester of this request or was it before somebody took the request over. The history names each earlier requester.
create function public.payment_request_requested_by(p_request_id uuid, p_user uuid) returns boolean
  language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from public.payment_requests r where r.id = p_request_id and r.requester_id = p_user)
      or exists (select 1 from public.payment_request_events e where e.request_id = p_request_id and e.kind = 'taken_over' and e.data ->> 'from' = p_user::text)
$$;
revoke all on function public.payment_request_requested_by(uuid, uuid) from public, anon, authenticated, service_role;

-- ── payment_request_take_over ──────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_take_over(p_request_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_uid uuid := auth.uid(); r public.payment_requests;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if not public.payment_request_actor_reads(p_request_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if (select public.auth_role()) is distinct from 'Finance' then raise exception 'not authorized' using errcode = '42501'; end if;          -- mut:pr_take_role
  perform public.payment_request_refuse_billing_officer('takes over payment requests');                                                     -- mut:pr_take_billing
  r := public.payment_request_lock(p_request_id);
  if r.status <> 'returned' then raise exception 'PR_BAD_STATE: the request is not returned' using errcode = '23514'; end if;               -- mut:pr_take_state
  if public.is_active_member(r.requester_id) then                                                                                           -- mut:pr_take_active
    raise exception 'PR_REQUESTER_ACTIVE: the requester is still active' using errcode = '23514'; end if;
  update public.payment_requests set requester_id = v_uid, updated_at = now() where id = r.id;
  -- A requester decides nothing on the own request. Without its facts a decision is due again at the next send, and the history keeps who gave it.
  update public.payment_request_steps s set facts_hash = null
   where s.id in (select c.id from public.payment_request_current_steps(r.id) c where c.status = 'done' and c.decided_by = v_uid);               -- mut:pr_take_steps
  perform public.payment_request_log(r.id, 'taken_over', null, jsonb_build_object('from', r.requester_id, 'to', v_uid));
  perform public.payment_request_recompute_holders(r.org_id, r.id);
  perform public.payment_request_refresh_readers(r.id);
end $$;

-- ── payment_request_link_order ─────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_link_order(p_request_id uuid, p_procurement_id uuid) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare r public.payment_requests; o public.procurements; v_old uuid; v_previous text := 'kept'; v_project uuid; v_reason text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if not public.payment_request_actor_reads(p_request_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  if (select public.auth_role()) is distinct from 'Finance' then raise exception 'not authorized' using errcode = '42501'; end if;          -- mut:pr_link_role
  perform public.payment_request_refuse_billing_officer('links orders to payment requests');                                                -- mut:pr_link_billing
  select x.procurement_id into v_old from public.payment_requests x where x.id = p_request_id;
  perform 1 from public.procurements x where x.id in (v_old, p_procurement_id) and x.org_id = (select public.auth_org_id()) order by x.id for update;
  r := public.payment_request_lock(p_request_id);
  if r.status not in ('waiting', 'returned') or not r.purchase_made_by_request or r.procurement_id is distinct from v_old
     or p_procurement_id = v_old then                                                                                                       -- mut:pr_link_state
    raise exception 'PR_BAD_STATE: this request takes no other order' using errcode = '23514'; end if;
  select * into o from public.procurements x where x.id = p_procurement_id and x.org_id = r.org_id;                                         -- mut:pr_link_org
  if o.id is null then raise exception 'order not found' using errcode = 'P0002'; end if;
  if r.supplier_id is null then raise exception 'PR_NEEDS_SUPPLIER: the supplier has no record yet' using errcode = '23514'; end if;
  if o.vendor_id is distinct from r.supplier_id or o.project_id is distinct from r.project_id then                                          -- mut:pr_link_mismatch
    raise exception 'PR_ORDER_MISMATCH: the order has another supplier or project' using errcode = '23514'; end if;
  if o.approved_by_id is null or o.status in ('Draft', 'Requested', 'Rejected', 'Cancelled') then                                           -- mut:pr_link_approved
    raise exception 'PR_ORDER_NOT_APPROVED: the order is not approved' using errcode = '23514'; end if;
  v_reason := public.payment_request_erp_one_bill_refusal(r.org_id, o.id, r.id, true);                                                      -- mut:pr_link_erp_one
  if v_reason is not null then raise exception '%', v_reason using errcode = '23514'; end if;
  perform public.payment_request_assert_bill_fits(r.id, o.id);

  -- The project approval that was given on the facts of today moves with the request.
  select c.id into v_project from public.payment_request_current_steps(r.id) c
   where c.step = 'project' and c.status = 'done' and c.facts_hash = public.payment_request_step_facts(r.id, 'project');                         -- mut:pr_link_facts
  if public.payment_request_cancel_unused_purchase(v_old, r.id) then v_previous := 'cancelled'; end if;

  update public.payment_requests set procurement_id = o.id, purchase_made_by_request = false, updated_at = now() where id = r.id;
  delete from public.payment_request_match_lines m where m.request_id = r.id;
  update public.payment_request_steps s set facts_hash = public.payment_request_step_facts(r.id, 'project') where s.id = v_project;
  perform public.payment_request_log(r.id, 'order_linked', null, jsonb_build_object('from', v_old, 'to', o.id, 'previous_purchase', v_previous));
  perform public.payment_request_recompute_holders(r.org_id, r.id);
  perform public.payment_request_open_next(r.id);
  perform public.payment_request_refresh_readers(r.id);
  return jsonb_build_object('request_id', r.id, 'procurement_id', o.id, 'previous_purchase', v_previous);
end $$;

-- ── what the detail shows of the checks ────────────────────────────────────────────────────────────
-- Live bills without a number that have the supplier, the amount and the date of the request, for a holder of the documents step and for Finance. They warn
-- and never block. At most the 100 oldest. The rows are SimilarBill of contract.ts, and the amount is null without the price right.
create function public.payment_request_similar_bills(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  if coalesce((select public.auth_role()) <> 'Finance', true) and not exists (
       select 1 from public.payment_request_steps s where s.request_id = p_request_id and s.step = 'documents' and (select auth.uid()) = any (s.holder_ids)) then   -- mut:pr_similar_viewer
    return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('kind', 'bill', 'id', b.id, 'procurement_id', b.procurement_id, 'number', b.vi_number, 'supplier_name', b.supplier_name,
           'invoice_number', b.reference_number, 'invoice_date', b.invoice_date, 'amount', case when public.actor_may_see_prices_now() then b.amount end,
           'currency', b.currency) order by b.created_at, b.id), '[]')
    from (select i.*, c.name as supplier_name from public.payment_requests r
            join public.procurements p on p.vendor_id = r.supplier_id and p.org_id = r.org_id
            join public.companies c on c.id = r.supplier_id
            join public.procurement_invoices i on i.procurement_id = p.id
           where r.id = p_request_id and r.org_id = (select public.auth_org_id())
             and nullif(btrim(i.reference_number), '') is null and i.amount = r.amount and i.invoice_date = r.invoice_date and i.currency = r.currency
             and i.payment_request_id is distinct from r.id and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
           order by i.created_at, i.id limit 100) b);
end $$;
revoke all on function public.payment_request_similar_bills(uuid) from public, anon, authenticated, service_role;

-- Each item of a purchase with the quantity of its live receipts, 0 without one. A receipt that was cancelled or reversed does not count, as in
-- bill_match_evaluate (2221).
create function public.payment_request_received_items(p_procurement_id uuid) returns table (item_id uuid, quantity numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  select i.id, coalesce((select sum(l.quantity) from public.procurement_receipt_lines l join public.procurement_receipts g on g.id = l.receipt_id
                          where l.item_id = i.id and g.procurement_id = i.procurement_id
                            and coalesce(g.erp_docstatus, 1) <> 2 and g.erp_cancelled_at is null                                            -- mut:pr_received_items_live
                            and not exists (select 1 from public.order_receiving_requests q join public.order_receiving_reversals v on v.request_id = q.id where q.receipt_id = g.id)), 0)
    from public.procurement_items i where i.procurement_id = p_procurement_id
$$;
revoke all on function public.payment_request_received_items(uuid) from public, anon, authenticated, service_role;

-- Where the bill of an approved request stands in the connected system, or null while none is expected. The command and the mirrored bill both have
-- the id of the request. amount_differs: the mirrored bill is there, and its total is not the total of the request. not_created: that system refused
-- the command. A held command has an unknown result, so it still waits. The totals are after the withheld tax, as payment_request_link_erp_bill (3268)
-- compares them. They follow the price rule of the request, and the message follows the read rule of external_command_outbox.
create function public.payment_request_bill_push(p_request_id uuid, p_priced boolean) returns jsonb
  language sql stable security definer set search_path = public, pg_temp as $$
  with x as (
    select public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount) + coalesce(r.tax_amount, 0)
             - coalesce((select s.tax_amount from public.payment_request_steps s where s.request_id = r.id and s.step = 'tax' and s.status = 'done' order by s.round desc, s.decided_at desc nulls last limit 1), 0) as request_total,
           (select public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) + coalesce(i.tax_amount, 0) - coalesce(i.withheld_amount, 0) from public.procurement_invoices i
             where i.id = r.id and i.org_id = r.org_id and i.procurement_id = r.procurement_id                                              -- mut:pr_push_mirror
               and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null and i.voided_at is null) as bill_total,
           (select coalesce(o.last_error, '') from public.external_command_outbox o
             where o.org_id = r.org_id and o.domain = 'procurement' and o.pmo_record_id = r.id::text and o.idempotency_key = r.id::text and o.state = 'failed') as failure
      from public.payment_requests r where r.id = p_request_id and r.status = 'approved' and r.bill_state = 'to_push'
  ), y as (
    select x.*, case when x.bill_total <> x.request_total then 'amount_differs' when x.bill_total is null and x.failure is not null then 'not_created' else 'waiting' end as state from x)
  select jsonb_build_object('state', y.state,
      'message', case when y.state = 'not_created' and p_priced and public.auth_role() in ('Admin', 'Executive', 'Project Manager', 'Finance') then nullif(y.failure, '') end,
      'request_total', case when y.state = 'amount_differs' and p_priced then y.request_total end, 'bill_total', case when y.state = 'amount_differs' and p_priced then y.bill_total end)   -- mut:pr_push_prices
    from y
$$;
revoke all on function public.payment_request_bill_push(uuid, boolean) from public, anon, authenticated, service_role;

-- The keys of PaymentRequestDetail that belong to the checks. What the purchase has approved, received and billed needs the price right. The rate of an item
-- line follows the amounts of the request. billed_total leaves the bill of this request out, because this_request is its net amount.
-- seen holds the text of each waiting step, for a person who may decide it. It is a hash over the approved total too, so nobody else gets it.
-- may says what the caller may do now. Each function decides again at the write. The tax of a fast track bill does not need the switch.
-- fast_track_blocked tells a person who holds the fast track step why an approval by them is refused now. tax_choice is who chose the withheld tax: the
-- tax check, or the payer of a fast track bill. received_value_missing: the skip rule is on, and the order has no received value to apply it to.
create or replace function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare r record; p record; v_uid uuid := (select auth.uid()); v_billing boolean := public.billing_officer_key_held((select auth.uid())); v_finance boolean := coalesce((select public.auth_role()) = 'Finance', false) and not public.billing_officer_key_held((select auth.uid()));   -- mut:pr_may_billing
        v_open boolean;
        v_step uuid; v_lines boolean; v_priced boolean; v_net numeric; v_order jsonb; v_blocked text; v_choice jsonb; v_push jsonb; v_first_tax boolean := false; v_may_hold boolean; v_held text[] := '{}'; v_seen jsonb := '{}'; v_items jsonb := '[]';
begin
  select x.id, x.org_id, x.procurement_id, x.status, x.requester_id, x.handling, x.amount, x.tax_treatment, x.tax_amount, x.purchase_made_by_request, x.bill_id, x.bill_state
    into r from public.payment_requests x where x.id = p_request_id;
  select x.id, x.org_id, x.project_id, x.status, x.budget_category, x.currency, x.requested_by_id, x.total_value, x.approved_total_value, x.is_subcontract, x.record_only
    into p from public.procurements x where x.id = r.procurement_id;
  v_open := r.status = 'waiting' and not p_paused;
  v_priced := exists (select 1 from public.payment_request_priced(r.id));
  -- The waiting steps that the caller may decide, asked once for each step, and only for a person who may hold a step at all.
  v_may_hold := v_open and public.payment_request_person_may_hold(v_uid);
  if v_may_hold then
    select (array_agg(s.id order by s.opened_at, s.step) filter (where s.decides = 'holder'))[1],                                                 -- mut:pr_may_decide
           coalesce(array_agg(s.step) filter (where s.decides = 'holder'), '{}'),
           coalesce(jsonb_object_agg(s.id, public.payment_request_step_seen(r.id, s.step)) filter (where s.decides is not null), '{}')             -- mut:pr_seen_decider
      into v_step, v_held, v_seen
      from (select c.*, public.payment_request_decider(r.id, c.step) as decides from public.payment_request_current_steps(r.id) c where c.status = 'waiting') s;
  end if;
  v_lines := v_held && array['documents', 'finance'] and not p.is_subcontract and not p.record_only and public.purchase_match_on(p.id) and not public.domain_externally_owned(r.org_id, 'procurement')
    and case when coalesce((select c.status from public.payment_request_current_steps(r.id) c where c.step = 'documents'), 'not_used') = 'not_used' then 'finance' else 'documents' end = any (v_held);
  v_net := public.payment_request_net(r.amount, r.tax_treatment, r.tax_amount);
  if p.id is not null and not r.purchase_made_by_request and v_net is not null and public.actor_may_see_prices_now() then                  -- mut:pr_order_prices
    v_order := jsonb_build_object('approved_total', p.approved_total_value, 'received_value', public.payment_request_received_value(p.id), 'this_request', v_net, 'currency', p.currency,
      'billed_total', public.payment_request_live_bill_net(p.id) - coalesce((select public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) from public.procurement_invoices i
        where i.id = r.bill_id and i.procurement_id = p.id and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null), 0));   -- mut:pr_order_own
  end if;
  if r.status = 'waiting' and exists (select 1 from public.payment_request_current_steps(r.id) s where s.step = 'fast_track' and s.status = 'waiting' and v_uid = any (s.holder_ids)) then   -- mut:pr_fast_blocked_holder
    v_blocked := case when p_paused then 'paused' when r.requester_id = v_uid then 'own_request'
      when public.payment_request_decider(r.id, 'fast_track') is null then 'not_eligible'
      when public.domain_externally_owned(r.org_id, 'procurement') then 'erp_owned'
      when public.payment_request_purchase_state_refusal(p.id, 'Ordered', r.org_id) is not null then 'purchase_closed'
      -- The decision approves only a purchase that the request made for its own amount. Another purchase needs its own approval first.
      when p.status in ('Draft', 'Requested') and not public.payment_request_approves_purchase(r.purchase_made_by_request, p.total_value, r.amount) then 'purchase_waiting'   -- mut:pr_fast_blocked_waiting
      -- The approval also approves the purchase, so it needs a person whom transition_procurement accepts: never its requester, and a person of its
      -- approval route unless that route is open to every approver. An Admin is not bound to the route.
      when p.status = 'Requested' and (p.requested_by_id = v_uid or ((select public.auth_role()) is distinct from 'Admin' and not exists (
        select 1 from public.spend_approval_route(p.org_id, p.project_id, p.budget_category, public.procurement_request_amount(p.id), p.currency, p.requested_by_id,
                                                  v_uid, public.procurement_submitted_at(p.id), p.id) w
         where w.route = 'flat' or v_uid = any (w.approver_ids)))) then 'needs_purchase_approver' end;                                     -- mut:pr_fast_blocked_approver
  end if;
  if r.handling = 'fast_track' then
    select jsonb_build_object('withheld_type', e.data -> 'withheld_type', 'withheld_amount', case when v_priced then e.data -> 'withheld_amount' end, 'at', e.at, 'by_id', e.actor_id) into v_choice
      from public.payment_request_events e where e.request_id = r.id and e.kind = 'tax_chosen' order by e.at desc, e.id desc limit 1;      -- mut:pr_tax_choice_last
  else
    select jsonb_build_object('withheld_type', s.tax_type, 'withheld_amount', case when v_priced then coalesce(s.tax_amount, 0) end, 'at', s.decided_at, 'by_id', s.decided_by) into v_choice
      from public.payment_request_current_steps(r.id) s where s.step = 'tax' and s.status = 'done';
  end if;
  if v_lines then   -- mut:pr_received_items_viewer
    select coalesce(jsonb_agg(to_jsonb(g) order by g.item_id), '[]') into v_items from public.payment_request_received_items(p.id) g;
  end if;
  -- Each of these reads bills or payments, so it runs only for a request that can have an answer.
  if r.status = 'approved' and r.bill_state = 'to_push' then v_push := public.payment_request_bill_push(r.id, v_priced); end if;
  if r.status = 'approved' and r.handling = 'fast_track' and r.bill_id is not null and not v_billing and coalesce(public.auth_role() in ('Finance', 'Admin'), false) then
    v_first_tax := public.payment_request_erp_reason(r.org_id) is null
      and coalesce(public.payment_request_payer_refusal(r.procurement_id, r.bill_id, v_uid), 'PR_TAX_NOT_CHOSEN') like 'PR\_TAX\_NOT\_CHOSEN%'
      and not exists (select 1 from public.payments y where y.invoice_id = r.bill_id and coalesce(y.status, '') not in ('Cancelled', 'Void')
                         and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null);
  end if;
  return jsonb_build_object(
    'received_items', v_items,
    'bill_push', v_push,
    'tax_choice', v_choice || jsonb_build_object('by_name', (select f.full_name from public.profiles f where f.id = (v_choice ->> 'by_id')::uuid)),
    'received_value_missing', p.id is not null and not r.purchase_made_by_request
      and exists (select 1 from public.payment_request_current_steps(r.id) s where s.step = 'project' and s.status = 'waiting')
      and coalesce((select s.skip_project_approval from public.payment_request_settings s where s.org_id = r.org_id), false) and public.payment_request_received_value(p.id) = 0,   -- mut:pr_value_missing
    'match_lines', coalesce((select jsonb_agg(to_jsonb(m) || case when v_priced then '{}'::jsonb else '{"rate": null}'::jsonb end order by m.item_id)   -- mut:pr_lines_prices
                               from public.payment_request_match_lines m where m.request_id = r.id), '[]'::jsonb),
    'similar_bills', public.payment_request_similar_bills(r.id), 'order_comparison', v_order,
    'seen', v_seen,
    'may', jsonb_build_object('decide_step_id', v_step, 'fast_track_blocked', v_blocked, 'record_match_lines', coalesce(v_lines, false),
      'take_over', v_finance and not p_paused and r.status = 'returned' and not coalesce(public.is_active_member(r.requester_id), false),
      'link_order', v_finance and not p_paused and r.status in ('waiting', 'returned') and r.purchase_made_by_request,
      'move_route', v_may_hold and v_uid = any (public.payment_request_step_holders(r.id, 'fast_track')) and (r.handling = 'fast_track'
        or coalesce((select s.fast_track_enabled from public.payment_request_settings s where s.org_id = r.org_id), false) and not public.domain_externally_owned(r.org_id, 'procurement')),
      'set_first_payment_tax', v_first_tax));
end $$;
