-- Payment requests in an organisation whose ERP owns supplier bills: the facts for the bill, the rule for each bill command, the link of the mirrored
-- bill, and the release switch.
-- The dispatch sends one ERP bill for an approved request. The request id is the record id and the key of that command, so a retry continues it.
-- The signatures, the answers and the refusals are in 3267. The shared rules are in the header of 3231.
-- drops: payment_request_erp_bill_facts(uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_erp_bill_refusal(uuid,boolean,text,text,text,text) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: payment_request_link_erp_bill(uuid,uuid) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- drops: operator_set_payment_request_erp_ready(text,boolean) | "raise exception 'PR_NOT_BUILT: this function is not built yet' using errcode = '0A000';" | the stub body
-- Test: supabase/tests/3268_payment_request_erp.test.sql. Rollback: rollback/3268_payment_request_erp_down.sql.

-- ── what the functions of this file share ──────────────────────────────────────────────────────────────────
-- The withheld tax of the last finished tax check. Without a finished check there is no row, and nothing is withheld.
create function public.payment_request_withheld_tax(p_request_id uuid) returns table (tax_type text, tax_amount numeric)
  language sql stable set search_path = public, pg_temp as $$
  select s.tax_type, s.tax_amount from public.payment_request_steps s
   where s.request_id = p_request_id and s.step = 'tax' and s.status = 'done' order by s.round desc, s.decided_at desc nulls last limit 1
$$;
revoke all on function public.payment_request_withheld_tax(uuid) from public, anon, authenticated, service_role;

-- The tax settings that an ERPNext bill of this request needs and PMO keeps: the company of the connection, and the account of each tax that is not
-- zero. Whether an account is usable is known in ERPNext only, and the taxes of an Odoo bill are chosen when it is sent.
create function public.payment_request_erp_tax_setup_refusal(p_request_id uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select 'PR_ERP_TAX_SETUP: the ' || case
           when not exists (select 1 from public.external_org_bindings b
                             where b.org_id = r.org_id and b.external_tier = 'erpnext' and nullif(btrim(b.config ->> 'company'), '') is not null) then
             'company of the connected system'                                                                                     -- mut:erp_tax_company
           when r.tax_amount > 0 and o.input_vat_account is null then 'input VAT account'                       -- mut:erp_tax_vat
           when t.tax_amount > 0 and case t.tax_type when 'pph23' then o.pph23_payable_account else o.pph4_2_payable_account end is null then
             'account of the withheld tax'                                                                                         -- mut:erp_tax_withheld
         end || ' is not set'
    from public.payment_requests r
    join public.organizations o on o.id = r.org_id
    join public.external_domain_ownership x on x.org_id = r.org_id and x.domain = 'procurement' and x.external_tier = 'erpnext'
    left join lateral public.payment_request_withheld_tax(r.id) t on true
   where r.id = p_request_id
$$;
revoke all on function public.payment_request_erp_tax_setup_refusal(uuid) from public, anon, authenticated, service_role;

-- ── payment_request_erp_bill_refusal ───────────────────────────────────────────────────────────────────────
-- May the dispatch write this supplier bill? Returns the refusal, or null. It asks for each command that makes or changes a bill, when it is sent
-- and when a queued one is sent again. p_creates is true for a new bill. p_payment_request_id is null for a bill without a request.
create or replace function public.payment_request_erp_bill_refusal(p_org_id uuid, p_creates boolean, p_record_id text, p_key text, p_procurement_id text, p_payment_request_id text) returns text
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  return coalesce(
    (select 'PR_BILL_LINKED: a payment request made this bill'
      where p_payment_request_id is null
        and (exists (select 1 from public.payment_requests r where r.org_id = p_org_id
                        and r.id in (public.procurement_case_uuid(p_record_id), public.procurement_case_uuid(p_key)))             -- mut:erp_bill_id
             or exists (select 1 from public.procurement_invoices i where i.org_id = p_org_id
                           and i.id = public.procurement_case_uuid(p_record_id) and i.payment_request_id is not null))),          -- mut:erp_bill_linked
    case when p_payment_request_id is not null then public.payment_request_erp_reason(p_org_id) end,                              -- mut:erp_bill_released
    case when p_creates then public.payment_request_erp_one_bill_refusal(p_org_id, public.procurement_case_uuid(p_procurement_id),
      public.procurement_case_uuid(p_record_id), p_payment_request_id is not null) end);                                         -- mut:erp_bill_one
end $$;

-- ── payment_request_erp_bill_facts ─────────────────────────────────────────────────────────────────────────
-- Who: the person who gave the Finance approval, and an Admin who sends the bill again. It gives no right to approve or to pay.
-- The answer starts a bill, so it also needs payment_request_require_on: no bill is created while the ERP kind is not released.
-- The withheld tax is the one of the last finished tax check. Without a finished check nothing is withheld.
-- expense_account is the account of the one line when the request has no order (payment_request_erp_account, 3235), and null otherwise.
-- A tax setting that the connected system needs and PMO does not have is refused here, before a command is stored.
create or replace function public.payment_request_erp_bill_facts(p_request_id uuid) returns jsonb
  language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_actor uuid := (select auth.uid());
  v_role  text := public.auth_role()::text;
  r       public.payment_requests;
  t       record;
  v_setup text;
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
  v_setup := public.payment_request_erp_tax_setup_refusal(r.id);
  if v_setup is not null then raise exception '%', v_setup using errcode = '23514'; end if;
  select * into t from public.payment_request_withheld_tax(r.id);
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
  v_withheld := coalesce((select t.tax_amount from public.payment_request_withheld_tax(r.id) t), 0);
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
