-- 2903_work_order_history.sql — #3234: finished work orders loaded from the client's files as past records, for sales against cost.
-- Spec docs/specs/opening-balances.spec.md (FR-OPB-010..014). Proven by supabase/tests/2903_work_order_history.test.sql.
-- Reversal: rollback/2903_work_order_history_down.sql.
-- ⚑ A past record is read-only history. It never posts to stock, the ledger, a project actual, a claim or an invoice, so nothing reaches an ERP.
--   sales → the work order's net order value as imported (its final value), counted once as already invoiced and paid in
--           work_order_billing_lines, so a finished order never shows as still to invoice;
--   cost  → a figure on the record only, read by work_order_history_report beside the sales.
-- `-- mut:<id>` marks the line a mutation check breaks (the test must go red).

create table public.work_order_history (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations(id),
  work_order_id uuid not null references public.work_orders(id),
  closed_on     date not null,
  currency      text not null,
  sales_amount  numeric(16,2) not null check (sales_amount >= 0 and sales_amount < 'Infinity'::numeric),
  cost_amount   numeric(16,2) not null check (cost_amount >= 0 and cost_amount < 'Infinity'::numeric),
  note          text check (note is null or length(note) <= 500),
  loaded_by     uuid not null references public.profiles(id),
  loaded_at     timestamptz not null default now(),
  reversed_by   uuid references public.profiles(id),
  reversed_at   timestamptz,
  constraint work_order_history_reversed_pair check ((reversed_by is null) = (reversed_at is null))
);
create unique index work_order_history_live on public.work_order_history (work_order_id) where reversed_at is null;
create index work_order_history_org_idx on public.work_order_history (org_id, closed_on);

-- Written only by the definer RPCs below. Read by the live work-order money rule (2769, owner ruling 30 Nov 2026): Admin,
-- Executive and Finance read every finished work order; a Project Manager only those of projects in their money scope; never
-- Engineers. Hide-prices does not reach it: live work-order money (work_orders, progress_claims) is not on that list either.
alter table public.work_order_history enable row level security; alter table public.work_order_history force row level security;
create policy work_order_history_select on public.work_order_history for select to authenticated
  using (org_id = (select public.auth_org_id()) and (select public.is_active_member())
         and (select public.auth_role()) in ('Admin', 'Executive', 'Project Manager', 'Finance'));     -- mut:read_roles
create policy light_account_deny_select on public.work_order_history as restrictive for select to authenticated
  using ((select public.actor_is_light()) is not true);
create policy work_order_history_money_scope on public.work_order_history as restrictive for select to authenticated
  using ((select public.money_read_is_internal())
         or exists (select 1 from public.work_orders w where w.id = work_order_history.work_order_id
                      and public.project_money_in_scope(w.project_id)));                                 -- mut:pm_scope
revoke all on public.work_order_history from public, anon, authenticated;
grant select on public.work_order_history to authenticated;

-- FR-OPB-010..012: an active Admin turns a Draft work order with no PMO activity into a finished past record.
create or replace function public.load_work_order_history(p_work_order_id uuid, p_closed_on date, p_cost numeric, p_note text default null)
  returns uuid language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); w public.work_orders; v_id uuid := gen_random_uuid();
        v_sales numeric; v_tz text;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then                                                   -- mut:admin
    raise exception 'only an Admin loads or reverses a finished work order''s past record' using errcode = '42501'; end if;
  perform 1 from public.work_orders x where x.id = p_work_order_id and x.org_id = v_org;                  -- mut:org
  if not found then raise exception 'work order not found' using errcode = 'P0002'; end if;
  perform public.lock_work_order_billing(p_work_order_id);                                               -- mut:lock_after_org
  select * into w from public.work_orders x where x.id = p_work_order_id and x.org_id = v_org for update;
  if w.status <> 'Draft' then                                                                            -- mut:draft
    raise exception 'a past record is loaded onto the Draft work order imported from the file, before anything else happens on it' using errcode = 'P0001'; end if;
  if exists (select 1 from public.work_order_lines l where l.work_order_id = w.id) then                 -- mut:no_lines
    raise exception 'a past record carries totals only: import the finished work order without contract lines' using errcode = 'P0001'; end if;
  if public.opening_work_order_has_activity(w.id, null) then                                             -- mut:activity
    raise exception 'this work order already has acceptances, claims or invoices in PMO' using errcode = 'P0001'; end if;
  if p_closed_on is null or p_closed_on > public.stock_org_today(v_org) then                             -- mut:date
    raise exception 'the date the work order finished is required and cannot be in the future' using errcode = '23514'; end if;
  if p_cost is null or p_cost < 0 or p_cost = 'Infinity'::numeric or p_cost <> round(p_cost, 2) then    -- mut:cost
    raise exception 'the cost is required: 0 or more, at most 2 decimals' using errcode = '23514'; end if;
  v_sales := case when w.tax_treatment = 'inclusive' then w.order_value - coalesce(w.tax_amount, 0) else w.order_value end;
  if v_sales is null or v_sales < 0 then
    raise exception 'the work order has no value: import it with its final sales value' using errcode = '23514'; end if;
  select coalesce(o.default_timezone, 'UTC') into v_tz from public.organizations o where o.id = v_org;

  insert into public.work_order_history (id, org_id, work_order_id, closed_on, currency, sales_amount, cost_amount, note, loaded_by)
  values (v_id, v_org, w.id, p_closed_on, w.currency, round(v_sales, 2), p_cost, nullif(btrim(p_note), ''), v_uid);
  update public.work_orders set status = 'Closed', closed_at = (p_closed_on::timestamp at time zone v_tz) where id = w.id;
  perform public.log_audit('work_order_history.load', v_org, v_uid, v_id, jsonb_build_object('work_order_id', w.id,
    'closed_on', p_closed_on, 'currency', w.currency, 'sales_amount', round(v_sales, 2), 'cost_amount', p_cost));
  return v_id;
end $$;

-- FR-OPB-013: undo a wrong past record while nothing has happened on the work order since; it returns to Draft.
create or replace function public.reverse_work_order_history(p_id uuid) returns void
  language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare v_org uuid := public.auth_org_id(); v_uid uuid := auth.uid(); h public.work_order_history;
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() is distinct from 'Admin' then                                                   -- mut:admin_reverse
    raise exception 'only an Admin loads or reverses a finished work order''s past record' using errcode = '42501'; end if;
  select * into h from public.work_order_history x where x.id = p_id and x.org_id = v_org;
  if not found then raise exception 'past record not found' using errcode = 'P0002'; end if;
  perform public.lock_work_order_billing(h.work_order_id);
  perform 1 from public.work_orders w where w.id = h.work_order_id for update;
  select * into h from public.work_order_history x where x.id = p_id for update;
  if h.reversed_at is not null then raise exception 'this past record was already reversed' using errcode = 'P0001'; end if;
  if public.opening_work_order_has_activity(h.work_order_id, h.id) then                                  -- mut:reverse_activity
    raise exception 'a past record can be reversed only while nothing else has happened on the work order' using errcode = 'P0001'; end if;
  update public.work_order_history set reversed_by = v_uid, reversed_at = now() where id = h.id;
  update public.work_orders set status = 'Draft', closed_at = null, closed_by = null where id = h.work_order_id;
  perform public.log_audit('work_order_history.reverse', v_org, v_uid, h.id, jsonb_build_object('work_order_id', h.work_order_id,
    'closed_on', h.closed_on, 'sales_amount', h.sales_amount, 'cost_amount', h.cost_amount));
end $$;

-- FR-OPB-014: sales against cost per finished work order, to check against the file. The table's own read rule: Admin, Executive
-- and Finance read all; a Project Manager only projects in their money scope. Definer for the loader's name; the role gate,
-- the money scope and the org filter are here.
create or replace function public.work_order_history_report()
  returns table (id uuid, work_order_id uuid, label text, project_name text, closed_on date, currency text,
                 sales_amount numeric, cost_amount numeric, margin numeric, note text, loaded_at timestamptz, loaded_by_name text)
  language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform public.assert_not_light();
  perform public.assert_is_active_member();
  if public.auth_role() not in ('Admin', 'Executive', 'Project Manager', 'Finance') then                                                 -- mut:report_roles
    raise exception 'only Admin, Executive, Project Manager and Finance read the past records' using errcode = '42501'; end if;
  return query
  select h.id, h.work_order_id, coalesce(w.wo_number, w.client_po_number, w.title), pr.name, h.closed_on, h.currency,
         h.sales_amount, h.cost_amount, h.sales_amount - h.cost_amount, h.note, h.loaded_at, p.full_name
    from public.work_order_history h
    join public.work_orders w on w.id = h.work_order_id
    left join public.projects pr on pr.id = w.project_id
    left join public.profiles p on p.id = h.loaded_by
   where h.org_id = public.auth_org_id() and h.reversed_at is null                                       -- mut:report_org
     and public.project_money_in_scope(w.project_id)                                                       -- mut:report_pm_scope
   order by h.closed_on, 3;
end $$;

revoke all on function public.load_work_order_history(uuid, date, numeric, text), public.reverse_work_order_history(uuid),
  public.work_order_history_report() from public, anon;
grant execute on function public.load_work_order_history(uuid, date, numeric, text), public.reverse_work_order_history(uuid),
  public.work_order_history_report() to authenticated;

-- 1046 §6 verbatim, plus the live past records' sales: invoiced and paid before go-live (the accounting books carry them).
create or replace view public.work_order_billing_lines with (security_invoker = true) as
  select w.id as record_id, w.org_id, w.work_order_id, w.currency,
         case when w.is_down_payment then 0::numeric else w.net + w.recovery end as billed,
         (w.status in ('Submitted', 'Unpaid', 'Paid')) as submitted,
         (w.status = 'Paid') as paid
    from public.sales_invoice_work_billed w
   where w.work_order_id is not null and w.status <> 'Cancelled'
  union all
  select pc.id, pc.org_id, pc.work_order_id, pc.currency,
         case when pc.kind = 'down_payment' then 0::numeric else pc.gross_amount end,
         false, false
    from public.progress_claims pc
   where pc.work_order_id is not null and pc.withdrawn_at is null
     and not exists (select 1 from public.sales_invoices si where si.id = pc.id)
  union all
  select ob.id, ob.org_id, ob.work_order_id, ob.currency, ob.claimed_amount::numeric, true, true
    from public.opening_balances ob
   where ob.kind = 'work_order' and ob.reversed_at is null and ob.claimed_amount > 0
  union all
  select h.id, h.org_id, h.work_order_id, h.currency, h.sales_amount::numeric, true, true
    from public.work_order_history h
   where h.reversed_at is null and h.sales_amount > 0;                                                    -- mut:history_billed

-- CLI: the three past-record RPCs join the active-Admin `pmo rpc` tier. Every other endpoint and role fence is 2791's, unchanged.
-- drops: api_client_request_guard() | "'preview_stock_opening_history', 'load_stock_opening_history', 'import_work_orders', 'om_material_config', 'om_material_import', 'om_material_set_scale'];" | Append the three past-record RPCs.
-- drops: api_client_request_guard() | "dispatch_read_rpcs constant text[] := array['domain_owned_by_tier', 'actor_authorization_state'];" | The dispatch reads add actor_holds_job_role: adapter-dispatch asks it on the caller's token before every command (the Billing Officer check), so a CLI dispatch is no longer refused there.
create or replace function public.api_client_request_guard()
  returns void
  language plpgsql
  security invoker
  set search_path = ''
as $$
declare
  -- API CLIENT SURFACE — keep in step with scripts/pmo.mjs.
  write_tables constant text[] := array['projects', 'project_milestones', 'tasks', 'meetings', 'crm_activities', 'companies', 'contacts'];
  read_only_tables constant text[] := array['profiles', 'external_domain_ownership'];
  rpcs constant text[] := array['get_project_milestones'];
  -- ACTIVE-ADMIN TIER (`pmo load`, #796) — keep in step with scripts/pmo.mjs LOAD_TABLES / LOAD_RPCS.
  admin_write_tables constant text[] := array['budget_versions', 'budget_line_items', 'boq_items'];
  admin_rpcs constant text[] := array['set_project_contract_value', 'transition_project', 'import_budget_line_v2'];
  -- #1835 stage-date correction tier: exact RPC + read endpoint, active Admin only.
  stage_admin_rpcs constant text[] := array['redate_stage_entry'];
  stage_admin_tables constant text[] := array['project_stage_entries'];
  -- PROCUREMENT-WRITER TIER (`pmo purchases`, #1319) — keep in step with scripts/lib/pmo-purchases.mjs.
  purchase_rpcs constant text[] := array['link_erp_purchase_documents', 'link_procurement_sharepoint_item',
    'attach_erp_journal_lines', 'project_erp_journal_lines', 'create_record_only_journal_purchase', 'undo_captured_purchase'];  -- 0688 (#1919)
  purchase_read_views constant text[] := array['erp_purchase_orphans', 'erp_purchase_orphans_all'];  -- 0364
  -- ADMIN/FINANCE TIER (`pmo purchases set-aside`, #1319 AC-13)  -- 0364
  set_aside_rpcs constant text[] := array['mark_erp_purchase_documents'];  -- 0364
  -- ACTIVE-ADMIN `pmo rpc` TIER (#1326) — keep in step with scripts/pmo.mjs ADMIN_RPCS.  -- 0366
  admin_cli_rpcs constant text[] := array['recategorise_budget_lines', 'list_account_reconciliation', 'dispose_account_reconciliation',  -- 0366
    'load_work_order_opening', 'load_stock_opening', 'reverse_opening_balance', 'opening_balance_report',  -- 1047
    'preview_stock_opening_history', 'load_stock_opening_history', 'import_work_orders', 'om_material_config', 'om_material_import', 'om_material_set_scale',  -- 1902
    'load_work_order_history', 'reverse_work_order_history', 'work_order_history_report'];  -- 2903
  -- OPERATOR READ TIER (`pmo get/documents/m365`, #1270) — keep in step with scripts/pmo.mjs.  -- 0367
  operator_read_tables constant text[] := array['budget_versions', 'budget_line_items', 'budget_category_account_map', 'erp_gl_entry_mirror', 'project_documents', 'org_m365_document_settings', 'm365_record_folder_sweeps',  -- 0367
    'contract_rate_lines', 'contract_rate_assignees', 'work_orders'];  -- 0518
  operator_read_rpcs constant text[] := array['project_mapped_actuals', 'link_m365_documents_batch'];  -- 0367
  -- BUDGET OPS TIER (`pmo budgets`, #1270 B): the activation check. Same role set as the RPC's own check. A Draft's source
  -- file goes through link_m365_documents_batch (0367 tier, host-pinned). activate_budget_version is deliberately NOT here
  -- (owner has not ruled).  -- 0370
  budget_ops_rpcs constant text[] := array['budget_activation_mode'];  -- 0370
  -- ACTIVE-ADMIN ACCOUNT-MAP TIER (`pmo accounts map set`, #1270 B) — the same Admin rule as the table's own policy.  -- 0370
  account_map_tables constant text[] := array['budget_category_account_map'];  -- 0370
  account_map_rpcs constant text[] := array['set_budget_push_account'];  -- 0370
  -- COST ATTRIBUTION TIER (`pmo attribution`, #1271): preview/save/end for active Admin/Finance; list for the
  -- project-actuals audience. Same role sets as the RPCs' own checks.  -- 0376
  cost_attribution_write_rpcs constant text[] := array['preview_cost_attribution', 'save_cost_attribution_rule', 'end_cost_attribution_rule'];  -- 0376
  cost_attribution_read_rpcs constant text[] := array['list_cost_attribution_rules'];  -- 0376
  -- EQUIPMENT TIER (`pmo equipment`, #1519): costing preview/save/end for active Admin/Finance; costing and allocation
  -- reads for the amounts audience; usage totals for any active member. Same role sets as the RPCs' own checks.  -- 0497
  equipment_write_rpcs constant text[] := array['preview_equipment_costing', 'save_equipment_costing', 'end_equipment_costing'];  -- 0497
  equipment_read_rpcs constant text[] := array['list_equipment_costing', 'list_equipment_allocations'];  -- 0497
  equipment_usage_rpcs constant text[] := array['list_equipment_usage_totals'];  -- 0497
  -- TIME-AND-MATERIALS TIER (`pmo tm`, #1514): the rate and sign-off writers for active Admin/Finance; the claim list and
  -- preview for the amounts audience. Same role sets as the RPCs' own checks. The rate card itself is a table read, so
  -- `contract_rate_lines` and `contract_rate_assignees` join the operator read tier below; RLS stays the tenancy rule.  -- 0518
  tm_write_rpcs constant text[] := array['save_contract_rate_line', 'end_contract_rate_line', 'set_contract_rate_assignee', 'end_contract_rate_assignee', 'assemble_tm_claim', 'deselect_tm_source', 'prepare_tm_signoff', 'withdraw_tm_signoff', 'confirm_tm_signoff'];  -- 0518
  tm_read_rpcs constant text[] := array['list_tm_claims', 'preview_tm_claim', 'list_tm_claim_source_details'];  -- 0588
  -- NATIVE RECEIPT TIER (`pmo purchases receive` on a PMO-owned org, #1866): same role set as the RPC's own check.  -- 0702
  native_receipt_rpcs constant text[] := array['create_procurement_receipt'];  -- 0702
  -- ACTIVE-ADMIN CAPTURE-READ TIER (`pmo purchases capture`, #2276) — keep in step with supabase/functions/purchase-capture.  -- 0872
  capture_read_rpcs constant text[] := array['purchase_capture_source_page', 'purchase_capture_ledger_page', 'purchase_capture_feed_health'];  -- 0872
  -- DISPATCH-READ TIER (`pmo purchases receive|pay-captured`, external `pmo companies create`, #2278) — keep in step with
  -- supabase/functions/adapter-dispatch/authGuard.ts and pmo-portal/src/lib/adapterSeam/cutoverGate.ts.  -- 0876
  dispatch_read_rpcs constant text[] := array['domain_owned_by_tier', 'actor_authorization_state', 'actor_holds_job_role'];  -- 0876; 2903: the Billing Officer dispatch check (adapter-dispatch billingOfficerGuard)
  dispatch_read_procurement_rpcs constant text[] := array['pre_cutover_procurement'];  -- 0876
  -- ACTIVE-ADMIN CAPTURE-ASSIGNMENT TIER (`pmo purchases assign`, #2195) — keep in step with supabase/functions/purchase-capture.  -- 0882
  capture_assign_rpcs constant text[] := array['assign_capture_invoices', 'purchase_capture_assignment_report'];  -- 0882
  -- DOCUMENT-REGISTER WRITE TIER (`pmo documents create|upload`, #1857) — keep in step with scripts/pmo.mjs DOCUMENT_WRITE_TABLES.  -- 0884
  document_write_tables constant text[] := array['project_documents'];  -- 0884
  -- OPERATOR ONBOARDING TIER (`pmo org add`, #2280) — keep in step with scripts/lib/pmo-org.mjs and supabase/functions/operator-org.  -- 0894
  operator_onboard_rpcs constant text[] := array['is_operator', 'is_active_member', 'operator_plan_catalogue', 'operator_org_plan',  -- 0894
    'operator_create_org_with_setup'];  -- 0894
  -- PURCHASE-HISTORY IMPORT TIER (`pmo purchases import-history`, #1855) — active Admin, as the RPC's own check; keep in step with scripts/lib/pmo-purchases.mjs.  -- 0899
  history_import_rpcs constant text[] := array['import_purchase_history'];  -- 0899
  -- PURCHASE-HISTORY UNDO TIER (`pmo purchases undo-import`, #2321) — active Admin, as the RPC's own check; keep in step with scripts/lib/pmo-purchases.mjs.  -- 1141
  history_undo_rpcs constant text[] := array['undo_imported_purchase'];  -- 1141
  -- ACTIVE-ADMIN CORRECTION TIER (`pmo correct contract-line|budget-line`, #1858) — PATCH on these two tables only, one row per request;  -- 0899
  -- the columns a token may change are fixed by the api_client_restrict_patch_columns() trigger on each table. Keep in step with scripts/lib/pmo-correct.mjs.  -- 0899
  correction_patch_tables constant text[] := array['boq_items', 'budget_line_items'];  -- 0899
  claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  headers jsonb := coalesce(nullif(current_setting('request.headers', true), '')::jsonb, '{}'::jsonb);
  method text := current_setting('request.method', true);
  path text := coalesce(current_setting('request.path', true), '');
  -- Tokens of the Prefer value the guard receives: split on commas, each trimmed at its ends only, case-sensitive.  -- 0899
  prefer_tokens text[] := (select coalesce(array_agg(btrim(t, E' \t\n\v\f\r')), '{}') from unnest(string_to_array(coalesce(headers ->> 'prefer', ''), ',')) t);  -- 0899
  target text;
begin
  if claims is null or not (claims ? 'client_id') then
    return; -- not an OAuth API client: nothing to decide here
  end if;

  if coalesce(headers ->> 'accept-profile', 'public') <> 'public'
     or coalesce(headers ->> 'content-profile', 'public') <> 'public' then
    raise exception using errcode = '42501',
      message = 'OAuth API clients may use the public schema only';
  end if;

  -- `Prefer: resolution=merge-duplicates|ignore-duplicates` turns a POST into an upsert (an UPDATE on
  -- conflict), which would let a POST-only grant edit rows. The CLI never sends it; refuse it everywhere.
  if coalesce(headers ->> 'prefer', '') ilike '%resolution=%' then
    raise exception using errcode = '42501',
      message = 'OAuth API clients may not upsert (Prefer: resolution=)';
  end if;

  if path like '/rpc/%' then
    target := substr(path, 6);
    if method = 'POST' and target = any (rpcs) then
      return;
    end if;
    if method = 'POST' and target = any (admin_rpcs) then
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method = 'POST' and target = any (stage_admin_rpcs) then  -- 0585
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method = 'POST' and target = any (purchase_rpcs) then
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method = 'POST' and target = any (operator_read_rpcs) then  -- 0367
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0367
        return;  -- 0367
      end if;  -- 0367
    end if;  -- 0367
    if method = 'POST' and target = any (budget_ops_rpcs) then  -- 0370
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0370
        return;  -- 0370
      end if;  -- 0370
    end if;  -- 0370
    if method = 'POST' and target = any (account_map_rpcs) then  -- 0370
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0370
        return;  -- 0370
      end if;  -- 0370
    end if;  -- 0370
    if method = 'POST' and target = any (cost_attribution_write_rpcs) then  -- 0376
      if coalesce(public.auth_role()::text in ('Admin', 'Finance') and public.is_active_member(), false) then  -- 0376
        return;  -- 0376
      end if;  -- 0376
    end if;  -- 0376
    if method = 'POST' and target = any (cost_attribution_read_rpcs) then  -- 0376
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0376
        return;  -- 0376
      end if;  -- 0376
    end if;  -- 0376
    if method = 'POST' and target = any (equipment_write_rpcs) then  -- 0497
      if coalesce(public.auth_role()::text in ('Admin', 'Finance') and public.is_active_member(), false) then  -- 0497
        return;  -- 0497
      end if;  -- 0497
    end if;  -- 0497
    if method = 'POST' and target = any (equipment_read_rpcs) then  -- 0497
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0497
        return;  -- 0497
      end if;  -- 0497
    end if;  -- 0497
    if method = 'POST' and target = any (equipment_usage_rpcs) then  -- 0497
      if coalesce(public.is_active_member(), false) then  -- 0497
        return;  -- 0497
      end if;  -- 0497
    end if;  -- 0497
    if method = 'POST' and target = any (tm_write_rpcs) then  -- 0518
      if coalesce(public.auth_role()::text in ('Admin', 'Finance') and public.is_active_member(), false) then  -- 0518
        return;  -- 0518
      end if;  -- 0518
    end if;  -- 0518
    if method = 'POST' and target = any (tm_read_rpcs) then  -- 0518
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0518
        return;  -- 0518
      end if;  -- 0518
    end if;  -- 0518
    if method = 'POST' and target = any (native_receipt_rpcs) then  -- 0702
      if coalesce(public.auth_role()::text in ('Admin', 'Project Manager') and public.is_active_member(), false) then  -- 0702
        return;  -- 0702
      end if;  -- 0702
    end if;  -- 0702
    if method = 'POST' and target = any (set_aside_rpcs) then  -- 0364
      if coalesce(public.auth_role()::text in ('Admin', 'Finance') and public.is_active_member(), false) then  -- 0364
        return;  -- 0364
      end if;  -- 0364
    end if;  -- 0364
    if method = 'POST' and target = any (capture_read_rpcs) then  -- 0872
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0872
        return;  -- 0872
      end if;  -- 0872
    end if;  -- 0872
    if method = 'POST' and target = any (dispatch_read_rpcs) then  -- 0876
      if coalesce(public.is_active_member(), false) then  -- 0876
        return;  -- 0876
      end if;  -- 0876
    end if;  -- 0876
    if method = 'POST' and target = any (dispatch_read_procurement_rpcs) then  -- 0876
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0876
        return;  -- 0876
      end if;  -- 0876
    end if;  -- 0876
    if method = 'POST' and target = any (capture_assign_rpcs) then  -- 0882
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0882
        return;  -- 0882
      end if;  -- 0882
    end if;  -- 0882
    if method = 'POST' and target = any (operator_onboard_rpcs) then  -- 0894
      if coalesce(public.is_operator() and public.is_active_member(), false) then  -- 0894
        return;  -- 0894
      end if;  -- 0894
    end if;  -- 0894
    if method = 'POST' and target = any (history_import_rpcs) then  -- 0899
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0899
        return;  -- 0899
      end if;  -- 0899
    end if;  -- 0899
    if method = 'POST' and target = any (history_undo_rpcs) then  -- 1141
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 1141
        return;  -- 1141
      end if;  -- 1141
    end if;  -- 1141
    if method = 'POST' and target = any (admin_cli_rpcs) then  -- 0366
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0366
        return;  -- 0366
      end if;  -- 0366
    end if;  -- 0366
  else
    target := substr(path, 2); -- exact table name; anything longer matches no list entry
    if method = 'GET' and (target = any (write_tables) or target = any (read_only_tables)) then
      return;
    end if;
    if method in ('POST', 'PATCH') and target = any (write_tables) then
      return;
    end if;
    if method in ('GET', 'POST') and target = any (admin_write_tables) then
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method in ('GET', 'POST') and target = any (account_map_tables) then  -- 0370
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then  -- 0370
        return;  -- 0370
      end if;  -- 0370
    end if;  -- 0370
    if method = 'GET' and target = any (stage_admin_tables) then  -- 0585
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method = 'GET' and target = any (operator_read_tables) then  -- 0367
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0367
        return;  -- 0367
      end if;  -- 0367
    end if;  -- 0367
    if method = 'GET' and target = any (purchase_read_views) then
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then
        return;
      end if;
    end if;
    if method in ('POST', 'PATCH') and target = any (document_write_tables) then  -- 0884
      if coalesce(public.auth_role()::text in ('Admin', 'Executive', 'Project Manager', 'Finance') and public.is_active_member(), false) then  -- 0884
        return;  -- 0884
      end if;  -- 0884
    end if;  -- 0884
    -- The guard cannot see the filter; it asks for `handling=strict` and `max-affected=1` once each, spelled exactly. The one-row  -- 0899
    -- cap is the statement trigger's, whatever the header says.  -- 0899
    if method = 'PATCH' and target = any (correction_patch_tables) then  -- 0899
      if coalesce(public.auth_role() = 'Admin'::public.user_role and public.is_active_member(), false)  -- 0899
         and (select count(*) from unnest(prefer_tokens) t where t like 'handling%') = 1 and 'handling=strict' = any (prefer_tokens)  -- 0899
         and (select count(*) from unnest(prefer_tokens) t where t like 'max-affected%') = 1 and 'max-affected=1' = any (prefer_tokens) then  -- 0899
        return;  -- 0899
      end if;  -- 0899
    end if;  -- 0899
  end if;

  raise exception using errcode = '42501',
    message = format('%s %s is not available to OAuth API clients', method, path),
    hint = 'The API client surface is documented in docs/runbooks/pmo-cli.md';
end;
$$;
