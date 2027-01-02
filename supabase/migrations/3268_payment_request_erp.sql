-- Payment requests in an organisation whose ERP owns supplier bills: the facts for the bill, the link of the mirrored bill, and the release switch.
-- The dispatch sends one ERP bill for an approved request. The request id is the record id and the key of that command, so a retry continues it.
-- The signatures, the answers and the refusals are in 3267. The shared rules are in the header of 3231.
-- drops: payment_request_erp_bill_facts(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_link_erp_bill(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: operator_set_payment_request_erp_ready(text,boolean) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3268_payment_request_erp.test.sql. Rollback: rollback/3268_payment_request_erp_down.sql.

-- ── payment_request_erp_bill_facts ─────────────────────────────────────────────────────────────────────────
-- Who: the person who gave the Finance approval, and an Admin who sends the bill again. It gives no right to approve or to pay.
-- The answer starts a bill, so it also needs payment_request_require_on: no bill is created while the ERP kind is not released.
-- The withheld tax is the one of the last finished tax check. Without a finished check nothing is withheld.
-- expense_account is the account of the one line when the request has no order (payment_request_erp_account, 3235), and null otherwise.
create or replace function public.payment_request_erp_bill_facts(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := (select auth.uid());
  v_role  text := public.auth_role()::text;
  r       public.payment_requests;
  t       record;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  perform public.assert_feature_on((select public.auth_org_id()), 'procurement');
  perform public.payment_request_require_on();
  select * into r from public.payment_requests where id = p_request_id and org_id = (select public.auth_org_id());                 -- mut:erp_facts_org
  if not found then raise exception 'payment request not found' using errcode = 'P0002'; end if;
  if r.finance_approver_id is distinct from v_actor                                                                               -- mut:erp_facts_who
     and v_role is distinct from 'Admin' then                                                                                     -- mut:erp_facts_admin
    if v_role in ('Executive', 'Finance') or r.requester_id = v_actor
       or exists (select 1 from public.payment_request_readers x where x.request_id = r.id and x.user_id = v_actor) then
      raise exception 'PR_NOT_HOLDER: only the person who gave the Finance approval or an Admin sends the bill' using errcode = '42501';
    end if;
    raise exception 'payment request not found' using errcode = 'P0002';
  end if;
  if r.status <> 'approved' or r.bill_state is distinct from 'to_push' or r.bill_id is not null then                              -- mut:erp_facts_state
    raise exception 'PR_BAD_STATE: the request does not wait for a bill' using errcode = '23514';
  end if;
  select s.tax_type, s.tax_amount into t from public.payment_request_steps s
   where s.request_id = r.id and s.step = 'tax' and s.status = 'done' order by s.round desc, s.decided_at desc nulls last limit 1;
  return jsonb_build_object('request_id', r.id, 'procurement_id', r.procurement_id, 'amount', r.amount, 'tax_treatment', r.tax_treatment,
    'tax_amount', r.tax_amount, 'withheld_type', t.tax_type, 'withheld_amount', coalesce(t.tax_amount, 0), 'invoice_number', r.invoice_number,
    'invoice_date', r.invoice_date, 'currency', r.currency, 'description', r.description, 'expense_account', public.payment_request_erp_account(r));
end $$;

-- ── payment_request_link_erp_bill ──────────────────────────────────────────────────────────────────────────
-- The mirror stores the bill total before the withheld tax in amount, and the withheld tax beside it. Their difference is the total of the ERP
-- document. It must be the request net amount plus VAT minus the withheld tax.
-- Locks: the purchase, then the request, then the bill.
create or replace function public.payment_request_link_erp_bill(p_request_id uuid, p_invoice_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  r          public.payment_requests;
  i          public.procurement_invoices;
  v_withheld numeric;
begin
  perform 1 from public.procurements p where p.id = (select x.procurement_id from public.payment_requests x where x.id = p_request_id) for update;
  select * into r from public.payment_requests where id = p_request_id for update;
  if not found then raise exception 'payment request not found' using errcode = 'P0002'; end if;
  select * into i from public.procurement_invoices where id = p_invoice_id for update;
  if r.bill_state = 'done' and r.bill_id = p_invoice_id and i.payment_request_id = r.id then return; end if;                      -- mut:erp_link_repeat
  if r.status <> 'approved' or r.bill_state is distinct from 'to_push' or r.bill_id is not null then                              -- mut:erp_link_state
    raise exception 'PR_BAD_STATE: the request does not wait for a bill' using errcode = '23514';
  end if;
  select coalesce((select s.tax_amount from public.payment_request_steps s
                    where s.request_id = r.id and s.step = 'tax' and s.status = 'done' order by s.round desc, s.decided_at desc nulls last limit 1), 0)
    into v_withheld;
  if i.id is null
     or i.org_id is distinct from r.org_id or i.procurement_id is distinct from r.procurement_id                                  -- mut:erp_link_purchase
     or i.currency is distinct from r.currency                                                                                    -- mut:erp_link_currency
     or i.erp_docstatus = 2 or i.erp_cancelled_at is not null or i.voided_at is not null                                          -- mut:erp_link_dead
     or i.payment_request_id <> r.id
     or (i.amount + case when i.tax_treatment = 'exclusive' then i.tax_amount else 0 end - coalesce(i.withheld_amount, 0))
        is distinct from
        (r.amount + case when r.tax_treatment = 'exclusive' then r.tax_amount else 0 end - v_withheld) then                       -- mut:erp_link_total
    raise exception 'PR_BILL_MISMATCH: the bill is not the bill of this request' using errcode = '23514';
  end if;
  update public.procurement_invoices set payment_request_id = r.id where id = i.id;
  update public.payment_requests set bill_id = i.id, bill_state = 'done', updated_at = now() where id = r.id;
  insert into public.payment_request_events (org_id, request_id, kind, actor_id, data)
  values (r.org_id, r.id, 'bill_linked', null, jsonb_build_object('bill_id', i.id));
end $$;

-- ── operator_set_payment_request_erp_ready ─────────────────────────────────────────────────────────────────
-- A release that is taken back loses the time of its proof.
create or replace function public.operator_set_payment_request_erp_ready(p_kind text, p_ready boolean) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  update public.payment_request_erp_release set ready = p_ready, proved_at = case when p_ready then now() end
   where kind = p_kind and p_ready is not null;
  if not found then raise exception 'unknown ERP kind or answer' using errcode = '23514'; end if;
end $$;
