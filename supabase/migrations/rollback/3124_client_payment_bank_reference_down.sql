-- Rollback of 3124: the receipt writers as they were before it (0731, with the changes of 1530 and 2690), without the bank reference argument.
-- A reference already stored stays in incoming_payments.reference_number.
drop function public.record_native_receipt(uuid, numeric, numeric, numeric, text, date, text);
drop function public.record_native_on_account_receipt(uuid, numeric, numeric, numeric, text, date, uuid, text);

create or replace function public.record_native_receipt(
  p_sales_invoice_id        uuid,
  p_amount                  numeric default null,
  p_received_amount         numeric default null,
  p_withheld_amount         numeric default null,
  p_withholding_slip_number text    default null,
  p_date                    date    default null
) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_si       public.sales_invoices%rowtype;
  v_role     user_role := public.auth_role();
  v_withheld numeric   := coalesce(p_withheld_amount, 0);
  v_amount   numeric;
  v_received numeric;
  v_today    date;
  v_id       uuid      := gen_random_uuid();
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role, ownership and org re-assertions MUST stay — a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  perform public.assert_feature_on(public.auth_org_id(), 'revenue');
  select * into v_si from public.sales_invoices where id = p_sales_invoice_id for update;
  if not found then
    raise exception 'sales invoice not found' using errcode = 'P0002';
  end if;
  if v_si.org_id is distinct from public.auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can record a customer receipt' using errcode = '42501';
  end if;
  if not v_si.pmo_native then
    raise exception 'receipts for an ERP invoice are recorded in the ERP' using errcode = 'P0001', detail = 'not-pmo-native';
  end if;
  if public.domain_externally_owned(v_si.org_id, 'revenue') then
    raise exception 'customer invoices for this organisation are raised in the connected ERP, not in PMO'
      using errcode = '42501', detail = 'erp-owns-revenue';
  end if;
  if v_si.status is distinct from 'Unpaid' then
    raise exception 'a receipt can be recorded only against an approved invoice that is not fully paid'
      using errcode = 'P0001', detail = 'invoice-not-receivable';
  end if;

  -- DD-NAR-17: the payment date is stated by the caller, never later than today in the org's time zone and never
  -- before the invoice's own date.
  v_today := public.native_org_today(v_si.org_id);
  if p_date is null then
    raise exception 'a receipt needs its payment date' using errcode = '23502', detail = 'payment-date-missing';
  end if;
  if p_date > v_today then
    raise exception 'the payment date cannot be in the future' using errcode = '23514', detail = 'payment-date-future';
  end if;
  if p_date < v_si.invoice_date then
    raise exception 'the payment date cannot be before the invoice date' using errcode = '23514', detail = 'payment-date-before-invoice';
  end if;

  -- DD-NAR-17: no amount stated settles what is outstanding (the restated balance); a different amount (less or
  -- more) is recorded as given. Every figure is bounded below the numeric(14,2) ceiling, as create bounds its total.
  v_amount := coalesce(p_amount, (public.native_invoice_restate(p_sales_invoice_id)).erp_outstanding_amount);
  if not coalesce(v_amount > 0 and v_amount < 1000000000000 and v_amount = round(v_amount, 2), false) then
    raise exception 'the receipt amount must be a positive number with at most 2 decimals' using errcode = '23514', detail = 'receipt-amount-invalid';
  end if;
  if not coalesce(v_withheld >= 0 and v_withheld < 1000000000000 and v_withheld = round(v_withheld, 2), false) then
    raise exception 'the tax withheld must be zero or more with at most 2 decimals' using errcode = '23514', detail = 'withheld-amount-invalid';
  end if;
  v_received := coalesce(p_received_amount, v_amount - v_withheld);
  if not coalesce(v_received >= 0 and v_received = round(v_received, 2) and v_received + v_withheld = v_amount, false) then
    raise exception 'cash received plus tax withheld must equal the amount settled' using errcode = '23514', detail = 'receipt-split-mismatch';
  end if;
  if v_withheld > 0 and nullif(btrim(p_withholding_slip_number), '') is null then
    raise exception 'tax withheld needs its withholding-slip number' using errcode = '23514', detail = 'withholding-slip-missing';
  end if;

  insert into public.incoming_payments
    (id, org_id, customer_id, sales_invoice_id, date, amount, received_amount, withheld_amount,
     withholding_slip_number, currency, status, pmo_native, pmo_number)
  values
    (v_id, v_si.org_id, v_si.customer_id, p_sales_invoice_id, p_date, v_amount, v_received, v_withheld,
     nullif(btrim(p_withholding_slip_number), ''), v_si.currency, 'Paid', true,
     public.native_revenue_doc_number(v_si.org_id, 'RCV', v_today));
  -- 0731: the invoice's settled figure is its live allocations, so the direct receipt allocates its whole amount to its own invoice.
  insert into public.incoming_payment_allocations
    (org_id, incoming_payment_id, sales_invoice_id, amount, cash_amount, withheld_amount, currency, request_id, created_by)
  values
    (v_si.org_id, v_id, p_sales_invoice_id, v_amount, v_received, v_withheld, v_si.currency, v_id, auth.uid());

  perform public.native_invoice_restate(p_sales_invoice_id);
  return v_id;
end; $$;
revoke all on function public.record_native_receipt(uuid, numeric, numeric, numeric, text, date) from public, anon;
grant execute on function public.record_native_receipt(uuid, numeric, numeric, numeric, text, date) to authenticated;
comment on function public.record_native_receipt(uuid, numeric, numeric, numeric, text, date) is
  '#784 FR-NAR-007 / DD-NAR-17: records a customer receipt (payment date required, not in the future, not before the invoice date; amount defaults to the balance) against an Unpaid PMO invoice; restates the balance (never below zero) and the overpaid figure; Paid at zero.';

create or replace function public.record_native_on_account_receipt(
  p_customer_id             uuid,
  p_amount                  numeric,
  p_received_amount         numeric default null,
  p_withheld_amount         numeric default null,
  p_withholding_slip_number text    default null,
  p_date                    date    default null,
  p_receipt_id              uuid    default null
) returns uuid
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org      uuid      := public.auth_org_id();
  v_uid      uuid      := auth.uid();
  v_role     user_role := public.auth_role();
  v_withheld numeric   := coalesce(p_withheld_amount, 0);
  v_received numeric;
  v_today    date;
  v_id       uuid      := coalesce(p_receipt_id, gen_random_uuid());
  v_slip     text      := nullif(btrim(p_withholding_slip_number), '');
  v_ex       public.incoming_payments%rowtype;
  v_cnt      int;
begin
  perform public.assert_not_light();
  -- SECURITY: membership, role and org re-assertions MUST stay — a SECURITY DEFINER body bypasses RLS.
  perform public.assert_is_active_member();
  perform public.assert_feature_on(v_org, 'revenue');
  if v_role is null or v_role not in ('Admin','Finance') then
    raise exception 'only Finance or an Admin can record a customer receipt' using errcode = '42501';
  end if;
  -- Serialise with an ERP take-over of revenue BEFORE reading who owns it (the create_native_sales_invoice lock).
  perform 1 from public.organizations o where o.id = v_org for share;
  if public.domain_externally_owned(v_org, 'revenue') then
    raise exception 'customer invoices for this organisation are raised in the connected ERP, not in PMO'
      using errcode = '42501', detail = 'erp-owns-revenue';
  end if;
  if not exists (select 1 from public.companies c where c.id = p_customer_id and c.org_id = v_org and c.type = 'Client') then
    raise exception 'customer not found' using errcode = 'P0002';
  end if;

  v_today := public.native_org_today(v_org);
  if p_date is null then
    raise exception 'a receipt needs its payment date' using errcode = '23502', detail = 'payment-date-missing';
  end if;
  if p_date > v_today then
    raise exception 'the payment date cannot be in the future' using errcode = '23514', detail = 'payment-date-future';
  end if;
  if not coalesce(p_amount > 0 and p_amount < 1000000000000 and p_amount = round(p_amount, 2), false) then
    raise exception 'the receipt amount must be a positive number with at most 2 decimals' using errcode = '23514', detail = 'receipt-amount-invalid';
  end if;
  if not coalesce(v_withheld >= 0 and v_withheld < 1000000000000 and v_withheld = round(v_withheld, 2), false) then
    raise exception 'the tax withheld must be zero or more with at most 2 decimals' using errcode = '23514', detail = 'withheld-amount-invalid';
  end if;
  v_received := coalesce(p_received_amount, p_amount - v_withheld);
  if not coalesce(v_received >= 0 and v_received = round(v_received, 2) and v_received + v_withheld = p_amount, false) then
    raise exception 'cash received plus tax withheld must equal the amount settled' using errcode = '23514', detail = 'receipt-split-mismatch';
  end if;
  if v_withheld > 0 and v_slip is null then
    raise exception 'tax withheld needs its withholding-slip number' using errcode = '23514', detail = 'withholding-slip-missing';
  end if;

  -- Idempotency: the same id and payload returns the receipt; the same id with another payload is refused; an id that is
  -- another org's is refused without saying whose it is.
  -- Unlocked read first (a replay burns no document number); the insert is on conflict do nothing, so two simultaneous
  -- identical calls both end in the compare below, never a unique violation.
  select * into v_ex from public.incoming_payments where id = v_id;
  if not found then
    insert into public.incoming_payments
      (id, org_id, customer_id, sales_invoice_id, date, amount, received_amount, withheld_amount,
       withholding_slip_number, status, pmo_native, pmo_number)
    values
      (v_id, v_org, p_customer_id, null, p_date, p_amount, v_received, v_withheld, v_slip, 'Paid', true,
       public.native_revenue_doc_number(v_org, 'RCV', v_today))   -- currency: the org's, stamped by the 0187 trigger
    on conflict (id) do nothing;
    get diagnostics v_cnt = row_count;
    if v_cnt = 0 then
      select * into v_ex from public.incoming_payments where id = v_id;
    end if;
  end if;
  if v_ex.id is not null then
    if v_ex.org_id is distinct from v_org then
      raise exception 'not authorized' using errcode = '42501';
    end if;
    if v_ex.pmo_native and v_ex.sales_invoice_id is null and v_ex.cancelled_at is null
       and v_ex.customer_id = p_customer_id and v_ex.amount = p_amount and v_ex.received_amount = v_received
       and v_ex.withheld_amount = v_withheld and v_ex.withholding_slip_number is not distinct from v_slip and v_ex.date = p_date then
      return v_id;
    end if;
    raise exception 'this receipt id was already used for a different receipt' using errcode = 'P0001', detail = 'request-id-reused';
  end if;

  perform public.log_audit('incoming_payment.on_account', v_org, v_uid, v_id,
    jsonb_build_object('customer_id', p_customer_id, 'amount', p_amount, 'received_amount', v_received, 'withheld_amount', v_withheld));
  return v_id;
end; $$;
revoke all on function public.record_native_on_account_receipt(uuid, numeric, numeric, numeric, text, date, uuid) from public, anon;
grant execute on function public.record_native_on_account_receipt(uuid, numeric, numeric, numeric, text, date, uuid) to authenticated;
