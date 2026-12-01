-- Rollback of 2895: drops the refusal triggers and their function, restores assert_sales_invoice_approver (0275),
-- budget_activator (2843), get_invoice_approval_route (1569) and purchase_default_approver_ids (2892).

drop trigger if exists a000_procurements_refuse_billing_officer_decide on public.procurements;
drop trigger if exists a000_procurements_refuse_billing_officer_amount on public.procurements;
drop trigger if exists a000_po_variations_refuse_billing_officer on public.po_variations;
drop trigger if exists a000_expense_claims_refuse_billing_officer on public.expense_claims;
drop trigger if exists a000_imprest_replenishments_refuse_billing_officer on public.imprest_replenishments;
drop trigger if exists a000_imprest_plans_refuse_billing_officer on public.imprest_plans;
drop trigger if exists a000_imprest_float_changes_refuse_billing_officer on public.imprest_float_changes;
drop trigger if exists a000_subcontract_certificates_refuse_billing_officer on public.subcontract_certificates;
drop trigger if exists a000_journal_entries_refuse_billing_officer on public.journal_entries;
drop trigger if exists a000_sales_invoices_refuse_billing_officer_cancel on public.sales_invoices;
drop trigger if exists a000_incoming_payments_refuse_billing_officer on public.incoming_payments;
drop trigger if exists a000_incoming_payment_allocations_refuse_billing_officer on public.incoming_payment_allocations;
drop trigger if exists a000_procurement_invoices_refuse_billing_officer_void on public.procurement_invoices;
drop trigger if exists a000_vendor_withholding_slips_refuse_billing_officer_void on public.vendor_withholding_slips;
drop trigger if exists a000_expense_advance_returns_refuse_billing_officer on public.expense_advance_returns;
drop trigger if exists a000_external_command_outbox_refuse_billing_officer_held on public.external_command_outbox;
drop function if exists public.billing_officer_key_held(uuid);
drop trigger if exists procurements_refuse_billing_officer_paid on public.procurements;
drop trigger if exists payments_refuse_billing_officer on public.payments;
drop trigger if exists bill_match_exceptions_refuse_billing_officer on public.bill_match_exceptions;
drop function if exists public.refuse_billing_officer();

create or replace function public.assert_sales_invoice_approver(p_si_id uuid, p_author_user_id uuid, p_actor uuid)
  returns void language plpgsql stable set search_path = public as $$
begin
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

create or replace function public.budget_activator() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.auth_role() in ('Admin','Executive','Finance')
      or (public.auth_role() = 'Project Manager'
          and public.actor_built_in_role() is not distinct from 'operational_manager'), false)
$$;
revoke all on function public.budget_activator() from public, anon, authenticated;
grant execute on function public.budget_activator() to service_role;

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
