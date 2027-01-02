-- Payment requests, second story: the move between the normal route and the fast track, and the withheld tax of a fast track bill.
-- The fast track check itself is a step that payment_request_decide (3241) decides.
-- A move keeps every earlier decision. The steps that wait on the route that is left become not_used.
-- A fast track bill holds no withheld tax until somebody who may pay it chooses one, or none. tax_confirmed_at says when. The choice does not need
-- the switch: a bill of the time before the switch went off is still paid. A connected system that owns purchases still refuses it.
-- Test: supabase/tests/3242_payment_request_fast_track.test.sql. Rollback: rollback/3242_payment_request_fast_track_down.sql.
-- drops: payment_request_move_route(uuid,text,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_set_first_payment_tax(uuid,text,numeric) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_detail_checks(uuid,boolean) | "language sql stable set search_path = public, pg_temp as $$" | the body of 3235 answers no check
-- drops: payment_request_detail_checks(uuid,boolean) | "select jsonb_build_object('match_lines', '[]'::jsonb, 'similar_bills', '[]'::jsonb, 'order_comparison', null," | each key now has its value
-- drops: payment_request_detail_checks(uuid,boolean) | "'may', jsonb_build_object('decide_step_id', null, 'record_match_lines', false, 'take_over', false, 'link_order', false, 'move_route', false, 'set_first_payment_tax', false))" | the rules of the writes
-- drops: payment_request_fast_track_bills() | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body

-- ── payment_request_move_route ─────────────────────────────────────────────────────────────────────
create or replace function public.payment_request_move_route(p_request_id uuid, p_handling text, p_reason text) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_reason text := nullif(btrim(p_reason), ''); r public.payment_requests; v_opened text[] := '{}'; v_on boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if p_handling is null or p_handling not in ('normal', 'urgent', 'fast_track') then raise exception 'unknown handling' using errcode = '22023'; end if;
  if not public.payment_request_actor_reads(p_request_id) then raise exception 'request not found' using errcode = 'P0002'; end if;
  r := public.payment_request_lock(p_request_id);
  if not ((select auth.uid()) = any (public.payment_request_step_holders(r.id, 'fast_track'))) then                                                       -- mut:pr_move_holder
    raise exception 'PR_NOT_HOLDER: only a person who may do the fast track check moves a request' using errcode = '42501'; end if;
  if r.status <> 'waiting' or (r.handling = 'fast_track') = (p_handling = 'fast_track') then                                                -- mut:pr_move_state
    raise exception 'PR_BAD_STATE: this request cannot move to that route' using errcode = '23514'; end if;
  if v_reason is null then raise exception 'PR_REASON_REQUIRED: write why the route changes' using errcode = '23514'; end if;                -- mut:pr_move_reason
  if p_handling = 'fast_track' then
    select st.fast_track_enabled into v_on from public.payment_request_settings st where st.org_id = r.org_id;
    if not coalesce(v_on, false) then raise exception 'PR_FAST_OFF: the fast track is off in this organisation' using errcode = '23514'; end if;  -- mut:pr_move_off
    if public.domain_externally_owned(r.org_id, 'procurement') then                                                                         -- mut:pr_move_erp
      raise exception 'PR_FAST_ERP: the fast track is not available while a connected system owns purchases' using errcode = '23514'; end if;
  end if;
  update public.payment_requests set handling = p_handling, handling_reason = case when p_handling <> 'normal' then v_reason end, updated_at = now() where id = r.id;
  perform public.payment_request_log(r.id, 'route_changed', v_reason, jsonb_build_object('from', r.handling, 'to', p_handling));
  v_opened := public.payment_request_open_next(r.id, true);
  perform public.payment_request_notify(r.id, array[r.requester_id], 'The route of your payment request changed', v_reason);
  perform public.payment_request_refresh_readers(r.id);
  return jsonb_build_object('request_id', r.id, 'handling', p_handling, 'opened_steps', to_jsonb(v_opened));
end $$;

-- ── payment_request_set_first_payment_tax ──────────────────────────────────────────────────────────
create or replace function public.payment_request_set_first_payment_tax(p_invoice_id uuid, p_withheld_type text default null, p_withheld_amount numeric default 0) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare i public.procurement_invoices; r public.payment_requests; v_reason text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  v_reason := public.payment_request_erp_reason((select public.auth_org_id()));                                                            -- mut:pr_first_tax_erp
  if v_reason is not null then raise exception '%', v_reason using errcode = 'P0001'; end if;
  if not coalesce((select public.auth_role()) in ('Finance', 'Admin'), false) then raise exception 'not authorized' using errcode = '42501'; end if;  -- mut:pr_first_tax_role
  perform public.payment_request_refuse_billing_officer('chooses the withheld tax of a payment');                                           -- mut:pr_first_tax_billing
  select * into i from public.procurement_invoices x where x.id = p_invoice_id and x.org_id = (select public.auth_org_id());               -- mut:pr_first_tax_org
  if i.id is null then raise exception 'bill not found' using errcode = 'P0002'; end if;
  perform 1 from public.procurements p where p.id = i.procurement_id for update;
  select * into r from public.payment_requests x where x.id = i.payment_request_id for update;
  select * into i from public.procurement_invoices x where x.id = p_invoice_id for update;
  v_reason := public.payment_request_payer_refusal(i.procurement_id, i.id, auth.uid());                                                     -- mut:pr_first_tax_payer
  if v_reason is not null and v_reason not like 'PR\_TAX\_NOT\_CHOSEN%' then
    raise exception '%', v_reason using errcode = case when v_reason like 'PR\_PAYER%' then '42501' else '23514' end; end if;
  if r.id is null or r.handling <> 'fast_track' or i.voided_at is not null or coalesce(i.erp_docstatus, 1) = 2 or i.erp_cancelled_at is not null then  -- mut:pr_first_tax_fast
    raise exception 'PR_BAD_STATE: this is not a fast track bill' using errcode = '23514'; end if;
  -- A payment without a bill covers this bill too, when it was recorded after the bill.
  if exists (select 1 from public.payments y where y.procurement_id = i.procurement_id
                and (y.invoice_id = i.id or (y.invoice_id is null and y.created_at >= i.created_at))
                and coalesce(y.status, '') not in ('Cancelled', 'Void') and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null) then  -- mut:pr_first_tax_paid
    raise exception 'PR_BAD_STATE: this bill has a payment' using errcode = '23514'; end if;
  perform public.payment_request_assert_tax(p_withheld_type, p_withheld_amount, i.amount);
  update public.procurement_invoices set withheld_amount = coalesce(p_withheld_amount, 0), withheld_pph_type = p_withheld_type where id = i.id;
  update public.payment_requests set tax_confirmed_at = now(), updated_at = now() where id = r.id;
  perform public.payment_request_log(r.id, 'tax_chosen', null,
    jsonb_build_object('invoice_id', i.id, 'withheld_type', p_withheld_type, 'withheld_amount', coalesce(p_withheld_amount, 0)));
end $$;

-- ── payment_request_fast_track_bills ───────────────────────────────────────────────────────────────
-- Unpaid: the paid payments of the bill are below its amount with tax less the withheld tax, and no later payment covers the whole purchase.
-- The estimate is the default rate of the supplier on the net, as suggestWithheld in vendorWithholding.ts.
create or replace function public.payment_request_fast_track_bills() returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare v_org uuid; v_prices boolean;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  if not coalesce((select public.auth_role()) in ('Finance', 'Executive', 'Admin'), false) then raise exception 'not authorized' using errcode = '42501'; end if;  -- mut:pr_bills_role
  v_org := public.auth_org_id();
  v_prices := coalesce(public.actor_may_see_prices_now(), false);
  return (select coalesce(jsonb_agg(jsonb_build_object('invoice_id', b.id, 'procurement_id', b.procurement_id, 'request_id', b.request_id, 'number', b.number,
             'tax_confirmed', b.tax_confirmed_at is not null,
             'estimated_withheld', case when v_prices then round(b.net * b.default_pph_rate / 100, 2) end,                                  -- mut:pr_bills_estimate
             'estimated_withheld_type', case when v_prices then b.default_pph_type end) order by b.created_at, b.id), '[]')
            from (select i.id, i.procurement_id, r.id as request_id, r.number, r.tax_confirmed_at, i.created_at, c.default_pph_rate, c.default_pph_type,
                         public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) as net
                    from public.payment_requests r
                    join public.procurement_invoices i on i.payment_request_id = r.id
                    left join public.companies c on c.id = r.supplier_id
                   where r.org_id = v_org and r.handling = 'fast_track' and r.status = 'approved'                                           -- mut:pr_bills_fast
                     and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                     and not exists (select 1 from public.payments y where y.procurement_id = i.procurement_id and y.invoice_id is null and y.status = 'Paid'
                                        and y.created_at >= i.created_at and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null)
                     and coalesce((select sum(y.amount) from public.payments y where y.invoice_id = i.id and y.status = 'Paid'
                                      and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null), 0)
                         < i.amount + case when i.tax_treatment = 'exclusive' then coalesce(i.tax_amount, 0) else 0 end - coalesce(i.withheld_amount, 0)  -- mut:pr_bills_unpaid
                   order by i.created_at, i.id limit 1001) b);
end $$;

-- ── payment_request_detail_checks ──────────────────────────────────────────────────────────────────
-- The keys of PaymentRequestDetail that belong to the checks. may says what the caller may do now, by the conditions of the write functions of 3241 and
-- of this file, and each write decides again. While payment requests are paused only the tax of a fast track bill can be chosen.
create or replace function public.payment_request_detail_checks(p_request_id uuid, p_paused boolean) returns jsonb
  language plpgsql stable set search_path = public, pg_temp as $$
declare r public.payment_requests; p public.procurements; v_uid uuid := auth.uid(); v_role text := (select public.auth_role())::text; v_finance boolean; v_erp boolean; v_step uuid; v_lines text; v_why text;
begin
  select * into r from public.payment_requests x where x.id = p_request_id;
  select * into p from public.procurements x where x.id = r.procurement_id;
  v_finance := v_role = 'Finance' and not public.billing_officer_key_held(v_uid);                                                           -- mut:pr_may_billing
  v_erp := public.domain_externally_owned(r.org_id, 'procurement');
  select s.id into v_step from public.payment_request_current_steps(r.id) s
   where r.status = 'waiting' and s.status = 'waiting' and not p_paused and r.requester_id is distinct from v_uid                           -- mut:pr_may_decide
     and v_uid = any (s.holder_ids) and public.payment_request_person_may_decide(s.step, v_uid)
   order by array_position(array['fast_track', 'project', 'documents', 'tax', 'finance'], s.step) limit 1;
  select case when coalesce((select c.status from public.payment_request_current_steps(r.id) c where c.step = 'documents'), 'not_used') = 'not_used'
              then 'finance' else 'documents' end into v_lines;
  v_why := case when r.bill_id is not null then public.payment_request_payer_refusal(r.procurement_id, r.bill_id, v_uid) end;
  return jsonb_build_object(
    'match_lines', coalesce((select jsonb_agg(to_jsonb(m) order by m.item_id) from public.payment_request_match_lines m where m.request_id = r.id
                               and exists (select 1 from public.payment_request_priced(r.id))), '[]'::jsonb),                               -- mut:pr_detail_lines
    'similar_bills', public.payment_request_similar_bills(r.id),                                                                            -- mut:pr_detail_similar
    'order_comparison', null,
    'may', jsonb_build_object(
      'decide_step_id', v_step,
      'record_match_lines', not p_paused and r.status = 'waiting' and p.id is not null and not v_erp and not coalesce(p.is_subcontract or p.record_only, false)
        and public.purchase_match_on(p.id) and public.payment_request_person_may_decide(v_lines, v_uid)
        and exists (select 1 from public.payment_request_current_steps(r.id) c where c.step = v_lines and c.status = 'waiting' and v_uid = any (c.holder_ids)),
      'take_over', coalesce(v_finance, false) and not p_paused and r.status = 'returned' and not coalesce(public.is_active_member(r.requester_id), false),
      'link_order', coalesce(v_finance, false) and not p_paused and r.status in ('waiting', 'returned') and r.purchase_made_by_request,
      'move_route', not p_paused and r.status = 'waiting' and coalesce(v_uid = any (public.payment_request_step_holders(r.id, 'fast_track')), false)
        and (r.handling = 'fast_track' or not v_erp and coalesce((select st.fast_track_enabled from public.payment_request_settings st where st.org_id = r.org_id), false)),
      'set_first_payment_tax', r.handling = 'fast_track' and r.bill_id is not null and coalesce(v_finance or v_role = 'Admin', false)
        and not public.billing_officer_key_held(v_uid) and public.payment_request_erp_reason(r.org_id) is null and (v_why is null or v_why like 'PR\_TAX\_NOT\_CHOSEN%')
        and exists (select 1 from public.procurement_invoices i where i.id = r.bill_id and i.voided_at is null and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
                       and not exists (select 1 from public.payments y where y.procurement_id = i.procurement_id
                                          and (y.invoice_id = i.id or (y.invoice_id is null and y.created_at >= i.created_at))
                                          and coalesce(y.status, '') not in ('Cancelled', 'Void') and coalesce(y.erp_docstatus, 1) <> 2 and y.erp_cancelled_at is null))));
end $$;
