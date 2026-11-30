-- 2895_billing_officer_billing_steps_only.sql: the Billing Officer job role runs billing steps; Finance raises and approves.
-- A person holding the billing_officer key (actor_holds_job_role, held key only) is refused: approving a customer invoice
-- (PMO approve and the ERP submit paths), marking a purchase Paid or recording a supplier payment, approving a held bill's
-- three-way-match exception, and activating or returning a budget draft. Billing steps, claims and every read are unchanged.
-- Raising an invoice stays open to the role (#3022: it raises at its own invoice step); Finance approves what it raises.
-- Nobody else changes: a Finance person with no key, the Finance Officer and Finance Manager keys pass exactly as before.
-- Service paths (no signed-in user) hold no key and are unaffected.
-- Restated: assert_sales_invoice_approver (0275, one new test first) and budget_activator (2843, one new arm).
-- Rollback: rollback/2895_billing_officer_billing_steps_only_down.sql

-- ── one refusal, raised by a trigger on each table the five actions write ────────────────────────────────────────────────────
create function public.refuse_billing_officer() returns trigger
  language plpgsql set search_path = public, pg_temp as $$
begin
  if public.actor_holds_job_role('billing_officer') then                                       -- mut:bo_refused
    raise exception 'the Billing Officer runs billing steps; Finance %', tg_argv[0]
      using errcode = '42501', detail = 'billing-officer-steps-only';
  end if;
  return new;
end $$;
revoke all on function public.refuse_billing_officer() from public, anon, authenticated;

create trigger procurements_refuse_billing_officer_paid before update of status on public.procurements
  for each row when (new.status = 'Paid' and old.status is distinct from 'Paid')
  execute function public.refuse_billing_officer('records payments');                          -- mut:bo_paid
create trigger payments_refuse_billing_officer before insert on public.payments
  for each row execute function public.refuse_billing_officer('records payments');              -- mut:bo_payment
create trigger bill_match_exceptions_refuse_billing_officer before insert on public.bill_match_exceptions
  for each row execute function public.refuse_billing_officer('approves held bills');           -- mut:bo_bill_match

-- ── invoice approval: 0275 body, one test first (p_actor, so the ERP clearance path is covered too) ─────────────────────────
create or replace function public.assert_sales_invoice_approver(p_si_id uuid, p_author_user_id uuid, p_actor uuid)
  returns void language plpgsql stable set search_path = public as $$
begin
  if exists (select 1 from public.profiles p where p.id = p_actor and p.built_in_role = 'billing_officer') then  -- mut:bo_approve
    raise exception 'the Billing Officer runs billing steps; Finance approves customer invoices'
      using errcode = '42501', detail = 'billing-officer-steps-only';
  end if;
  if p_author_user_id is null
     and not exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = p_si_id) then
    raise exception 'sales invoice has no recorded author — SoD cannot be verified'
      using errcode = '42501', detail = 'sod-author-missing';
  end if;
  if p_author_user_id = p_actor
     or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = p_si_id and a.user_id = p_actor) then
    raise exception 'approver must differ from author (SoD)' using errcode = '42501', detail = 'sod-self-approval';
  end if;
end; $$;
revoke all on function public.assert_sales_invoice_approver(uuid, uuid, uuid) from public, anon, authenticated;

-- ── budget activation and return: 2843 body, one new arm ─────────────────────────────────────────────────────────────────────
create or replace function public.budget_activator() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.auth_role() in ('Admin','Executive','Finance')                         -- mut:activator_levels
      or (public.auth_role() = 'Project Manager'
          and public.actor_built_in_role() is not distinct from 'operational_manager'), false)  -- mut:opm_activates
     and not public.actor_holds_job_role('billing_officer')                                     -- mut:bo_activate
$$;
revoke all on function public.budget_activator() from public, anon, authenticated;
grant execute on function public.budget_activator() to service_role;
