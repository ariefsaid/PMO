-- The count of the Approvals badge plans the parts for approvers of money only for those approvers.
-- my_waiting_for_you_count read the expense claims with their routes, the site-cash plans and requests and the client acceptances for every
-- person, and counted none of them for a person whose role does not decide them. A site supervisor and a storekeeper paid for these plans on
-- every connection. Each part now asks for the role first. The role tests inside the parts stay, so each part keeps its full rule.
-- Leave is read only when the organisation uses leave, as leave_requests_visible itself answers.
-- The count, the refusals and the grants are the same: 3331_waiting_count_by_role.test.sql. Rollback: rollback/3331_waiting_count_by_role_down.sql.

CREATE OR REPLACE FUNCTION public.my_waiting_for_you_count()
 RETURNS integer
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_org uuid := public.auth_org_id();
  v_uid uuid := auth.uid();
  v_role user_role := public.auth_role();
  v_rev_tier text;
  v_total integer := 0;
  v_decisions integer;
  v_asked uuid[];         -- 3244: the purchases that the viewer decides through such a request
begin
  -- A light account or an inactive member sees no waiting list (1209, 2765): the reads behind the
  -- badge fail for them today, so the count fails too — never a quiet 0 where today there is none.
  -- (The assert_* helpers are definer-only; this invoker read checks the same facts directly.)
  if not public.is_active_member() or public.actor_is_light() then
    raise exception 'the waiting count is only readable by an active, full member of their organisation'
      using errcode = '42501';
  end if;
  if v_org is null or v_uid is null or v_role is null then return 0; end if;

  -- material requests: one open step the viewer may act on (requester excluded, stand-ins, pins,
  -- job roles — all inside the function; counted, not restated)
  v_total := v_total + (select count(*) from public.mrq_waiting_for_me());

  -- the eleven database-listed kinds (daily_report, work_order_issue, delivery_record,
  -- transfer_receipt, quantity_change, certificate, equipment_plan, check_in, stock_writeoff,
  -- attendance_decision, order_receiving)
  select count(*), coalesce(array_agg(d.purchase_id) filter (where d.purchase_id is not null), '{}') into v_decisions, v_asked from public.my_waiting_decisions() d;
  v_total := v_total + v_decisions;

  -- client acceptance (BAST): Admin/Finance on a Draft acceptance of an Issued work order; the
  -- preparer waits unless they are the sole active member — the RPC's own rule, counted not restated
  if v_role in ('Admin', 'Finance') then
  v_total := v_total + (select count(*) from public.acceptances_awaiting_my_confirmation());
  end if;

  -- leave: Pending requests the viewer has leave authority over, never their own entry; the
  -- function itself returns nothing while the organisation has not switched leave on
  if public.leave_enabled() then
  v_total := v_total + (select count(*) from public.leave_requests_visible() where can_decide);
  end if;

  -- medical releases: Pending releases the database says the viewer decides
  v_total := v_total + (
    select count(*) from public.medical_releases_visible() where status = 'Pending' and can_decide
  );

  -- timesheets: Submitted sheets whose owner's line manager is the viewer; an Executive also takes
  -- unmanaged owners; an Admin takes all but their own (the manager queue's exact predicate,
  -- `canDecideTimesheet` + the awaiting read's owner filter)
  v_total := v_total + (
    select count(*)
      from public.timesheets t
      join public.profiles o on o.id = t.user_id
     where t.org_id = v_org
       and t.status = 'Submitted'
       and t.user_id <> v_uid
       and (o.manager_id = v_uid
            or v_role = 'Admin'
            or (v_role = 'Executive' and o.manager_id is null))
  );

  -- procurement: Requested, not the viewer's own request, and routed to the viewer — or unrouted
  -- (`mayDecideRoutedApproval`: no route or `flat` adds no restriction). An `admin` route waits for
  -- an Admin, or for a named approver who is not an Admin (DD-APR-4 names stay decidable). Only the
  -- roles the badge reads procurement for at all count it (`can('transition','procurement')` — the
  -- FE skips this kind for everyone else). The inbox list is a keyset scan (unbounded), so no cap
  -- here either.
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
    v_total := v_total + (
      with wanted as (
        select p.id
          from public.procurements p
         where p.org_id = v_org
           and p.status = 'Requested'
           and p.requested_by_id <> v_uid
           and p.id <> all (v_asked)                                                       -- mut:pr_one_row_count
         order by p.id
      ), routes as (
        select r.* from public.get_procurement_approval_routes(array(select id from wanted)) r
      )
      select count(*)
        from wanted w
        left join routes r on r.procurement_id = w.id
       where r.route is null
          or r.route = 'flat'
          or (r.route = 'admin' and (v_role = 'Admin'
              or exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
          or (r.route in ('project', 'org')
              and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text))
    );
  end if;

  -- expense claims: Submitted, the viewer outranks them (Admin·Executive·PM·Finance), they are not
  -- the claimant, and the route says the viewer decides (`isAwaitingViewer`). An `admin` route waits
  -- for an Admin ONLY (DD-APR-5) — deliberately narrower than the procurement arm above. The inbox
  -- reads every Submitted claim, so this count has no limit either (3118).
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
  v_total := v_total + (
    with wanted as (
      select e.id, e.claimant_id
        from public.expense_claims e
       where e.org_id = v_org
         and e.status = 'Submitted'
    ), routes as (
      select r.* from public.get_expense_claim_approval_routes(array(select id from wanted)) r
    )
    select count(*)
      from wanted w
      left join routes r on r.claim_id = w.id
     where w.claimant_id <> v_uid
       and v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and (r.route is null
            or r.route = 'flat'
            or (r.route = 'admin' and v_role = 'Admin')
            or (r.route <> 'admin'
                and exists (select 1 from jsonb_array_elements(r.approvers) a where a->>'id' = v_uid::text)))
  );
  end if;

  -- site-cash plans: Submitted plans the viewer outranks but neither authored nor custodies
  -- (`availablePlanActions` approvePlan). The list reads every one, and so does this count (3118).
  if v_role in ('Admin', 'Executive', 'Project Manager', 'Finance') then
  v_total := v_total + (
    select count(*)
      from (
        select p.id, p.author_id, f.custodian_id
          from public.imprest_plans p
          join public.imprest_floats f on f.id = p.float_id
         where p.org_id = v_org
           and p.status = 'Submitted'
      ) x
     where v_role in ('Admin', 'Executive', 'Project Manager', 'Finance')
       and x.author_id <> v_uid
       and x.custodian_id is distinct from v_uid
  );
  end if;

  -- site-cash replenishments: Requested (approve/reject) or Approved (pay) for Admin·Finance, never
  -- the custodian or the requester; paying also excludes whoever approved it
  -- (`availableReplenishmentActions`). The list reads every one, and so does this count (3118).
  if v_role in ('Admin', 'Finance') then
  v_total := v_total + (
    select count(*)
      from (
        select r.status, r.requested_by, r.approved_by, f.custodian_id
          from public.imprest_replenishments r
          join public.imprest_floats f on f.id = r.float_id
         where r.org_id = v_org
           and r.status in ('Requested', 'Approved')
      ) x
     where v_role in ('Admin', 'Finance')
       and x.requested_by <> v_uid
       and x.custodian_id is distinct from v_uid
       and (x.status = 'Requested' or x.approved_by is distinct from v_uid)
  );
  end if;

  -- customer invoices: Admin·Finance (revenue write). A draft nobody recorded as authored by the
  -- viewer — the append-only authors set union the legacy scalar, failing closed on an
  -- unattributable draft (`submit_sales_invoice`, 0113/0114). PMO mode counts PMO-native drafts; a
  -- revenue tier owned by Odoo counts the ERP's drafts; any other external tier keeps its drafts
  -- out of PMO entirely (`useInvoicesAwaitingViewer`). Pairing counts through the ERP invoice only.
  select external_tier into v_rev_tier
    from public.external_domain_ownership
   where domain = 'revenue'
   limit 1;
  if v_role in ('Admin', 'Finance') then
    if v_rev_tier is null then
      -- native: the PMO raises this org's invoices
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    elsif v_rev_tier = 'odoo' then
      -- Odoo raises them; only the ERP's own drafts (never a PMO copy) wait here
      v_total := v_total + (
        select count(*)
          from public.sales_invoices s
         where s.org_id = v_org
           and s.status = 'Draft'
           and s.pmo_native is not true
           and s.paired_erp_invoice_id is null
           and (s.author_user_id is not null
                or exists (select 1 from public.sales_invoice_authors a where a.sales_invoice_id = s.id))
           and s.author_user_id is distinct from v_uid
           and not exists (select 1 from public.sales_invoice_authors a
                            where a.sales_invoice_id = s.id and a.user_id = v_uid)
      );
    end if;
    -- any other external tier: drafts are decided elsewhere → adds nothing
  end if;

  return v_total;
end $function$;
