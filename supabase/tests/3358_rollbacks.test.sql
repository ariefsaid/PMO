begin;
create extension if not exists pgtap;
select plan(4);
create temp table s as select 1 k, (select string_agg(proname||md5(prosrc)||prosecdef||proowner||coalesce(array_to_string(array(select unnest(proacl)::text order by 1),','),'-')||coalesce(proconfig::text,''), '|' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname = any(array['org_reads_erp_ledger','payment_list_claim_refusal','transition_expense_claim','payment_request_live_bill_net','procurement_payment_within_ceiling','expense_claim_payer_exclusion','purchase_bill_sums'])) v, (select string_agg(proname||prosecdef||proowner||coalesce(array_to_string(array(select unnest(proacl)::text order by 1),','),'-'), '|' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname = any((array['org_reads_erp_ledger','payment_list_claim_refusal','transition_expense_claim','payment_request_live_bill_net','procurement_payment_within_ceiling','expense_claim_payer_exclusion','purchase_bill_sums'])[1:5])) g;
-- Rollback of 3350: the rule stands in each function again.
CREATE OR REPLACE FUNCTION public.org_reads_erp_ledger()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return (
  select public.is_active_member()
    and exists (
      select 1 from public.external_org_bindings b
      where b.org_id = public.auth_org_id()
        and b.status = 'active'
        and (b.external_tier = 'erpnext'
             or (b.external_tier = 'odoo' and b.activated_at is not null and nullif(b.config->>'ledger_basis_at', '') is not null))
    )
  );
end $function$;
-- Rollback of 3351: the rule stands in each function again.
create or replace function public.payment_list_claim_refusal(p_claim_id uuid, p_actor uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case
    when e.claimant_id = p_actor then 'PR_PAYER_REQUESTER: the claimant does not pay their own expense claim'                          -- mut:pay_claim_refusal
    when e.approved_by_id = p_actor or exists (
      select 1 from public.audit_events a where a.entity_id = e.id and a.action = 'expense_claim.approval_route'
         and coalesce(a.detail -> 'acting_for', '[]'::jsonb) ? p_actor::text)                                                         -- mut:pay_claim_acting
      then 'PR_PAYER_APPROVER: the person who approved the expense claim does not pay it' end
    from public.expense_claims e where e.id = p_claim_id
$$;

create or replace function public.transition_expense_claim(
  p_id                uuid,
  p_to                public.expense_claim_status,
  p_notes             text default null,
  p_payment_reference text default null
) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row      public.expense_claims%rowtype;
  v_uid      uuid      := auth.uid();
  v_role     user_role := auth_role();
  v_is_admin boolean;
  v_route    record;
  v_lines    int;
  v_adv      public.expense_claims%rowtype;
  v_applied  numeric   := 0;
  v_today    date;
  v_float    public.imprest_floats%rowtype;                                               -- 0423
  v_limit    numeric;                                                                      -- 0423
  v_tz       text;                                                                         -- 0423
  v_remain   numeric;                                                                      -- 0423
  v_exc      boolean   := false;                                                           -- 0423
  v_acting   jsonb     := '[]'::jsonb;                                                     -- 2910
  v_plan_by  uuid;                                                                         -- 0423
  v_out      numeric;                                                                      -- 0423
  v_legal    jsonb := jsonb_build_object(
    'Draft',     jsonb_build_array('Submitted','Cancelled'),
    'Submitted', jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',  jsonb_build_array('Paid','Cancelled'),
    'Rejected',  jsonb_build_array('Draft'),
    'Paid',      jsonb_build_array(),
    'Cancelled', jsonb_build_array()
  );
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');

  select * into v_row from public.expense_claims where id = p_id for update;
  if not found then
    raise exception 'expense claim not found' using errcode = 'P0002';
  end if;
  if v_row.org_id is distinct from auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (v_legal -> v_row.status::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_row.status, p_to using errcode = 'P0001';
  end if;
  if p_payment_reference is not null and p_to is distinct from 'Paid' then
    raise exception 'a payment reference belongs only to the payment step' using errcode = 'P0001';
  end if;
  if v_row.imprest_float_id is not null then                                               -- 0423
    select * into v_float from public.imprest_floats where id = v_row.imprest_float_id;    -- 0423
    if v_float.archived_at is not null and p_to in ('Approved','Paid') then                -- 0423
      raise exception 'this site float is archived: its records can no longer be approved or paid'  -- 0423
        using errcode = 'P0001';                                                           -- 0423
    end if;                                                                                -- 0423
    v_tz := coalesce((select o.default_timezone from public.organizations o                -- 0423
                       where o.id = v_row.org_id), 'UTC');                                 -- 0423
  end if;                                                                                  -- 0423

  -- SoD (DD-EXP-3), for every actor including an Admin (the OD-PROC-8 shape).
  if v_row.status = 'Submitted' and p_to in ('Approved','Rejected') and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot approve or reject their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot pay their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.approved_by_id then
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 2910: nor the person a stand-in approved it for.
  if p_to = 'Paid' and exists (select 1 from public.audit_events a
                                where a.entity_id = p_id and a.action = 'expense_claim.approval_route'
                                  and coalesce(a.detail->'acting_for', '[]'::jsonb) ? v_uid::text) then             -- mut:claim_payer_stood_for
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 0423 DD-IMP-7.1: only the custodian pays a float record, so the custodian never decides one.
  if v_row.imprest_float_id is not null and v_row.status = 'Submitted'                      -- 0423
     and p_to in ('Approved','Rejected') and v_uid = v_float.custodian_id then               -- 0423
    raise exception 'separation of duties: the float''s custodian pays this record and cannot also decide it'  -- 0423
      using errcode = '42501';                                                               -- 0423
  end if;                                                                                  -- 0423

  if p_to = 'Submitted' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can submit this expense claim' using errcode = '42501';
    end if;
    if v_row.kind = 'claim' then
      select count(*) into v_lines from public.expense_claim_lines l where l.claim_id = p_id;
      if v_lines = 0 then
        raise exception 'an expense claim needs at least one line before it can be submitted' using errcode = 'P0001';
      end if;
    end if;
    if not (v_row.amount > 0) then
      raise exception 'the amount must be greater than zero before submitting' using errcode = 'P0001';
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423
      select s.procurement_limit into v_limit from public.org_imprest_settings s           -- 0423
       where s.org_id = v_row.org_id;                                                      -- 0423
      if v_limit is null or v_row.amount > v_limit then                                    -- 0423 DD-IMP-5, fail closed
        raise exception 'this is above the procurement limit of % for site cash: raise it as a procurement request instead',  -- 0423
          coalesce(v_limit::text, '(unset)') using errcode = 'P0001';                      -- 0423
      end if;                                                                              -- 0423
      if v_row.kind = 'claim' and not exists (select 1 from public.expense_claim_files f   -- 0423 OQ-IMP-4
                    where f.claim_id = p_id and f.archived_at is null) then                -- 0423
        raise exception 'a claim paid from site cash needs at least one receipt attached' using errcode = 'P0001';  -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  elsif v_row.status = 'Rejected' and p_to = 'Draft' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can send a rejected expense claim back to Draft' using errcode = '42501';
    end if;
  elsif p_to = 'Cancelled' then
    if not ((v_row.status in ('Draft','Submitted') and v_uid = v_row.claimant_id) or v_is_admin or v_role = 'Finance') then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
  elsif p_to in ('Approved','Rejected') then
    -- #803 routing, called — never copied (ADR-0075 §3). Same lock key as transition_procurement (0243 §7) so a
    -- claim and a purchase request on one line serialize (FR-EXP-022). Classification runs AFTER the lock is held.
    if v_row.project_id is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_row.project_id::text, 0));
      if v_row.budget_category is not null then
      perform pg_advisory_xact_lock(
          hashtextextended('spend-line:' || v_row.project_id::text || ':' || v_row.budget_category::text, 0));
      end if;
    end if;
    select * into v_route
      from public.spend_approval_route(v_row.org_id, v_row.project_id, v_row.budget_category, v_row.amount,
                                       v_row.currency, v_row.claimant_id, v_uid, v_row.submitted_at);
    v_acting := public.spend_route_acting_for(v_route.stand_ins, v_uid);                                           -- 2910
    -- 0423 FR-IMP-024: under the float lock (after the line lock, plan delta 5), an item that does not fit the month's
    -- remaining is an exception routed to the senior set only; the plan's own approver is excluded.  -- 0423
    if v_row.imprest_float_id is not null then                                             -- 0423
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423
      v_remain := public.imprest_remaining(v_row.imprest_float_id, v_row.imprest_month,    -- 0423
                                           v_row.budget_category);                         -- 0423
      v_exc := v_row.amount > v_remain;                                                    -- 0423
      if v_exc then                                                                        -- 0423
        select p.approved_by into v_plan_by from public.imprest_plans p                    -- 0423
         where p.float_id = v_row.imprest_float_id and p.month = v_row.imprest_month       -- 0423
           and p.status = 'Approved';                                                      -- 0423
        if v_uid = v_plan_by then                                                          -- 0423
          raise exception 'separation of duties: the approver of this month''s plan cannot decide an out-of-plan item'  -- 0423
            using errcode = '42501';                                                       -- 0423
        end if;                                                                            -- 0423
        select r.route, r.approver_ids, v_route.reason, v_route.line_budget, v_route.line_used  -- 0423
          into v_route                                                                     -- 0423
          from public.imprest_senior_route(v_row.org_id, v_row.claimant_id) r;             -- 0423
        v_acting := '[]'::jsonb;                                                           -- 2910: the senior set takes no stand-in
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
    -- coalesce: a NULL route must refuse, never pass (DD-APR-5).
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason
          using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown')
        using errcode = '42501';
    end if;
    -- The flat floor still applies to everyone but an Admin (named approvers hold this rank by construction).
    if not v_is_admin and not public.holds_spend_approval_authority(v_role) then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    perform public.log_audit('expense_claim.approval_route', v_row.org_id, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_row.amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_row.budget_category::text,
        'acting_for', v_acting,                                                            -- 2910
        'plan_exception', v_exc,                                                           -- 0423
        'plan_shortfall', case when v_exc then v_row.amount - v_remain end,                -- 0423
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  elsif p_to = 'Paid' then
    if v_row.imprest_float_id is null                                                      -- 0423 off-float: FR-EXP-024 unchanged
       and not (v_is_admin or v_role = 'Finance') then                                   -- 0423 (edited: was `if not (...)`)
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    -- 0423 DD-IMP-7: a float record is paid by its custodian alone, still eligible, whatever their role.
    if v_row.imprest_float_id is not null and (v_uid is distinct from v_float.custodian_id   -- 0423
       or not public.imprest_custodian_eligible(v_row.org_id, v_float.project_id, v_uid)) then  -- 0423
      raise exception 'only this site float''s custodian pays a record charged to it' using errcode = '42501';  -- 0423
    end if;                                                                                -- 0423
    v_today := (now() at time zone coalesce(
                 (select o.default_timezone from public.organizations o where o.id = v_row.org_id), 'UTC'))::date;
    if v_row.advance_id is not null then
      -- Lock order is always claim → advance; record_expense_advance_return locks only the advance.
      select * into v_adv from public.expense_claims where id = v_row.advance_id for update;
      if v_adv.status is distinct from 'Paid' or v_adv.claimant_id is distinct from v_row.claimant_id then
        raise exception 'the linked advance is not a paid advance of this claimant' using errcode = 'P0001';
      end if;
      v_applied := least(v_row.amount, greatest(public.expense_advance_outstanding(v_row.advance_id), 0));
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423 DD-IMP-3
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423 (claim → advance → float)
      v_out := case v_row.kind when 'advance' then v_row.amount else v_row.amount - v_applied end;  -- 0423
      if public.imprest_cash_book(v_row.imprest_float_id) - v_out < 0 then                 -- 0423
        raise exception 'paying % would overdraw the site float (cash on hand %): request a replenishment first',  -- 0423
          v_out, public.imprest_cash_book(v_row.imprest_float_id) using errcode = 'P0001'; -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  end if;

  update public.expense_claims set
    status            = p_to,
    claim_number      = case when p_to = 'Submitted'
                             then coalesce(claim_number, public.next_procurement_doc_number(org_id,
                                    case kind when 'advance' then 'ADV' else 'EXP' end))
                             else claim_number end,
    submitted_at      = case when p_to = 'Submitted' then now() else submitted_at end,
    imprest_month     = case when p_to = 'Submitted' and imprest_float_id is not null         -- 0423 OQ-IMP-8
                             then date_trunc('month', now() at time zone v_tz)::date          -- 0423
                             when p_to = 'Draft' then null else imprest_month end,            -- 0423
    is_plan_exception = case when p_to = 'Approved' then v_exc                                -- 0423
                             when p_to = 'Draft' then false else is_plan_exception end,       -- 0423
    approved_by_id    = case when p_to = 'Approved' then v_uid when p_to = 'Draft' then null else approved_by_id end,
    approved_at       = case when p_to = 'Approved' then now() when p_to = 'Draft' then null else approved_at end,
    approval_notes    = case when p_to = 'Approved' then p_notes else approval_notes end,
    rejection_notes   = case when p_to = 'Rejected' then nullif(btrim(p_notes), '') when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejection_notes end,
    rejected_by = case when p_to = 'Rejected' then v_uid when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_by end,
    rejected_at = case when p_to = 'Rejected' then now() when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_at end,
    paid_by_id        = case when p_to = 'Paid' then v_uid else paid_by_id end,
    paid_at           = case when p_to = 'Paid' then now() else paid_at end,
    paid_on           = case when p_to = 'Paid' then v_today else paid_on end,
    payment_reference = case when p_to = 'Paid' then nullif(btrim(p_payment_reference), '') else payment_reference end,
    advance_applied   = case when p_to = 'Paid' then v_applied else advance_applied end,
    cancelled_at      = case when p_to = 'Cancelled' then now() else cancelled_at end
  where id = p_id;

  perform public.log_audit('expense_claim.transition', v_row.org_id, v_uid, p_id,
    jsonb_build_object('from', v_row.status::text, 'to', p_to::text, 'notes', p_notes, 'advance_applied', v_applied));
end; $$;
drop function if exists public.expense_claim_payer_exclusion(uuid, uuid);
-- Rollback of 3352: the rule stands in each function again.
create or replace function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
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
drop function if exists public.purchase_bill_sums(uuid);
-- Rollback of 3350: the rule stands in each function again.
CREATE OR REPLACE FUNCTION public.org_reads_erp_ledger()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return (
  select public.is_active_member()
    and exists (
      select 1 from public.external_org_bindings b
      where b.org_id = public.auth_org_id()
        and b.status = 'active'
        and (b.external_tier = 'erpnext'
             or (b.external_tier = 'odoo' and b.activated_at is not null and nullif(b.config->>'ledger_basis_at', '') is not null))
    )
  );
end $function$;
-- Rollback of 3351: the rule stands in each function again.
create or replace function public.payment_list_claim_refusal(p_claim_id uuid, p_actor uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case
    when e.claimant_id = p_actor then 'PR_PAYER_REQUESTER: the claimant does not pay their own expense claim'                          -- mut:pay_claim_refusal
    when e.approved_by_id = p_actor or exists (
      select 1 from public.audit_events a where a.entity_id = e.id and a.action = 'expense_claim.approval_route'
         and coalesce(a.detail -> 'acting_for', '[]'::jsonb) ? p_actor::text)                                                         -- mut:pay_claim_acting
      then 'PR_PAYER_APPROVER: the person who approved the expense claim does not pay it' end
    from public.expense_claims e where e.id = p_claim_id
$$;

create or replace function public.transition_expense_claim(
  p_id                uuid,
  p_to                public.expense_claim_status,
  p_notes             text default null,
  p_payment_reference text default null
) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row      public.expense_claims%rowtype;
  v_uid      uuid      := auth.uid();
  v_role     user_role := auth_role();
  v_is_admin boolean;
  v_route    record;
  v_lines    int;
  v_adv      public.expense_claims%rowtype;
  v_applied  numeric   := 0;
  v_today    date;
  v_float    public.imprest_floats%rowtype;                                               -- 0423
  v_limit    numeric;                                                                      -- 0423
  v_tz       text;                                                                         -- 0423
  v_remain   numeric;                                                                      -- 0423
  v_exc      boolean   := false;                                                           -- 0423
  v_acting   jsonb     := '[]'::jsonb;                                                     -- 2910
  v_plan_by  uuid;                                                                         -- 0423
  v_out      numeric;                                                                      -- 0423
  v_legal    jsonb := jsonb_build_object(
    'Draft',     jsonb_build_array('Submitted','Cancelled'),
    'Submitted', jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',  jsonb_build_array('Paid','Cancelled'),
    'Rejected',  jsonb_build_array('Draft'),
    'Paid',      jsonb_build_array(),
    'Cancelled', jsonb_build_array()
  );
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');

  select * into v_row from public.expense_claims where id = p_id for update;
  if not found then
    raise exception 'expense claim not found' using errcode = 'P0002';
  end if;
  if v_row.org_id is distinct from auth_org_id() then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (v_legal -> v_row.status::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_row.status, p_to using errcode = 'P0001';
  end if;
  if p_payment_reference is not null and p_to is distinct from 'Paid' then
    raise exception 'a payment reference belongs only to the payment step' using errcode = 'P0001';
  end if;
  if v_row.imprest_float_id is not null then                                               -- 0423
    select * into v_float from public.imprest_floats where id = v_row.imprest_float_id;    -- 0423
    if v_float.archived_at is not null and p_to in ('Approved','Paid') then                -- 0423
      raise exception 'this site float is archived: its records can no longer be approved or paid'  -- 0423
        using errcode = 'P0001';                                                           -- 0423
    end if;                                                                                -- 0423
    v_tz := coalesce((select o.default_timezone from public.organizations o                -- 0423
                       where o.id = v_row.org_id), 'UTC');                                 -- 0423
  end if;                                                                                  -- 0423

  -- SoD (DD-EXP-3), for every actor including an Admin (the OD-PROC-8 shape).
  if v_row.status = 'Submitted' and p_to in ('Approved','Rejected') and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot approve or reject their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot pay their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' and v_uid = v_row.approved_by_id then
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 2910: nor the person a stand-in approved it for.
  if p_to = 'Paid' and exists (select 1 from public.audit_events a
                                where a.entity_id = p_id and a.action = 'expense_claim.approval_route'
                                  and coalesce(a.detail->'acting_for', '[]'::jsonb) ? v_uid::text) then             -- mut:claim_payer_stood_for
    raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
  end if;
  -- 0423 DD-IMP-7.1: only the custodian pays a float record, so the custodian never decides one.
  if v_row.imprest_float_id is not null and v_row.status = 'Submitted'                      -- 0423
     and p_to in ('Approved','Rejected') and v_uid = v_float.custodian_id then               -- 0423
    raise exception 'separation of duties: the float''s custodian pays this record and cannot also decide it'  -- 0423
      using errcode = '42501';                                                               -- 0423
  end if;                                                                                  -- 0423

  if p_to = 'Submitted' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can submit this expense claim' using errcode = '42501';
    end if;
    if v_row.kind = 'claim' then
      select count(*) into v_lines from public.expense_claim_lines l where l.claim_id = p_id;
      if v_lines = 0 then
        raise exception 'an expense claim needs at least one line before it can be submitted' using errcode = 'P0001';
      end if;
    end if;
    if not (v_row.amount > 0) then
      raise exception 'the amount must be greater than zero before submitting' using errcode = 'P0001';
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423
      select s.procurement_limit into v_limit from public.org_imprest_settings s           -- 0423
       where s.org_id = v_row.org_id;                                                      -- 0423
      if v_limit is null or v_row.amount > v_limit then                                    -- 0423 DD-IMP-5, fail closed
        raise exception 'this is above the procurement limit of % for site cash: raise it as a procurement request instead',  -- 0423
          coalesce(v_limit::text, '(unset)') using errcode = 'P0001';                      -- 0423
      end if;                                                                              -- 0423
      if v_row.kind = 'claim' and not exists (select 1 from public.expense_claim_files f   -- 0423 OQ-IMP-4
                    where f.claim_id = p_id and f.archived_at is null) then                -- 0423
        raise exception 'a claim paid from site cash needs at least one receipt attached' using errcode = 'P0001';  -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  elsif v_row.status = 'Rejected' and p_to = 'Draft' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can send a rejected expense claim back to Draft' using errcode = '42501';
    end if;
  elsif p_to = 'Cancelled' then
    if not ((v_row.status in ('Draft','Submitted') and v_uid = v_row.claimant_id) or v_is_admin or v_role = 'Finance') then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
  elsif p_to in ('Approved','Rejected') then
    -- #803 routing, called — never copied (ADR-0075 §3). Same lock key as transition_procurement (0243 §7) so a
    -- claim and a purchase request on one line serialize (FR-EXP-022). Classification runs AFTER the lock is held.
    if v_row.project_id is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_row.project_id::text, 0));
      if v_row.budget_category is not null then
      perform pg_advisory_xact_lock(
          hashtextextended('spend-line:' || v_row.project_id::text || ':' || v_row.budget_category::text, 0));
      end if;
    end if;
    select * into v_route
      from public.spend_approval_route(v_row.org_id, v_row.project_id, v_row.budget_category, v_row.amount,
                                       v_row.currency, v_row.claimant_id, v_uid, v_row.submitted_at);
    v_acting := public.spend_route_acting_for(v_route.stand_ins, v_uid);                                           -- 2910
    -- 0423 FR-IMP-024: under the float lock (after the line lock, plan delta 5), an item that does not fit the month's
    -- remaining is an exception routed to the senior set only; the plan's own approver is excluded.  -- 0423
    if v_row.imprest_float_id is not null then                                             -- 0423
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423
      v_remain := public.imprest_remaining(v_row.imprest_float_id, v_row.imprest_month,    -- 0423
                                           v_row.budget_category);                         -- 0423
      v_exc := v_row.amount > v_remain;                                                    -- 0423
      if v_exc then                                                                        -- 0423
        select p.approved_by into v_plan_by from public.imprest_plans p                    -- 0423
         where p.float_id = v_row.imprest_float_id and p.month = v_row.imprest_month       -- 0423
           and p.status = 'Approved';                                                      -- 0423
        if v_uid = v_plan_by then                                                          -- 0423
          raise exception 'separation of duties: the approver of this month''s plan cannot decide an out-of-plan item'  -- 0423
            using errcode = '42501';                                                       -- 0423
        end if;                                                                            -- 0423
        select r.route, r.approver_ids, v_route.reason, v_route.line_budget, v_route.line_used  -- 0423
          into v_route                                                                     -- 0423
          from public.imprest_senior_route(v_row.org_id, v_row.claimant_id) r;             -- 0423
        v_acting := '[]'::jsonb;                                                           -- 2910: the senior set takes no stand-in
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
    -- coalesce: a NULL route must refuse, never pass (DD-APR-5).
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason
          using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown')
        using errcode = '42501';
    end if;
    -- The flat floor still applies to everyone but an Admin (named approvers hold this rank by construction).
    if not v_is_admin and not public.holds_spend_approval_authority(v_role) then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    perform public.log_audit('expense_claim.approval_route', v_row.org_id, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_row.amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_row.budget_category::text,
        'acting_for', v_acting,                                                            -- 2910
        'plan_exception', v_exc,                                                           -- 0423
        'plan_shortfall', case when v_exc then v_row.amount - v_remain end,                -- 0423
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  elsif p_to = 'Paid' then
    if v_row.imprest_float_id is null                                                      -- 0423 off-float: FR-EXP-024 unchanged
       and not (v_is_admin or v_role = 'Finance') then                                   -- 0423 (edited: was `if not (...)`)
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    -- 0423 DD-IMP-7: a float record is paid by its custodian alone, still eligible, whatever their role.
    if v_row.imprest_float_id is not null and (v_uid is distinct from v_float.custodian_id   -- 0423
       or not public.imprest_custodian_eligible(v_row.org_id, v_float.project_id, v_uid)) then  -- 0423
      raise exception 'only this site float''s custodian pays a record charged to it' using errcode = '42501';  -- 0423
    end if;                                                                                -- 0423
    v_today := (now() at time zone coalesce(
                 (select o.default_timezone from public.organizations o where o.id = v_row.org_id), 'UTC'))::date;
    if v_row.advance_id is not null then
      -- Lock order is always claim → advance; record_expense_advance_return locks only the advance.
      select * into v_adv from public.expense_claims where id = v_row.advance_id for update;
      if v_adv.status is distinct from 'Paid' or v_adv.claimant_id is distinct from v_row.claimant_id then
        raise exception 'the linked advance is not a paid advance of this claimant' using errcode = 'P0001';
      end if;
      v_applied := least(v_row.amount, greatest(public.expense_advance_outstanding(v_row.advance_id), 0));
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423 DD-IMP-3
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423 (claim → advance → float)
      v_out := case v_row.kind when 'advance' then v_row.amount else v_row.amount - v_applied end;  -- 0423
      if public.imprest_cash_book(v_row.imprest_float_id) - v_out < 0 then                 -- 0423
        raise exception 'paying % would overdraw the site float (cash on hand %): request a replenishment first',  -- 0423
          v_out, public.imprest_cash_book(v_row.imprest_float_id) using errcode = 'P0001'; -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  end if;

  update public.expense_claims set
    status            = p_to,
    claim_number      = case when p_to = 'Submitted'
                             then coalesce(claim_number, public.next_procurement_doc_number(org_id,
                                    case kind when 'advance' then 'ADV' else 'EXP' end))
                             else claim_number end,
    submitted_at      = case when p_to = 'Submitted' then now() else submitted_at end,
    imprest_month     = case when p_to = 'Submitted' and imprest_float_id is not null         -- 0423 OQ-IMP-8
                             then date_trunc('month', now() at time zone v_tz)::date          -- 0423
                             when p_to = 'Draft' then null else imprest_month end,            -- 0423
    is_plan_exception = case when p_to = 'Approved' then v_exc                                -- 0423
                             when p_to = 'Draft' then false else is_plan_exception end,       -- 0423
    approved_by_id    = case when p_to = 'Approved' then v_uid when p_to = 'Draft' then null else approved_by_id end,
    approved_at       = case when p_to = 'Approved' then now() when p_to = 'Draft' then null else approved_at end,
    approval_notes    = case when p_to = 'Approved' then p_notes else approval_notes end,
    rejection_notes   = case when p_to = 'Rejected' then nullif(btrim(p_notes), '') when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejection_notes end,
    rejected_by = case when p_to = 'Rejected' then v_uid when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_by end,
    rejected_at = case when p_to = 'Rejected' then now() when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_at end,
    paid_by_id        = case when p_to = 'Paid' then v_uid else paid_by_id end,
    paid_at           = case when p_to = 'Paid' then now() else paid_at end,
    paid_on           = case when p_to = 'Paid' then v_today else paid_on end,
    payment_reference = case when p_to = 'Paid' then nullif(btrim(p_payment_reference), '') else payment_reference end,
    advance_applied   = case when p_to = 'Paid' then v_applied else advance_applied end,
    cancelled_at      = case when p_to = 'Cancelled' then now() else cancelled_at end
  where id = p_id;

  perform public.log_audit('expense_claim.transition', v_row.org_id, v_uid, p_id,
    jsonb_build_object('from', v_row.status::text, 'to', p_to::text, 'notes', p_notes, 'advance_applied', v_applied));
end; $$;
drop function if exists public.expense_claim_payer_exclusion(uuid, uuid);
-- Rollback of 3352: the rule stands in each function again.
create or replace function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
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
drop function if exists public.purchase_bill_sums(uuid);

insert into s select 2, (select string_agg(proname||md5(prosrc)||prosecdef||proowner||coalesce(array_to_string(array(select unnest(proacl)::text order by 1),','),'-')||coalesce(proconfig::text,''), '|' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname = any(array['org_reads_erp_ledger','payment_list_claim_refusal','transition_expense_claim','payment_request_live_bill_net','procurement_payment_within_ceiling','expense_claim_payer_exclusion','purchase_bill_sums'])), (select string_agg(proname||prosecdef||proowner||coalesce(array_to_string(array(select unnest(proacl)::text order by 1),','),'-'), '|' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname = any((array['org_reads_erp_ledger','payment_list_claim_refusal','transition_expense_claim','payment_request_live_bill_net','procurement_payment_within_ceiling','expense_claim_payer_exclusion','purchase_bill_sums'])[1:5]));
select is((select count(*) from pg_proc where proname in ('expense_claim_payer_exclusion','purchase_bill_sums')), 0::bigint, 'rollback two times removes the new parts');
select is((select g from s where k=2), (select g from s where k=1), 'the five functions keep owner, security mode and grants after the rollback');
select isnt((select v from s where k=2), (select v from s where k=1), 'the rollback changes the bodies');
-- One rule says whether an organisation takes its project cost from an accounting system: org_has_erp_ledger (3220).
-- org_reads_erp_ledger held a second copy. It keeps its check of the active caller, and then it asks the rule for the organisation of that caller.
-- Same answers and access as before. A signed-in person still cannot call org_has_erp_ledger, which takes any organisation.
-- Proof: supabase/tests/3350_ledger_rule_once.test.sql. Rollback: rollback/3350_ledger_rule_once_down.sql.
-- drops: org_reads_erp_ledger() | "return (" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "select public.is_active_member()" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and exists (" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "select 1 from public.external_org_bindings b" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "where b.org_id = public.auth_org_id()" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and b.status = 'active'" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "and (b.external_tier = 'erpnext'" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | "or (b.external_tier = 'odoo' and b.activated_at is not null and nullif(b.config->>'ledger_basis_at', '') is not null))" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | ")" | the same rule, now in the one function that holds it
-- drops: org_reads_erp_ledger() | ");" | the same rule, now in the one function that holds it

CREATE OR REPLACE FUNCTION public.org_reads_erp_ledger()
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
begin
  return public.is_active_member() and public.org_has_erp_ledger(public.auth_org_id());                    -- mut:one_ledger_rule
end $function$;
-- One rule says who may not pay an expense claim: the claimant, the person who approved it, and the person for whom a stand-in approved it.
-- The payment of a list (3252) and the step to Paid (2951) each held a copy. Both ask expense_claim_payer_exclusion now and keep their own words and codes.
-- The rule for the keeper of site cash stays in the step. Same refusals, order and access as before. No role can call the new function.
-- Proof: supabase/tests/3351_claim_payer_rule_once.test.sql. Rollback: rollback/3351_claim_payer_rule_once_down.sql.
-- drops: payment_list_claim_refusal(uuid,uuid) | "select case" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "when e.claimant_id = p_actor then 'PR_PAYER_REQUESTER: the claimant does not pay their own expense claim'" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "when e.approved_by_id = p_actor or exists (" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "select 1 from public.audit_events a where a.entity_id = e.id and a.action = 'expense_claim.approval_route'" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "and coalesce(a.detail -> 'acting_for', '[]'::jsonb) ? p_actor::text)" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "then 'PR_PAYER_APPROVER: the person who approved the expense claim does not pay it' end" | the same rule, now in the one function that holds it
-- drops: payment_list_claim_refusal(uuid,uuid) | "from public.expense_claims e where e.id = p_claim_id" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "if v_row.org_id is distinct from auth_org_id() then" | the same line, with the caller asked once
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "if p_to = 'Paid' and v_uid = v_row.claimant_id then" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "if p_to = 'Paid' and v_uid = v_row.approved_by_id then" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "if p_to = 'Paid' and exists (select 1 from public.audit_events a" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "where a.entity_id = p_id and a.action = 'expense_claim.approval_route'" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "and coalesce(a.detail->'acting_for', '[]'::jsonb) ? v_uid::text) then" | the same rule, now in the one function that holds it
-- drops: transition_expense_claim(uuid,public.expense_claim_status,text,text) | "raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';" | the same rule, now in the one function that holds it

create or replace function public.expense_claim_payer_exclusion(p_claim_id uuid, p_actor uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case
    when e.claimant_id = p_actor then 'claimant'                                                                                     -- mut:excl_claimant
    when e.approved_by_id = p_actor                                                                                                  -- mut:excl_approver
      or exists (
      select 1 from public.audit_events a where a.entity_id = e.id and a.action = 'expense_claim.approval_route'
         and coalesce(a.detail -> 'acting_for', '[]'::jsonb) ? p_actor::text)                                                        -- mut:excl_stood_for
      then 'approver' end
    from public.expense_claims e where e.id = p_claim_id
$$;
revoke all on function public.expense_claim_payer_exclusion(uuid, uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_list_claim_refusal(p_claim_id uuid, p_actor uuid) returns text
  language sql stable set search_path = public, pg_temp as $$
  select case public.expense_claim_payer_exclusion(p_claim_id, p_actor)
    when 'claimant' then 'PR_PAYER_REQUESTER: the claimant does not pay their own expense claim'
    when 'approver' then 'PR_PAYER_APPROVER: the person who approved the expense claim does not pay it' end
$$;

create or replace function public.transition_expense_claim(
  p_id                uuid,
  p_to                public.expense_claim_status,
  p_notes             text default null,
  p_payment_reference text default null
) returns void
  language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_row      public.expense_claims%rowtype;
  v_uid      uuid      := auth.uid();
  v_role     user_role := auth_role();
  v_is_admin boolean;
  v_route    record;
  v_lines    int;
  v_adv      public.expense_claims%rowtype;
  v_applied  numeric   := 0;
  v_today    date;
  v_float    public.imprest_floats%rowtype;                                               -- 0423
  v_limit    numeric;                                                                      -- 0423
  v_tz       text;                                                                         -- 0423
  v_remain   numeric;                                                                      -- 0423
  v_exc      boolean   := false;                                                           -- 0423
  v_acting   jsonb     := '[]'::jsonb;                                                     -- 2910
  v_plan_by  uuid;                                                                         -- 0423
  v_excluded text;                                                                         -- 3351
  v_out      numeric;                                                                      -- 0423
  v_legal    jsonb := jsonb_build_object(
    'Draft',     jsonb_build_array('Submitted','Cancelled'),
    'Submitted', jsonb_build_array('Approved','Rejected','Cancelled'),
    'Approved',  jsonb_build_array('Paid','Cancelled'),
    'Rejected',  jsonb_build_array('Draft'),
    'Paid',      jsonb_build_array(),
    'Cancelled', jsonb_build_array()
  );
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  v_is_admin := (v_role = 'Admin');

  select * into v_row from public.expense_claims where id = p_id for update;
  if not found then
    raise exception 'expense claim not found' using errcode = 'P0002';
  end if;
  if v_row.org_id is distinct from (select auth_org_id()) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if not (v_legal -> v_row.status::text) ? p_to::text then
    raise exception 'illegal transition % -> %', v_row.status, p_to using errcode = 'P0001';
  end if;
  if p_payment_reference is not null and p_to is distinct from 'Paid' then
    raise exception 'a payment reference belongs only to the payment step' using errcode = 'P0001';
  end if;
  if v_row.imprest_float_id is not null then                                               -- 0423
    select * into v_float from public.imprest_floats where id = v_row.imprest_float_id;    -- 0423
    if v_float.archived_at is not null and p_to in ('Approved','Paid') then                -- 0423
      raise exception 'this site float is archived: its records can no longer be approved or paid'  -- 0423
        using errcode = 'P0001';                                                           -- 0423
    end if;                                                                                -- 0423
    v_tz := coalesce((select o.default_timezone from public.organizations o                -- 0423
                       where o.id = v_row.org_id), 'UTC');                                 -- 0423
  end if;                                                                                  -- 0423

  -- SoD (DD-EXP-3), for every actor including an Admin (the OD-PROC-8 shape).
  if v_row.status = 'Submitted' and p_to in ('Approved','Rejected') and v_uid = v_row.claimant_id then
    raise exception 'separation of duties: a claimant cannot approve or reject their own expense claim' using errcode = '42501';
  end if;
  if p_to = 'Paid' then
    v_excluded := public.expense_claim_payer_exclusion(p_id, v_uid);
    if v_excluded = 'claimant' then
      raise exception 'separation of duties: a claimant cannot pay their own expense claim' using errcode = '42501';
    end if;
    -- 2910: nor the person a stand-in approved it for.
    if v_excluded = 'approver' then
      raise exception 'separation of duties: the approver cannot also pay this expense claim' using errcode = '42501';
    end if;
  end if;
  -- 0423 DD-IMP-7.1: only the custodian pays a float record, so the custodian never decides one.
  if v_row.imprest_float_id is not null and v_row.status = 'Submitted'                      -- 0423
     and p_to in ('Approved','Rejected') and v_uid = v_float.custodian_id then               -- 0423
    raise exception 'separation of duties: the float''s custodian pays this record and cannot also decide it'  -- 0423
      using errcode = '42501';                                                               -- 0423
  end if;                                                                                  -- 0423

  if p_to = 'Submitted' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can submit this expense claim' using errcode = '42501';
    end if;
    if v_row.kind = 'claim' then
      select count(*) into v_lines from public.expense_claim_lines l where l.claim_id = p_id;
      if v_lines = 0 then
        raise exception 'an expense claim needs at least one line before it can be submitted' using errcode = 'P0001';
      end if;
    end if;
    if not (v_row.amount > 0) then
      raise exception 'the amount must be greater than zero before submitting' using errcode = 'P0001';
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423
      select s.procurement_limit into v_limit from public.org_imprest_settings s           -- 0423
       where s.org_id = v_row.org_id;                                                      -- 0423
      if v_limit is null or v_row.amount > v_limit then                                    -- 0423 DD-IMP-5, fail closed
        raise exception 'this is above the procurement limit of % for site cash: raise it as a procurement request instead',  -- 0423
          coalesce(v_limit::text, '(unset)') using errcode = 'P0001';                      -- 0423
      end if;                                                                              -- 0423
      if v_row.kind = 'claim' and not exists (select 1 from public.expense_claim_files f   -- 0423 OQ-IMP-4
                    where f.claim_id = p_id and f.archived_at is null) then                -- 0423
        raise exception 'a claim paid from site cash needs at least one receipt attached' using errcode = 'P0001';  -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  elsif v_row.status = 'Rejected' and p_to = 'Draft' then
    if v_uid is distinct from v_row.claimant_id then
      raise exception 'only the claimant can send a rejected expense claim back to Draft' using errcode = '42501';
    end if;
  elsif p_to = 'Cancelled' then
    if not ((v_row.status in ('Draft','Submitted') and v_uid = v_row.claimant_id) or v_is_admin or v_role = 'Finance') then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
  elsif p_to in ('Approved','Rejected') then
    -- #803 routing, called — never copied (ADR-0075 §3). Same lock key as transition_procurement (0243 §7) so a
    -- claim and a purchase request on one line serialize (FR-EXP-022). Classification runs AFTER the lock is held.
    if v_row.project_id is not null then
      -- 1017: whole-project test lock, taken before the line lock (project -> line, everywhere).
      perform pg_advisory_xact_lock(hashtextextended('spend-project:' || v_row.project_id::text, 0));
      if v_row.budget_category is not null then
      perform pg_advisory_xact_lock(
          hashtextextended('spend-line:' || v_row.project_id::text || ':' || v_row.budget_category::text, 0));
      end if;
    end if;
    select * into v_route
      from public.spend_approval_route(v_row.org_id, v_row.project_id, v_row.budget_category, v_row.amount,
                                       v_row.currency, v_row.claimant_id, v_uid, v_row.submitted_at);
    v_acting := public.spend_route_acting_for(v_route.stand_ins, v_uid);                                           -- 2910
    -- 0423 FR-IMP-024: under the float lock (after the line lock, plan delta 5), an item that does not fit the month's
    -- remaining is an exception routed to the senior set only; the plan's own approver is excluded.  -- 0423
    if v_row.imprest_float_id is not null then                                             -- 0423
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423
      v_remain := public.imprest_remaining(v_row.imprest_float_id, v_row.imprest_month,    -- 0423
                                           v_row.budget_category);                         -- 0423
      v_exc := v_row.amount > v_remain;                                                    -- 0423
      if v_exc then                                                                        -- 0423
        select p.approved_by into v_plan_by from public.imprest_plans p                    -- 0423
         where p.float_id = v_row.imprest_float_id and p.month = v_row.imprest_month       -- 0423
           and p.status = 'Approved';                                                      -- 0423
        if v_uid = v_plan_by then                                                          -- 0423
          raise exception 'separation of duties: the approver of this month''s plan cannot decide an out-of-plan item'  -- 0423
            using errcode = '42501';                                                       -- 0423
        end if;                                                                            -- 0423
        select r.route, r.approver_ids, v_route.reason, v_route.line_budget, v_route.line_used  -- 0423
          into v_route                                                                     -- 0423
          from public.imprest_senior_route(v_row.org_id, v_row.claimant_id) r;             -- 0423
        v_acting := '[]'::jsonb;                                                           -- 2910: the senior set takes no stand-in
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
    -- coalesce: a NULL route must refuse, never pass (DD-APR-5).
    if coalesce(v_route.route, 'senior') <> 'flat' and not v_is_admin
       and not coalesce(v_uid = any (v_route.approver_ids), false) then
      if v_route.route = 'admin' then
        raise exception 'approval routing: % requires an Admin (no senior approver is eligible)', v_route.reason
          using errcode = '42501';
      end if;
      raise exception 'approval routing: % requires a named approver', coalesce(v_route.reason, 'unknown')
        using errcode = '42501';
    end if;
    -- The flat floor still applies to everyone but an Admin (named approvers hold this rank by construction).
    if not v_is_admin and not public.holds_spend_approval_authority(v_role) then
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    perform public.log_audit('expense_claim.approval_route', v_row.org_id, v_uid, p_id,
      jsonb_build_object('to', p_to::text, 'route', v_route.route, 'reason', v_route.reason,
        'request_amount', v_row.amount, 'line_budget', v_route.line_budget, 'line_used', v_route.line_used,
        'budget_category', v_row.budget_category::text,
        'acting_for', v_acting,                                                            -- 2910
        'plan_exception', v_exc,                                                           -- 0423
        'plan_shortfall', case when v_exc then v_row.amount - v_remain end,                -- 0423
        'break_glass', (coalesce(v_route.route, 'senior') <> 'flat' and v_is_admin
                        and not coalesce(v_uid = any (v_route.approver_ids), false))));
  elsif p_to = 'Paid' then
    if v_row.imprest_float_id is null                                                      -- 0423 off-float: FR-EXP-024 unchanged
       and not (v_is_admin or v_role = 'Finance') then                                   -- 0423 (edited: was `if not (...)`)
      raise exception 'not authorized for transition % -> %', v_row.status, p_to using errcode = '42501';
    end if;
    -- 0423 DD-IMP-7: a float record is paid by its custodian alone, still eligible, whatever their role.
    if v_row.imprest_float_id is not null and (v_uid is distinct from v_float.custodian_id   -- 0423
       or not public.imprest_custodian_eligible(v_row.org_id, v_float.project_id, v_uid)) then  -- 0423
      raise exception 'only this site float''s custodian pays a record charged to it' using errcode = '42501';  -- 0423
    end if;                                                                                -- 0423
    v_today := (now() at time zone coalesce(
                 (select o.default_timezone from public.organizations o where o.id = v_row.org_id), 'UTC'))::date;
    if v_row.advance_id is not null then
      -- Lock order is always claim → advance; record_expense_advance_return locks only the advance.
      select * into v_adv from public.expense_claims where id = v_row.advance_id for update;
      if v_adv.status is distinct from 'Paid' or v_adv.claimant_id is distinct from v_row.claimant_id then
        raise exception 'the linked advance is not a paid advance of this claimant' using errcode = 'P0001';
      end if;
      v_applied := least(v_row.amount, greatest(public.expense_advance_outstanding(v_row.advance_id), 0));
    end if;
    if v_row.imprest_float_id is not null then                                             -- 0423 DD-IMP-3
      perform public.imprest_lock_float(v_row.imprest_float_id);                           -- 0423 (claim → advance → float)
      v_out := case v_row.kind when 'advance' then v_row.amount else v_row.amount - v_applied end;  -- 0423
      if public.imprest_cash_book(v_row.imprest_float_id) - v_out < 0 then                 -- 0423
        raise exception 'paying % would overdraw the site float (cash on hand %): request a replenishment first',  -- 0423
          v_out, public.imprest_cash_book(v_row.imprest_float_id) using errcode = 'P0001'; -- 0423
      end if;                                                                              -- 0423
    end if;                                                                                -- 0423
  end if;

  update public.expense_claims set
    status            = p_to,
    claim_number      = case when p_to = 'Submitted'
                             then coalesce(claim_number, public.next_procurement_doc_number(org_id,
                                    case kind when 'advance' then 'ADV' else 'EXP' end))
                             else claim_number end,
    submitted_at      = case when p_to = 'Submitted' then now() else submitted_at end,
    imprest_month     = case when p_to = 'Submitted' and imprest_float_id is not null         -- 0423 OQ-IMP-8
                             then date_trunc('month', now() at time zone v_tz)::date          -- 0423
                             when p_to = 'Draft' then null else imprest_month end,            -- 0423
    is_plan_exception = case when p_to = 'Approved' then v_exc                                -- 0423
                             when p_to = 'Draft' then false else is_plan_exception end,       -- 0423
    approved_by_id    = case when p_to = 'Approved' then v_uid when p_to = 'Draft' then null else approved_by_id end,
    approved_at       = case when p_to = 'Approved' then now() when p_to = 'Draft' then null else approved_at end,
    approval_notes    = case when p_to = 'Approved' then p_notes else approval_notes end,
    rejection_notes   = case when p_to = 'Rejected' then nullif(btrim(p_notes), '') when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejection_notes end,
    rejected_by = case when p_to = 'Rejected' then v_uid when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_by end,
    rejected_at = case when p_to = 'Rejected' then now() when p_to = 'Submitted' and v_row.status = 'Draft' then null else rejected_at end,
    paid_by_id        = case when p_to = 'Paid' then v_uid else paid_by_id end,
    paid_at           = case when p_to = 'Paid' then now() else paid_at end,
    paid_on           = case when p_to = 'Paid' then v_today else paid_on end,
    payment_reference = case when p_to = 'Paid' then nullif(btrim(p_payment_reference), '') else payment_reference end,
    advance_applied   = case when p_to = 'Paid' then v_applied else advance_applied end,
    cancelled_at      = case when p_to = 'Cancelled' then now() else cancelled_at end
  where id = p_id;

  perform public.log_audit('expense_claim.transition', v_row.org_id, v_uid, p_id,
    jsonb_build_object('from', v_row.status::text, 'to', p_to::text, 'notes', p_notes, 'advance_applied', v_applied));
end; $$;
-- One function adds the valid bills of a purchase before tax: purchase_bill_sums. It leaves out a cancelled bill and a bill that a later bill replaces, and it
-- adds the linked bills of the accounting system. A voided bill always has its cancel date too (procurement_invoices_void_shape, 0885), so that one test covers both.
-- payment_request_live_bill_net (3235) and procurement_payment_within_ceiling (2953) each held a copy. Both ask it now and keep their differences:
-- a purchase without a bill, and who may ask. Same amounts, refusals and access as before. No role can call the new function.
-- Proof: supabase/tests/3352_bill_sum_once.test.sql. Rollback: rollback/3352_bill_sum_once_down.sql.
-- drops: payment_request_live_bill_net(uuid) | "select coalesce((select sum(public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount)) from public.procurement_invoices i" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "where i.procurement_id = p_procurement_id and i.amount is not null and i.voided_at is null" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and not (i.vi_number is not null and exists (" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))), 0)" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "+ coalesce((select sum(coalesce(d.net_total, d.grand_total)) from public.procurement_erp_links l" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id" | the same rule, now in the one function that holds it
-- drops: payment_request_live_bill_net(uuid) | "where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1), 0)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and (v_org is distinct from public.auth_org_id() or not public.is_active_member()" | the same line, with the caller asked once
-- drops: procurement_payment_within_ceiling(uuid) | "select coalesce(sum(case when i.tax_treatment = 'inclusive' then i.amount - i.tax_amount else i.amount end), 0)," | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "count(*)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "into v_net, v_count" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "from public.procurement_invoices i" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where i.procurement_id = p_procurement_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and i.amount is not null" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and not (i.vi_number is not null and exists (" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "select 1 from public.procurement_invoices successor" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where successor.procurement_id = i.procurement_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and successor.erp_amended_from = i.vi_number" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "and coalesce(successor.erp_docstatus, 1) <> 2 and successor.erp_cancelled_at is null));" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "select v_net + coalesce(sum(coalesce(d.net_total, d.grand_total)), 0), v_count + count(*)" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "into v_net, v_count" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "from public.procurement_erp_links l" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id" | the same rule, now in the one function that holds it
-- drops: procurement_payment_within_ceiling(uuid) | "where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1;" | the same rule, now in the one function that holds it

create or replace function public.purchase_bill_sums(p_procurement_id uuid) returns table(net numeric, bill_count integer)
  language sql stable set search_path = public, pg_temp as $$
  select coalesce(sum(b.net), 0), count(*)::integer
    from (
      select public.payment_request_net(i.amount, i.tax_treatment, i.tax_amount) as net
        from public.procurement_invoices i
       where i.procurement_id = p_procurement_id and i.amount is not null
         and coalesce(i.erp_docstatus, 1) <> 2 and i.erp_cancelled_at is null                                                        -- mut:sum_cancelled
         and not (i.vi_number is not null and exists (                                                                               -- mut:sum_amended
           select 1 from public.procurement_invoices n where n.procurement_id = i.procurement_id and n.erp_amended_from = i.vi_number
              and coalesce(n.erp_docstatus, 1) <> 2 and n.erp_cancelled_at is null))
      union all
      select coalesce(d.net_total, d.grand_total)                                                                             -- mut:sum_linked
        from public.procurement_erp_links l join public.erp_purchase_documents d on d.id = l.erp_purchase_document_id
       where l.procurement_id = p_procurement_id and d.erp_doctype = 'Purchase Invoice' and d.erp_docstatus = 1) b
$$;
revoke all on function public.purchase_bill_sums(uuid) from public, anon, authenticated, service_role;

create or replace function public.payment_request_live_bill_net(p_procurement_id uuid) returns numeric
  language sql stable security definer set search_path = public, pg_temp as $$
  select s.net from public.purchase_bill_sums(p_procurement_id) s                                                                 -- mut:live_bill
$$;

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
     and (v_org is distinct from (select public.auth_org_id()) or not public.is_active_member()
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
  select s.net, s.bill_count into v_net, v_count from public.purchase_bill_sums(p_procurement_id) s;
  if v_count = 0 then v_net := v_total; end if;
  if v_ceiling is null then
    return query select false, 'approved amount is missing', v_net, null::numeric;
    return;
  end if;
  return query select v_net <= v_ceiling,
                      case when v_net <= v_ceiling then null else 'vendor bill exceeds approved amount' end,
                      v_net, v_ceiling;
end; $function$;

select is((select string_agg(proname||md5(prosrc)||prosecdef||proowner||coalesce(array_to_string(array(select unnest(proacl)::text order by 1),','),'-')||coalesce(proconfig::text,''), '|' order by proname) from pg_proc where pronamespace='public'::regnamespace and proname = any(array['org_reads_erp_ledger','payment_list_claim_refusal','transition_expense_claim','payment_request_live_bill_net','procurement_payment_within_ceiling','expense_claim_payer_exclusion','purchase_bill_sums'])), (select v from s where k=1), 'up again gives the same functions, grants and settings');
select * from finish();
rollback;
