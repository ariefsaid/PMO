-- New built-in job role: Operational Manager (owner ruling 2026-10-27, stopgap ahead of ADR-0103 per the ruling of 2026-11-29, #1407).
-- Project Manager access level, project function, manager tier, listed between Executive and Project Manager.
-- What it reads and does, and where each comes from:
--   * every project's money position (gross margin included): actor_money_scoped (2751) limits only the project_manager and
--     deputy_project_manager job roles, so this role reads every project's money as the other manager roles do; unchanged here.
--   * every project's procurement: the procurement read policies already admit the Project Manager level; unchanged here.
--   * activates a Draft budget version someone else drafted: activate_budget_version (0579) admits the Project Manager level and
--     refuses the drafter and every recorded editor (separation of duties); unchanged here. The screen offers it to this role (policy.ts).
--   * no finance module or company-wide finance: the finance reads admit Admin, Executive and Finance only; unchanged here.
--   * NEW, below: no overheads. A procurement or expense claim tied to no project, and every row recorded against one, is not
--     read by this role unless they raised it themselves. Other roles read exactly what they read before.
-- Rollback: rollback/2841_operational_manager_role_down.sql

-- mut:opm_role — delete the next row and supabase/tests/2841_operational_manager_role.test.sql AC-OPM-001 goes red.
insert into public.built_in_roles (key, base_level, tier, function_key, sort_order, name_en, name_id) values
('operational_manager','Project Manager','manager','project',25,'Operational Manager','Manajer Operasional');

insert into public.built_in_role_capabilities (role_key, capability) values
('operational_manager','sees_prices'),
('operational_manager','billing_steps_view');

-- mut:opm_overhead — the policies below. The role test reads the signed-in person's own job role (actor_built_in_role, never a
-- view-as role), answered once per query. A child row is kept when its procurement is one the person can read, so the parent rule
-- above decides it.
create policy opm_no_overhead on public.procurements as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurements.project_id is not null or procurements.requested_by_id = (select auth.uid()));
create policy opm_no_overhead on public.expense_claims as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or expense_claims.project_id is not null or expense_claims.claimant_id = (select auth.uid()));
create policy opm_no_overhead on public.tasks as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or ((tasks.procurement_id is null or exists (select 1 from public.procurements p where p.id = tasks.procurement_id))
             and (tasks.expense_claim_id is null or exists (select 1 from public.expense_claims c where c.id = tasks.expense_claim_id))));
create policy opm_no_overhead on public.equipment_plan_lines as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or equipment_plan_lines.procurement_id is null or exists (select 1 from public.procurements p where p.id = equipment_plan_lines.procurement_id));
create policy opm_no_overhead on public.erp_capture_invoice_assignments as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or erp_capture_invoice_assignments.procurement_id is null or exists (select 1 from public.procurements p where p.id = erp_capture_invoice_assignments.procurement_id));
create policy opm_no_overhead on public.erp_journal_line_links as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or erp_journal_line_links.procurement_id is null or exists (select 1 from public.procurements p where p.id = erp_journal_line_links.procurement_id));
create policy opm_no_overhead on public.erp_purchase_captures as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or erp_purchase_captures.procurement_id is null or exists (select 1 from public.procurements p where p.id = erp_purchase_captures.procurement_id));
create policy opm_no_overhead on public.payments as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or payments.procurement_id is null or exists (select 1 from public.procurements p where p.id = payments.procurement_id));
create policy opm_no_overhead on public.po_variations as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or po_variations.procurement_id is null or exists (select 1 from public.procurements p where p.id = po_variations.procurement_id));
create policy opm_no_overhead on public.procurement_documents as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_documents.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_documents.procurement_id));
create policy opm_no_overhead on public.procurement_erp_links as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_erp_links.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_erp_links.procurement_id));
create policy opm_no_overhead on public.procurement_invoices as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_invoices.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_invoices.procurement_id));
create policy opm_no_overhead on public.procurement_items as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_items.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_items.procurement_id));
create policy opm_no_overhead on public.procurement_quotations as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_quotations.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_quotations.procurement_id));
create policy opm_no_overhead on public.procurement_receipts as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_receipts.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_receipts.procurement_id));
create policy opm_no_overhead on public.procurement_status_events as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or procurement_status_events.procurement_id is null or exists (select 1 from public.procurements p where p.id = procurement_status_events.procurement_id));
create policy opm_no_overhead on public.purchase_history_imports as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or purchase_history_imports.procurement_id is null or exists (select 1 from public.procurements p where p.id = purchase_history_imports.procurement_id));
create policy opm_no_overhead on public.purchase_order_revisions as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or purchase_order_revisions.procurement_id is null or exists (select 1 from public.procurements p where p.id = purchase_order_revisions.procurement_id));
create policy opm_no_overhead on public.purchase_orders as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or purchase_orders.procurement_id is null or exists (select 1 from public.procurements p where p.id = purchase_orders.procurement_id));
create policy opm_no_overhead on public.purchase_requests as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or purchase_requests.procurement_id is null or exists (select 1 from public.procurements p where p.id = purchase_requests.procurement_id));
create policy opm_no_overhead on public.rfqs as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or rfqs.procurement_id is null or exists (select 1 from public.procurements p where p.id = rfqs.procurement_id));
create policy opm_no_overhead on public.stock_documents as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or stock_documents.procurement_id is null or exists (select 1 from public.procurements p where p.id = stock_documents.procurement_id));
create policy opm_no_overhead on public.subcontract_certificates as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or subcontract_certificates.procurement_id is null or exists (select 1 from public.procurements p where p.id = subcontract_certificates.procurement_id));
create policy opm_no_overhead on public.vendor_withholding_slip_bills as restrictive for select to authenticated
  using ((select public.actor_built_in_role()) is distinct from 'operational_manager'
         or vendor_withholding_slip_bills.procurement_id is null or exists (select 1 from public.procurements p where p.id = vendor_withholding_slip_bills.procurement_id));
