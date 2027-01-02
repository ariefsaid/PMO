-- Payment lists, third story: Finance or an Admin pays one line of a decided list, all of it or a part.
-- A bill is paid on its own payment row. The purchase is never moved by a Paid transition: its status follows from its records, as with every payment.
-- Order of the steps: the purchase row is locked before the list row and before the open amount is read, so two people cannot pay one amount twice.
-- Each payment is checked for the payer rules, the purchase gates, the person who approved the amount and the approved amount itself. The checks that
-- hang on the purchase are repeated here because a second bill is often paid when the purchase has already moved on.
-- A claim is paid in full by transition_expense_claim, with its own refusals. It records the day of the organisation as the day of the payment.
-- drops: payment_list_record_payment(uuid,date,text,numeric) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3252_payment_list_record_payment.test.sql. Rollback: rollback/3252_payment_list_record_payment_down.sql.

-- Why p_actor may not pay this bill now, as CODE: sentence, or null. The detail of a list shows the same answer on the line before the payment.
create function public.payment_list_pay_refusal(p_org uuid, p_procurement_id uuid, p_invoice_id uuid, p_actor uuid) returns text
  language plpgsql stable set search_path = public, pg_temp as $$
declare v_why text; v_bill_currency text; v_currency text; v_approved numeric;
begin
  v_why := public.payment_request_payer_refusal(p_procurement_id, p_invoice_id, p_actor);                                             -- mut:pay_payer
  if v_why is not null then return v_why; end if;
  v_why := public.payment_request_purchase_state_refusal(p_procurement_id, 'Paid', p_org);                                            -- mut:pay_gate
  if v_why is not null then return v_why; end if;
  v_why := public.procurement_payment_allowed(p_procurement_id);                                                                      -- mut:pay_allowed
  if v_why is not null then return 'PR_GATE: ' || v_why; end if;
  if public.procurement_amount_approver(p_procurement_id, p_actor) then                                                               -- mut:pay_approver
    return 'PR_PAYER_APPROVER: the person who approved the amount of the purchase does not pay it';
  end if;
  select i.currency, p.currency, p.approved_total_value into v_bill_currency, v_currency, v_approved
    from public.procurement_invoices i join public.procurements p on p.id = i.procurement_id where i.id = p_invoice_id;
  if v_bill_currency is distinct from v_currency then                                                                                -- mut:pay_currency
    return 'PR_CURRENCY: the bill and its purchase have different currencies';
  end if;
  if v_approved is not null and not coalesce((select c.ok from public.procurement_payment_within_ceiling(p_procurement_id) c), false) then   -- mut:pay_ceiling
    return 'PR_ABOVE_APPROVED: the bills of the purchase are above its approved amount';
  end if;
  return null;
end $$;
revoke all on function public.payment_list_pay_refusal(uuid, uuid, uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_list_record_payment(p_line_id uuid, p_date date, p_reference text, p_amount numeric) returns jsonb
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  v_org uuid := (select public.auth_org_id()); v_uid uuid := (select auth.uid()); v_reference text := nullif(btrim(p_reference), '');
  v_list public.payment_lists; v_line public.payment_list_lines; v_bill public.procurement_invoices; v_purchase public.procurements;
  v_fact record; v_payment uuid; v_paid_at timestamptz; v_why text; v_open numeric; v_status text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  if coalesce((select public.auth_role())::text, '') not in ('Finance', 'Admin') then                                                 -- mut:pay_role
    raise exception 'only Finance or an Admin records a payment' using errcode = '42501';
  end if;
  if p_date is null then raise exception 'a payment needs a date' using errcode = '22023'; end if;
  if p_amount is null or not (p_amount > 0 and p_amount < 'Infinity'::numeric) or p_amount <> round(p_amount, 2) then                  -- mut:pay_amount
    raise exception 'a payment needs an amount above zero with at most two decimals' using errcode = '22023';
  end if;
  if char_length(v_reference) > 200 then raise exception 'a reference has at most 200 characters' using errcode = '22023'; end if;

  select * into v_line from public.payment_list_lines l where l.id = p_line_id and l.org_id = v_org;
  if v_line.source_kind = 'bill' then
    select p.* into v_purchase from public.procurements p
     where p.id = (select i.procurement_id from public.procurement_invoices i where i.id = v_line.source_id) for update;              -- mut:pay_lock
  end if;
  v_list := public.payment_list_lock(v_line.list_id, array['draft', 'recalled', 'sent', 'decided', 'ready', 'done', 'cancelled']);
  if not public.payment_list_may_read(v_list) then raise exception 'payment list line not found' using errcode = 'P0002'; end if;     -- mut:pay_reader
  select * into v_line from public.payment_list_lines l where l.id = p_line_id;
  if v_list.status = 'sent' or v_line.active and v_line.decision is null then                                                         -- mut:pay_undecided
    raise exception 'PR_LIST_NOT_DECIDED: the payment list is not decided yet' using errcode = '23514';
  end if;
  if v_line.decision = 'not_now' then                                                                                                -- mut:pay_not_now
    raise exception 'PR_LIST_NOT_PAY: this line is marked Not now' using errcode = '23514';
  end if;
  if v_list.status <> 'ready' or not v_line.active then                                                                              -- mut:pay_state
    raise exception 'PR_LIST_STATE: the payment list or its line takes no payment now' using errcode = '23514',
      detail = jsonb_build_object('status', v_list.status)::text;
  end if;

  select * into v_fact from public.payment_list_item_facts(v_org, case when v_line.source_kind = 'bill' then array[v_line.source_id] end,
                                                           case when v_line.source_kind = 'claim' then array[v_line.source_id] end);
  if v_line.source_kind = 'claim' then
    if p_amount > v_fact.open_amount then                                                                                            -- mut:pay_claim_over
      raise exception 'PR_BILL_OVER_OPEN: the amount is above the open amount' using errcode = '23514',
        detail = jsonb_build_object('open_amount', v_fact.open_amount::text)::text;
    elsif p_amount < v_fact.open_amount then                                                                                         -- mut:pay_claim_full
      raise exception 'an expense claim is paid in full' using errcode = '22023';
    end if;
    perform public.transition_expense_claim(v_line.source_id, 'Paid', null, v_reference);
    v_open := 0; v_paid_at := now();
  else
    select * into v_bill from public.procurement_invoices i where i.id = v_line.source_id;
    v_why := public.payment_list_pay_refusal(v_org, v_purchase.id, v_bill.id, v_uid);                                                 -- mut:pay_refusal
    if v_why is not null then
      raise exception '%', v_why using errcode = case when split_part(v_why, ':', 1) in ('PR_PAYER_REQUESTER', 'PR_PAYER_APPROVER') then '42501' else '23514' end;
    end if;
    if p_amount > v_fact.open_amount then                                                                                            -- mut:pay_over
      raise exception 'PR_BILL_OVER_OPEN: the amount is above the open amount' using errcode = '23514',
        detail = jsonb_build_object('open_amount', v_fact.open_amount::text)::text;
    end if;
    v_payment := (public.create_payment(v_purchase.id, v_bill.id, v_reference, 'Scheduled', p_date, p_amount)).id;
    update public.payments set status = 'Paid' where id = v_payment;                      -- the payment triggers run here: the hold and the back-charges
    v_open := public.payment_request_bill_open_amount(v_bill.id);
    v_paid_at := p_date::timestamp at time zone coalesce((select o.default_timezone from public.organizations o where o.id = v_org), 'UTC');
  end if;

  update public.payment_list_lines
     set payment_id = coalesce(v_payment, payment_id), reference = v_reference, active = v_open > 0,                                  -- mut:pay_active
         paid_at = case when v_open > 0 then null else v_paid_at end
   where id = v_line.id;
  perform public.payment_list_log(v_org, v_list.id, v_line.id, 'line_paid', null, jsonb_build_object('payment_id', v_payment, 'date', p_date, 'reference', v_reference, 'amount', p_amount));
  if v_open <= 0 and v_fact.request_id is not null then
    perform public.notify_workflow_user(v_org, v_fact.requester_id, 'Your payment request was paid', null, 'info', 'payment_request', v_fact.request_id, v_fact.request_number);
  end if;
  v_status := public.payment_list_finish(v_org, v_list.id);
  return jsonb_build_object('payment_id', v_payment, 'line_open_amount', v_open, 'list_status', v_status);
end $$;
