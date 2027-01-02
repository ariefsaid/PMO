-- Payment requests: one supplier invoice is entered once.
-- payment_request_assert_no_duplicate_invoice finds every request and every live bill of the organisation with the same supplier and number, in any
-- letter case, and asks payment_request_duplicate_blocks (3231) for each. That function is the only place of the rule.
--   An invoice is the same when payment_request_invoice_key (3230) is: by the supplier record, or by the supplier name when one side has no record yet.
--   A bill of the same purchase without a supplier counts as well.
--   A live bill is not voided, not cancelled in the ERP and not on a rejected or cancelled purchase. An approved request is known by its bill; only while it waits for an ERP bill does it
--   count itself. An imported request is history and does not count.
--   The lock is on organisation and number, without the supplier, because a supplier can be a record on one side and a name on the other.
--   The purchase row is locked before it (the lock order of the epic), so a bill and a send on one purchase cannot wait for each other.
-- create_procurement_invoice (2953 body, four lines added and one test wrapped in a select) asks it before the insert, so capture_vendor_invoice and capture_subcontract_vendor_invoice
-- are covered too. It does nothing in an organisation whose payment requests are off, for a blank number, for a purchase with no supplier, and for a
-- row of a registered import run. ERP mirror rows and the bulk history import do not pass here.
-- drops: payment_request_assert_no_duplicate_invoice(uuid,uuid,text,text,uuid,text,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_duplicate_active(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: create_procurement_invoice(uuid,procurement_invoice_status,date,text,numeric,text,uuid,timestamptz,text,numeric,numeric,text,integer,integer,text,numeric,text) | "if v_org is distinct from auth_org_id()" | the same test, asked once (check:slow-sql)
-- Test: supabase/tests/3236_payment_request_duplicate_invoice.test.sql. Rollback: rollback/3236_payment_request_duplicate_invoice_down.sql.

create index procurement_invoices_reference_number on public.procurement_invoices (org_id, (lower(btrim(reference_number)))) where reference_number is not null;

create or replace function public.payment_request_duplicate_active(p_org uuid) returns boolean
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return coalesce((select o.payment_requests_enabled from public.organizations o where o.id = p_org), false);                           -- mut:duplicate_active
end $$;

create or replace function public.payment_request_assert_no_duplicate_invoice(p_org uuid, p_supplier_id uuid, p_new_supplier_name text, p_invoice_number text, p_procurement_id uuid, p_route text, p_except_request_id uuid default null) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_number text := lower(nullif(btrim(p_invoice_number), '')); v_key text := public.payment_request_invoice_key(p_supplier_id, p_new_supplier_name, p_invoice_number); v_name text; m record; v_answer text; v_shown text;
begin
  if v_number is null or not public.payment_request_duplicate_active(p_org) then return; end if;
  v_name := lower(btrim(coalesce((select c.name from public.companies c where c.id = p_supplier_id and c.org_id = p_org), p_new_supplier_name)));
  if p_supplier_id is null and nullif(v_name, '') is null then return; end if;
  perform 1 from public.procurements p where p.id = p_procurement_id for update;
  perform pg_advisory_xact_lock(hashtextextended('payment-request-invoice:' || p_org::text || ':' || v_number, 0));                     -- mut:duplicate_lock
  for m in
    select x.kind, x.state, x.request_id, x.number, x.procurement_id from (
      select 'request' as kind, r.status as state, r.id as request_id, r.number, r.procurement_id, r.supplier_id, r.new_supplier_name, r.invoice_number
        from public.payment_requests r
       where r.org_id = p_org and r.id is distinct from p_except_request_id
         and (r.status in ('draft', 'waiting', 'returned', 'rejected', 'cancelled') or r.status = 'approved' and r.bill_id is null)
      union all
      select 'bill', 'live', null, null, i.procurement_id, p.vendor_id, null, i.reference_number
        from public.procurement_invoices i join public.procurements p on p.id = i.procurement_id
       where i.org_id = p_org and lower(btrim(i.reference_number)) = v_number and i.voided_at is null                                   -- mut:duplicate_live
         and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null
         and p.status not in ('Rejected', 'Cancelled')) x                                                                               -- mut:duplicate_closed
      left join public.companies c on c.id = x.supplier_id
     where public.payment_request_invoice_key(x.supplier_id, x.new_supplier_name, x.invoice_number) = v_key                             -- mut:duplicate_case
        or (x.supplier_id is null or p_supplier_id is null)
           and public.payment_request_invoice_key(null, coalesce(c.name, x.new_supplier_name), x.invoice_number) = public.payment_request_invoice_key(null, v_name, p_invoice_number)   -- mut:duplicate_name
        or x.kind = 'bill' and x.supplier_id is null and x.procurement_id = p_procurement_id                                           -- mut:duplicate_no_supplier
  loop
    v_answer := public.payment_request_duplicate_blocks(m.kind, m.state, p_route, coalesce(m.procurement_id = p_procurement_id, false));
    if v_answer = 'allow_event' then
      perform public.payment_request_direct_bill_event(m.request_id, p_procurement_id);
    elsif v_answer is distinct from 'ignore' then
      v_shown := case when m.request_id is not null and exists (select 1 from public.payment_request_readable(m.request_id)) then m.number end;   -- mut:duplicate_named
      if v_shown is not null then
        raise exception 'PR_DUPLICATE_INVOICE: this supplier invoice number is in use' using errcode = '23514', detail = jsonb_build_object('number', v_shown)::text;
      end if;
      raise exception 'PR_DUPLICATE_INVOICE: this supplier invoice number is in use' using errcode = '23514';
    end if;
  end loop;
end $$;

-- 2953 body, four lines added before the insert and the organisation asked once.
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
  if v_org is distinct from (select public.auth_org_id())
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
  -- 3236: booked history is not checked. It comes from a run of start_procurement_import_run (0399). A key alone frees nothing.
  if p_import_key is null or not exists (select 1 from public.procurement_import_runs r where r.id = p_import_batch_id and r.org_id = v_org and r.identity_version = 2) then   -- 3236 mut:direct_bill_import
    perform public.payment_request_assert_no_duplicate_invoice(v_org, (select x.vendor_id from public.procurements x where x.id = p_procurement_id), null,
      p_reference_number, p_procurement_id, 'direct_bill');                                              -- 3236 mut:direct_bill_checked
  end if;                                                                                                -- 3236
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
