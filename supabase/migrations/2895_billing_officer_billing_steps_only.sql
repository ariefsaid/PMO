-- 2895_billing_officer_billing_steps_only.sql: the Billing Officer job role runs billing steps; Finance raises and approves.
-- A person holding the billing_officer key (actor_holds_job_role, held key only) is refused: approving a customer invoice
-- (PMO approve and the ERP submit paths), marking a purchase Paid or recording a supplier payment, approving a held bill's
-- three-way-match exception, and activating or returning a budget draft. Billing steps, claims and every read are unchanged.
-- Raising an invoice stays open to the role (#3022: it raises at its own invoice step); Finance approves what it raises.
-- Nobody else changes: a Finance person with no key, the Finance Officer and Finance Manager keys pass exactly as before.
-- Service paths (no signed-in user) hold no key and are unaffected.
-- Extended (owner ruling, OD-SCOPE-3 amendment, 30 Nov): every other Finance decision is refused for the key too, by a
-- trigger on the row each decision writes, so the refusal holds whatever function writes it. The writers were read from
-- pg_proc (authenticated-executable bodies that write these columns) and role_table_grants (authenticated holds no direct
-- write on any of them): purchase approve/return (transition_procurement), the approved-amount top-up
-- (approve_procurement_amount), purchase variations (decide_po_variation), expense claims approve/return/pay
-- (transition_expense_claim), site cash top-ups, plans and float changes (transition_imprest_replenishment,
-- transition_imprest_plan, decide_imprest_float_change), subcontract certificates approve/return
-- (approve_subcontract_certificate, return_subcontract_certificate), the journal desk (save_journal_draft, submit_journal,
-- approve_journal, return_journal, request_journal_reversal), cancelling an approved customer invoice
-- (transition_native_sales_invoice), customer receipts with their withholding (record_native_receipt,
-- record_native_on_account_receipt, apply_native_receipt, unapply_native_allocation, cancel_native_receipt; fail closed,
-- MP may ask for this back), supplier-side voids (void_subcontract_bill, void_vendor_withholding_slip), cancelling or billing a
-- submitted or approved subcontract certificate (cancel_subcontract_certificate, bill_subcontract_certificate), recording an
-- advance return (record_expense_advance_return) and resolving a held accounting-system command (resolve_held_outbox_command).
-- The ERP dispatch (adapter-dispatch) asks the same held-key test before it sends a payment, a receipt, an invoice cancel or a
-- journal; billing_officer_key_held answers it for a stored actor on replay.
-- The approval routes no longer name a Billing Officer as an approver: get_invoice_approval_route and the default
-- purchase approvers (purchase_default_approver_ids, 2892 body).
-- Restated: assert_sales_invoice_approver (0275, one new test first), budget_activator (2843, one new arm),
-- get_invoice_approval_route (1569, one filter) and purchase_default_approver_ids (2892, one filter).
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
-- (insert and update triggers only: new is the row in both)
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
  returns void language plpgsql stable set search_path = public, pg_temp as $$
begin
  -- one test with the triggers: the held key (active member, built_in_role = key), here for the actor passed in
  if exists (select 1 from public.profiles p where p.id = p_actor and p.built_in_role = 'billing_officer')
     and public.holds_job_role(p_actor, 'billing_officer') then                                                  -- mut:bo_approve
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

-- ── every other Finance decision (OD-SCOPE-3 amendment): one trigger per decision row, named to fire first ───────────────────
create trigger a000_procurements_refuse_billing_officer_decide before update of status on public.procurements
  for each row when (new.status in ('Approved','Rejected') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('decides purchases');                         -- mut:bo_purchase
create trigger a000_procurements_refuse_billing_officer_amount before update of amount_approved_by_id on public.procurements
  for each row when (new.amount_approved_by_id is not null and new.amount_approved_by_id is distinct from old.amount_approved_by_id)
  execute function public.refuse_billing_officer('approves purchase amounts');                 -- mut:bo_amount
create trigger a000_po_variations_refuse_billing_officer before update of status on public.po_variations
  for each row when (new.status in ('Approved','Rejected','Disputed') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('decides purchase variations');               -- mut:bo_variation
create trigger a000_expense_claims_refuse_billing_officer before update of status on public.expense_claims
  for each row when (new.status in ('Approved','Rejected','Paid') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('approves and pays expense claims');          -- mut:bo_expense
create trigger a000_imprest_replenishments_refuse_billing_officer before update of status on public.imprest_replenishments
  for each row when (new.status in ('Approved','Rejected','Paid') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('approves and pays site cash');               -- mut:bo_imprest_top_up
create trigger a000_imprest_plans_refuse_billing_officer before update of status on public.imprest_plans
  for each row when (new.status in ('Approved','Rejected') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('decides site cash plans');                   -- mut:bo_imprest_plan
create trigger a000_imprest_float_changes_refuse_billing_officer before update of status on public.imprest_float_changes
  for each row when (new.status in ('Approved','Rejected') and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('decides site cash floats');                  -- mut:bo_imprest_float
create trigger a000_subcontract_certificates_refuse_billing_officer before update of status on public.subcontract_certificates
  for each row when (old.status is distinct from new.status
                     and (new.status in ('approved','returned','billed')
                          or (new.status = 'cancelled' and old.status in ('submitted','approved'))))
  execute function public.refuse_billing_officer('decides subcontract certificates');          -- mut:bo_certificate
create trigger a000_journal_entries_refuse_billing_officer before insert or update on public.journal_entries
  for each row execute function public.refuse_billing_officer('keeps the journals');           -- mut:bo_journal
create trigger a000_sales_invoices_refuse_billing_officer_cancel before update of status on public.sales_invoices
  for each row when (new.status = 'Cancelled' and old.status in ('Submitted','Unpaid','Paid'))
  execute function public.refuse_billing_officer('cancels approved customer invoices');        -- mut:bo_invoice_cancel
create trigger a000_incoming_payments_refuse_billing_officer before insert or update on public.incoming_payments
  for each row execute function public.refuse_billing_officer('records customer receipts');    -- mut:bo_receipt
create trigger a000_incoming_payment_allocations_refuse_billing_officer before insert or update on public.incoming_payment_allocations
  for each row execute function public.refuse_billing_officer('records customer receipts');    -- mut:bo_receipt_apply
create trigger a000_procurement_invoices_refuse_billing_officer_void before update of voided_at on public.procurement_invoices
  for each row when (new.voided_at is not null and old.voided_at is null)
  execute function public.refuse_billing_officer('voids supplier bills');                      -- mut:bo_bill_void
create trigger a000_vendor_withholding_slips_refuse_billing_officer_void before update of status on public.vendor_withholding_slips
  for each row when (new.status = 'void' and old.status is distinct from new.status)
  execute function public.refuse_billing_officer('voids supplier withholding slips');          -- mut:bo_slip_void
create trigger a000_expense_advance_returns_refuse_billing_officer before insert on public.expense_advance_returns
  for each row execute function public.refuse_billing_officer('settles expense advances');     -- mut:bo_advance_return
create trigger a000_external_command_outbox_refuse_billing_officer_held before update of state on public.external_command_outbox
  for each row when (old.state = 'held' and new.state is distinct from old.state)
  execute function public.refuse_billing_officer('resolves held accounting-system commands');  -- mut:bo_held_command

-- ── the ERP dispatch replays a stored command as the service role: the same held-key test for a named person ─────────────────
-- adapter-dispatch asks actor_holds_job_role with the caller's token on a live request, and this for a stored actor on replay.
create function public.billing_officer_key_held(p_user uuid) returns boolean
  language sql stable security definer set search_path = pg_catalog, public, pg_temp as $$
  select coalesce(public.holds_job_role(p_user, 'billing_officer')
                  and exists (select 1 from public.profiles p where p.id = p_user and p.built_in_role = 'billing_officer'), false)  -- mut:bo_key_held
$$;
revoke all on function public.billing_officer_key_held(uuid) from public, anon, authenticated;
grant execute on function public.billing_officer_key_held(uuid) to service_role;

-- ── the approval routes never name a Billing Officer (1569 body, one filter) ──────────────────────────────────────────────────
create or replace function public.get_invoice_approval_route(p_invoice_id uuid)
  returns jsonb
  language plpgsql
  stable
  security invoker
  set search_path = pg_catalog, public
as $$
declare
  v_uid      uuid := auth.uid();
  v_org      uuid;
  v_author   uuid;
  v_status   text;
  v_native   boolean;
  v_authors  uuid[];
  v_people   jsonb;
  v_kind     text;
begin
  -- Active-caller assert before any read: a disabled/absent session gets the same refusal the write surface gives it,
  -- never a row-shaped answer.
  if v_uid is null or not coalesce(public.is_active_member(), false) then
    raise exception 'your account is not an active member of this organisation, so it cannot read an approval route'
      using errcode = '42501';
  end if;

  -- The write transition refuses a field (light) account (1530). The read applies the same account-state gate.
  if public.actor_is_light() then
    raise exception 'LIGHT_ACCOUNT: this account has one phone home screen and cannot read this' using errcode = '42501';
  end if;

  -- Existing RLS decides whether this invoice is visible at all. A hidden / foreign / nonexistent id leaves
  -- v_org null and returns the SAME empty shape as a visible row that is not a PMO-native Draft.
  select si.org_id, si.author_user_id, si.status, si.pmo_native
    into v_org, v_author, v_status, v_native
    from public.sales_invoices si
   where si.id = p_invoice_id;

  if v_org is null or not coalesce(v_native, false) or v_status is distinct from 'Draft' then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'unavailable');
  end if;

  -- Every body writer, from the append-only author set (0132), plus the legacy scalar below. This is the SoD oracle
  -- assert_sales_invoice_approver applies: nobody in this set may approve the invoice.
  select coalesce(array_agg(distinct a.user_id), '{}'::uuid[])
    into v_authors
    from public.sales_invoice_authors a
   where a.sales_invoice_id = p_invoice_id;

  -- No provenance at all: the transition refuses this invoice for every role (0275 `sod-author-missing`), so no
  -- approver may be named. This is a distinct, honest state, never `nobody` and never a fabricated person.
  if v_author is null and cardinality(v_authors) = 0 then
    return jsonb_build_object('approvers', '[]'::jsonb, 'route_kind', 'missing_author');
  end if;

  -- Eligible deciders: the transition's role gate (Admin/Finance), an active profile and, per 1530, not a field
  -- (light) account — minus the primary author and every recorded co-author. The names are organisation-visible
  -- profiles read through profiles_select; no name is invented, and the list is the actual eligible set.
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'role', p.role::text)
                            order by p.full_name, p.id), '[]'::jsonb)
    into v_people
    from public.profiles p
   where p.org_id = v_org
     and p.status = 'active'
     and p.role in ('Admin', 'Finance')
     and not public.is_light_role_key(p.built_in_role)
     and p.built_in_role is distinct from 'billing_officer'                                        -- mut:bo_invoice_route
     and p.id is distinct from v_author
     and p.id <> all(v_authors);

  if jsonb_array_length(v_people) = 0 then
    v_kind := 'nobody';
    v_people := '[]'::jsonb;
  else
    v_kind := 'named';
  end if;

  return jsonb_build_object('approvers', v_people, 'route_kind', v_kind);
end $$;

-- ── default purchase approvers (2892 body, one filter) ───────────────────────────────────────────────────────────────────────
create or replace function public.purchase_default_approver_ids(p_org uuid, p_project uuid, p_procurement uuid, p_requester uuid) returns uuid[]
  language plpgsql stable security definer set search_path = pg_catalog, public, pg_temp as $$
begin
  perform public.assert_not_light();
  -- Everyone below needs the access level that can decide a spend, an active profile, and is not the requester.
  -- Goods: an eligible deputy, else the project manager (a deputy who cannot decide, or is the requester, never blocks it).
  -- Services and rentals: active Procurement Managers, only while built-in roles are on.
  return (with pj as materialized (
            select j.deputy_manager_id d, j.project_manager_id m
              from public.projects j where j.id = p_project and j.org_id = p_org
          ), svc as materialized (
            select exists (select 1 from public.procurements pr join public.purchase_types t on t.id = pr.purchase_type_id
                            where pr.id = p_procurement and pr.org_id = p_org and (t.is_service or t.is_rental)) is_svc
          ), candidates as materialized (
            -- Narrow identity/job-role candidates BEFORE evaluating eligibility. Goods can
            -- only name the deputy or manager; other profiles cannot affect that result.
            select pf.id, pf.built_in_role, pf.role
              from public.profiles pf cross join pj cross join svc
             where p_org = public.auth_org_id() and pf.org_id = p_org and pf.status = 'active'
               and pf.id is distinct from p_requester
               and pf.built_in_role is distinct from 'billing_officer'                                 -- mut:bo_purchase_route
               and pf.id is distinct from (select pr0.requested_by_id from public.procurements pr0 where pr0.id = p_procurement)
               and case when svc.is_svc then pf.built_in_role = 'procurement_manager'
                        else pf.id = any(array[pj.d, pj.m]) end
          ), el as materialized (
            select c.id, c.built_in_role from candidates c
             where public.holds_spend_approval_authority(c.role)
          )
          select coalesce(array_agg(el.id order by el.id), '{}') from el, pj, svc
           where case when svc.is_svc
                      then el.built_in_role = 'procurement_manager' and public.org_built_in_roles_enabled(p_org)
                      else el.id = case when exists (select 1 from el e2 where e2.id = pj.d) then pj.d else pj.m end end);
end $$;
