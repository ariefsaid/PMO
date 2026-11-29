-- 2843: budget activation follows the role rulings (OD-BUDGET-6; owner on #1407, 27 Oct: a Project Manager drafts, does not activate).
-- Activation and return are by Admin, Executive and Finance, and by a Project Manager-level person only while they hold the
-- Operational Manager job role (key operational_manager; until that role exists the test is false for everyone).
-- The drafter/editor rule and the sole-operator exception (0298) are unchanged and checked first, so a drafter still reads why;
-- a sole operator also passes the role rule (the exception exists because nobody else can activate).
-- Also: ERP ledger actuals are read in full by Admin, Executive and Finance; everyone else reads only rows tied to a project
-- (every reader for other roles is a per-project budget read). Payables aging is Admin, Executive and Finance only; the
-- supplier page's supply-risk suggestion keeps its per-supplier totals through vendor_ap_aging_totals.
-- Bodies restated from 0579 (activate) and 0792 (return) with the 1530 field-account guard; only the role test changes.
-- Rollback: supabase/migrations/rollback/2843_budget_activation_scope_down.sql

create function public.budget_activator() returns boolean
  language sql stable security invoker set search_path = public, pg_temp as $$
  select coalesce(public.auth_role() in ('Admin','Executive','Finance')                         -- mut:activator_levels
      or (public.auth_role() = 'Project Manager'
          and public.actor_built_in_role() is not distinct from 'operational_manager'), false)  -- mut:opm_activates
$$;
revoke all on function public.budget_activator() from public, anon, authenticated;
grant execute on function public.budget_activator() to service_role;

create or replace function public.activate_budget_version(version_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_initial_project uuid;
  v_initial_org uuid;
  v_project uuid;
  v_project_org uuid;
  v_project_start date;
  v_project_end date;
  v_org uuid;
  v_status budget_status;
  v_drafter uuid;
  v_sole_operator boolean := false;
  v_mode text;
  v_gap text;
  v_predecessor uuid;
  v_predecessor_mode text;
  v_predecessor_basis jsonb;
  v_successor_basis jsonb;
  v_changed_range boolean := false;
  v_live_count integer;
  v_request uuid := gen_random_uuid();
begin
  perform public.assert_not_light();
  select project_id,org_id into v_initial_project,v_initial_org from public.budget_versions where id=version_id;
  if not found or v_initial_project is null then raise exception 'budget version not found' using errcode='P0002'; end if;
  if v_initial_org is distinct from auth_org_id() or auth_role() not in ('Admin','Executive','Project Manager','Finance')
     or not public.is_active_member() then raise exception 'not authorized' using errcode='42501'; end if;
  select org_id into v_project_org from public.projects where id=v_initial_project;
  if not found or v_project_org is distinct from auth_org_id() then raise exception 'not authorized' using errcode='42501'; end if;
  select org_id,start_date,end_date into v_project_org,v_project_start,v_project_end
    from public.projects where id=v_initial_project for update;
  if not found then raise exception 'not authorized' using errcode='42501'; end if;
  select project_id,org_id,status,created_by,budget_mode into v_project,v_org,v_status,v_drafter,v_mode
    from public.budget_versions where id=version_id for update;
  if not found or v_project is null then raise exception 'budget version not found' using errcode='P0002'; end if;
  if v_project is distinct from v_initial_project then raise exception 'budget version project changed while activating' using errcode='P0001'; end if;
  if v_org is distinct from auth_org_id() or auth_role() not in ('Admin','Executive','Project Manager','Finance')
     or not public.is_active_member() then raise exception 'not authorized' using errcode='42501'; end if;
  if v_project_org is distinct from auth_org_id() then raise exception 'not authorized' using errcode='42501'; end if;
  if exists (select 1 from public.budget_version_editors e where e.budget_version_id=version_id and e.user_id=auth.uid()) then
    select count(*)=1 and bool_or(p.id=auth.uid()) into v_sole_operator
      from public.profiles p where p.org_id=v_org and public.is_active_member(p.id);
    if not coalesce(v_sole_operator,false) then
      raise exception 'separation of duties: You edited this version, so someone else must activate it.' using errcode='42501';
    end if;
  end if;
  if v_drafter is not null and v_drafter=auth.uid() and not v_sole_operator then
    select count(*)=1 and bool_or(p.id=auth.uid()) into v_sole_operator
      from public.profiles p where p.org_id=v_org and public.is_active_member(p.id);
    if not coalesce(v_sole_operator,false) then
      raise exception 'separation of duties: the person who drafted a budget version cannot activate it' using errcode='42501';
    end if;
  end if;
  if v_drafter is null and auth_role() not in ('Admin','Finance') then
    raise exception 'a budget version with no recorded drafter can be activated by Admin or Finance only' using errcode='42501';
  end if;
  -- The sole-operator exception (0298) also covers the role rule: a lone member has nobody else to activate.
  if not public.budget_activator()                                                               -- mut:act_role_gate
     and not coalesce((select count(*)=1 and bool_or(p.id=auth.uid()) from public.profiles p
                        where p.org_id=v_org and public.is_active_member(p.id)), false) then          -- mut:sole_role
    raise exception 'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager activates it' using errcode='42501';
  end if;
  if v_status <> 'Draft' then raise exception 'only a Draft version can be activated' using errcode='P0001'; end if;
  if v_mode='whole_project' then
    select gap into v_gap from public.budget_distribution_gaps(version_id) as gaps(gap) order by gap limit 1;
    if v_gap is not null then raise exception 'budget distribution is incomplete for category %',v_gap using errcode='P0001'; end if;
    select p.basis into v_successor_basis from public.budget_distribution_plans p where p.budget_version_id=version_id;
    if v_successor_basis is null or jsonb_typeof(v_successor_basis->'years') is distinct from 'array' then
      raise exception 'whole-project budget basis is unresolved; save the verified fiscal-year range before activation' using errcode='P0001';
    end if;
    if jsonb_array_length(v_successor_basis->'years')=0
       or v_successor_basis->>'projectStart' is distinct from v_project_start::text
       or v_successor_basis->>'projectEnd' is distinct from v_project_end::text then
      raise exception 'whole-project budget basis is stale; resolve the current project dates and fiscal-year range before activation' using errcode='P0001';
    end if;
  end if;

  select count(*)::integer into v_live_count from public.budget_versions b
   where b.org_id=v_org and b.project_id=v_project and b.status='Active' and b.id<>version_id;
  if v_live_count > 1 then raise exception 'project has more than one Active budget predecessor' using errcode='P0001'; end if;
  select b.id,b.budget_mode into v_predecessor,v_predecessor_mode from public.budget_versions b
   where b.org_id=v_org and b.project_id=v_project and b.status='Active' and b.id<>version_id
   order by b.id for update;
  if found then
    if v_predecessor_mode is distinct from v_mode then
      v_changed_range := true;
    elsif v_mode='whole_project' then
      select p.basis into v_predecessor_basis from public.budget_distribution_plans p where p.budget_version_id=v_predecessor;
      v_changed_range := v_predecessor_basis is null
        or v_predecessor_basis->'projectStart' is distinct from v_successor_basis->'projectStart'
        or v_predecessor_basis->'projectEnd' is distinct from v_successor_basis->'projectEnd'
        or v_predecessor_basis->'years' is distinct from v_successor_basis->'years';
    end if;
    if v_changed_range then
      perform public.queue_budget_archive_cancel(v_predecessor,auth.uid(),v_request);
    end if;
    update public.budget_versions set status='Archived'
     where id=v_predecessor and org_id=v_org and project_id=v_project and status='Active';
    if not found then raise exception 'Active budget predecessor changed while activating' using errcode='P0001'; end if;
  end if;
  update public.budget_versions set status='Active',activated_at=now(),
      activation_basis=case when v_sole_operator then 'sole_operator' else 'standard' end
   where id=version_id and org_id=v_org and project_id=v_project and status='Draft';
  if not found then raise exception 'only a Draft version can be activated' using errcode='P0001'; end if;
end $$;
revoke all on function public.activate_budget_version(uuid) from public,anon;
grant execute on function public.activate_budget_version(uuid) to authenticated;

create or replace function public.return_budget_version(version_id uuid, reason text)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_org uuid; v_status budget_status; v_drafter uuid; v_returned timestamptz;
  v_reason text := btrim(coalesce(reason, ''));
begin
  perform public.assert_not_light();
  select org_id,status,created_by,returned_at into v_org,v_status,v_drafter,v_returned
    from public.budget_versions where id=version_id for update;
  if not found then raise exception 'budget version not found' using errcode='P0002'; end if;
  if v_org is distinct from auth_org_id() or auth_role() not in ('Admin','Executive','Project Manager','Finance')
     or not public.is_active_member() then raise exception 'not authorized' using errcode='42501'; end if;
  -- Same separation of duties as activation, minus the sole-operator exception: a lone operator has
  -- nobody to return a draft to.
  if exists (select 1 from public.budget_version_editors e where e.budget_version_id=version_id and e.user_id=auth.uid()) then
    raise exception 'separation of duties: You edited this version, so someone else must return it.' using errcode='42501';
  end if;
  if v_drafter is not null and v_drafter=auth.uid() then
    raise exception 'separation of duties: the person who drafted a budget version cannot return it' using errcode='42501';
  end if;
  if v_drafter is null and auth_role() not in ('Admin','Finance') then
    raise exception 'a budget version with no recorded drafter can be returned by Admin or Finance only' using errcode='42501';
  end if;
  if not public.budget_activator() then                                                          -- mut:ret_role_gate
    raise exception 'a Project Manager drafts a budget version; Finance, an Executive, an Admin or an Operational Manager returns it' using errcode='42501';
  end if;
  if v_status <> 'Draft' then raise exception 'only a Draft version can be returned' using errcode='P0001'; end if;
  if v_returned is not null then raise exception 'this version has already been returned' using errcode='P0001'; end if;
  if v_reason = '' or length(v_reason) > 1000 then
    raise exception 'a return reason of 1 to 1000 characters is required' using errcode='22023';
  end if;
  update public.budget_versions set returned_at=now(), returned_by=auth.uid(), return_reason=v_reason
   where id=version_id and status='Draft';
  perform public.log_audit('budget_version.return', v_org, auth.uid(), version_id,
                           jsonb_build_object('reason', v_reason));
end $$;
revoke all on function public.return_budget_version(uuid,text) from public, anon;
grant execute on function public.return_budget_version(uuid,text) to authenticated;

-- ERP ledger actuals: ledger rows with no project are overhead spending, company-wide finance.
create policy erp_actuals_snapshot_finance_scope on public.erp_actuals_snapshot
  as restrictive for select to authenticated
  using ((select public.auth_role()) in ('Admin','Executive','Finance') or project_id is not null);  -- mut:actuals_scope

-- Payables aging: company-wide finance. A second restrictive policy (0350's read-scope policy stays as it is).
create policy erp_ap_aging_snapshot_finance_scope on public.erp_ap_aging_snapshot
  as restrictive for select to authenticated
  using ((select public.auth_role()) in ('Admin','Executive','Finance'));                              -- mut:aging_scope

-- One supplier's ERP payables totals for the supply-risk suggestion, for the roles that read it before (the table's old
-- read rule: Admin, Executive, Project Manager level, Finance). Never row-level aging.
create function public.vendor_ap_aging_totals(p_company_id uuid)
  returns table (currency text, unpaid_amount numeric, over60_amount numeric)
  language sql stable security definer set search_path = public, pg_temp as $$
  with co as (
    select c.id, nullif(btrim(c.erp_supplier_name), '') as party from public.companies c
     where public.assert_not_light() and c.id = p_company_id and c.org_id = public.auth_org_id() and c.type = 'Vendor'
       and public.is_active_member()
       and public.auth_role() in ('Admin','Executive','Project Manager','Finance')               -- mut:aging_totals_gate
  ), generation as (
    select s.snapshot_id from public.erp_ap_aging_snapshot s
     where s.org_id = public.auth_org_id() order by s.as_of desc, s.created_at desc limit 1
  )
  select s.currency, sum(coalesce(s.total_outstanding, 0)), sum(coalesce(s.b_61_90, 0) + coalesce(s.b_90_plus, 0))
    from public.erp_ap_aging_snapshot s cross join co
   where s.org_id = public.auth_org_id() and s.snapshot_id = (select snapshot_id from generation)
     and (s.party_type is null or lower(s.party_type) = 'supplier')
     and ((co.party is not null and btrim(s.party) = co.party) or s.company_id = co.id)
   group by s.currency
$$;
revoke all on function public.vendor_ap_aging_totals(uuid) from public, anon;
grant execute on function public.vendor_ap_aging_totals(uuid) to authenticated, service_role;

-- 1150 body; the ERP basis reads the totals helper, so the caller no longer reads the aging table.
-- drops: vendor_supply_risk_suggestion(uuid) | "v_snapshot   uuid;" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "select s.snapshot_id into v_snapshot" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.erp_ap_aging_snapshot s" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "from public.erp_ap_aging_snapshot s" | Second read of the aging table (the sums), also moved into vendor_ap_aging_totals.
-- drops: vendor_supply_risk_suggestion(uuid) | "where s.org_id = v_org" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "order by s.as_of desc, s.created_at desc" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "limit 1;" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "'currency', m.cur, 'unpaid_amount', m.tot, 'over60_amount', m.o60," | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "'invoice_count', null, 'oldest_age_days', null) order by m.cur), '[]'::jsonb)" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "from (select s.currency as cur," | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "sum(coalesce(s.total_outstanding, 0)) as tot," | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "sum(coalesce(s.b_61_90, 0) + coalesce(s.b_90_plus, 0)) as o60" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "where s.org_id = v_org and s.snapshot_id = v_snapshot" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "and (s.party_type is null or lower(s.party_type) = 'supplier')" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "and ((nullif(btrim(v_co.erp_supplier_name), '') is not null and btrim(s.party) = btrim(v_co.erp_supplier_name))" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "or s.company_id = p_company_id)" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
-- drops: vendor_supply_risk_suggestion(uuid) | "group by s.currency) m;" | The ERP-basis totals moved into vendor_ap_aging_totals (same generation, match and sums).
create or replace function public.vendor_supply_risk_suggestion(p_company_id uuid) returns jsonb
  language plpgsql stable security invoker set search_path = public as $$
declare
  v_org        uuid := (select public.auth_org_id());
  v_co         public.companies%rowtype;
  v_today      date;
  v_rows       jsonb;
  v_unknown    int := 0;
  v_oldest     int;
  v_over60     boolean;
begin
  select * into v_co from public.companies
   where id = p_company_id and org_id = v_org and type = 'Vendor';
  if not found then
    return null;
  end if;

  -- ERP basis: the accounting system is the truth; PMO invoice rows are never re-aged.
  if public.domain_externally_owned(v_org, 'procurement') then
    select coalesce(jsonb_agg(jsonb_build_object(
             'currency', t.currency, 'unpaid_amount', t.unpaid_amount, 'over60_amount', t.over60_amount,
             'invoice_count', null, 'oldest_age_days', null) order by t.currency), '[]'::jsonb)
      into v_rows
      from public.vendor_ap_aging_totals(p_company_id) t;
    if jsonb_array_length(v_rows) = 0 then
      return jsonb_build_object('basis', 'erp', 'suggested_status', null, 'no_aging_data', true,
                                'unknown_count', 0, 'oldest_age_days', null, 'currencies', '[]'::jsonb);
    end if;
    select bool_or((c ->> 'over60_amount')::numeric > 0) into v_over60 from jsonb_array_elements(v_rows) c;
    return jsonb_build_object('basis', 'erp',
                              'suggested_status', case when v_over60 then 'at_risk' else 'active' end,
                              'no_aging_data', false, 'unknown_count', 0, 'oldest_age_days', null,
                              'currencies', v_rows);
  end if;

  -- PMO basis.
  select (now() at time zone coalesce(o.default_timezone, 'UTC'))::date into v_today
    from public.organizations o where o.id = v_org;

  with cases as (
    select p.id, p.currency, pi.n as n_pmo, pi.d as first_date,
           case
             when pi.n = 0 and ei.n > 0 then
               case when ei.n_out_null > 0 then null else greatest(ei.s_out, 0) end
             when pi.n + ei.n = 0 then null
             when pi.n_null + ei.n_gt_null > 0 or pp.n_null + ep.n_gt_null > 0 then null
             else greatest(pi.s + ei.s_gt - (pp.s + ep.s_gt), 0)
           end as unpaid
      from public.procurements p
      left join lateral (select count(*) as n, count(*) filter (where i.amount is null) as n_null,
                                coalesce(sum(i.amount), 0) as s, min(i.invoice_date) as d
                           from public.procurement_invoices i where i.procurement_id = p.id) pi on true
      left join lateral (select count(*) as n, count(*) filter (where e.grand_total is null) as n_gt_null,
                                count(*) filter (where e.outstanding_amount is null) as n_out_null,
                                coalesce(sum(e.grand_total), 0) as s_gt, coalesce(sum(e.outstanding_amount), 0) as s_out
                           from public.erp_purchase_documents_linked e
                          where e.procurement_id = p.id and e.erp_docstatus = 1 and e.pmo_owned = false
                            and e.erp_doctype = 'Purchase Invoice') ei on true
      left join lateral (select count(*) filter (where e.grand_total is null) as n_gt_null,
                                coalesce(sum(e.grand_total), 0) as s_gt
                           from public.erp_purchase_documents_linked e
                          where e.procurement_id = p.id and e.erp_docstatus = 1 and e.pmo_owned = false
                            and e.erp_doctype = 'Payment Entry') ep on true
      left join lateral (select count(*) filter (where y.amount is null) as n_null,
                                coalesce(sum(y.amount), 0) as s
                           from public.payments y where y.procurement_id = p.id and y.status = 'Paid') pp on true
     where p.vendor_id = p_company_id and p.org_id = v_org and p.status = 'Vendor Invoiced'),
  aged as (
    select c.*, case when c.first_date is null then null else greatest(0, v_today - c.first_date) end as age
      from cases c),
  per_cur as (
    select a.currency as cur,
           sum(a.unpaid) filter (where a.unpaid > 0) as tot,
           sum(a.unpaid) filter (where a.unpaid > 0 and a.age > 60) as o60,
           sum(a.n_pmo) filter (where a.unpaid > 0 and a.age > 60) as cnt,
           max(a.age) filter (where a.unpaid > 0) as oldest
      from aged a
     group by a.currency)
  select coalesce(jsonb_agg(jsonb_build_object(
           'currency', cur, 'unpaid_amount', coalesce(tot, 0), 'over60_amount', coalesce(o60, 0),
           'invoice_count', coalesce(cnt, 0), 'oldest_age_days', oldest) order by cur)
           filter (where coalesce(tot, 0) > 0), '[]'::jsonb),
         (select count(*) from aged where unpaid is null),
         (select max(age) from aged where unpaid > 0)
    into v_rows, v_unknown, v_oldest
    from per_cur;

  select coalesce(bool_or((c ->> 'over60_amount')::numeric > 0), false) into v_over60 from jsonb_array_elements(v_rows) c;
  return jsonb_build_object('basis', 'pmo',
                            'suggested_status', case when v_over60 then 'at_risk' else 'active' end,
                            'no_aging_data', false, 'unknown_count', v_unknown, 'oldest_age_days', v_oldest,
                            'currencies', v_rows);
end; $$;
revoke all on function public.vendor_supply_risk_suggestion(uuid) from public, anon;
grant execute on function public.vendor_supply_risk_suggestion(uuid) to authenticated;
