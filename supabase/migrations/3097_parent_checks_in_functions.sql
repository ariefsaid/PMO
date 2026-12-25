-- One read asks "which parent records may I see" once, and only when the role does not already answer the rule (#3757).
-- A read rule of the form "this role, or the parent record is visible" had the parent check written inside the rule. The database
-- planned that check for every read, with all the rules of the parent and of its parents, also when the role already answered the
-- rule. Planning one read of a purchase and its records took 119 MB. It takes 8 MB with the checks in functions.
-- Each function returns the keys that the same check accepts, and runs as the caller (security invoker), so the same row rules apply
-- inside. plpgsql keeps the database from writing the check back into the rule. A function that answers for one row would be planned as
-- cheaply, but it runs again for every row: a list of 165 rows went from 6 ms to 389 ms. Who sees which row does not change:
-- 3097_parent_checks_in_functions.test.sql. Rollback: rollback/3097_parent_checks_in_functions_down.sql.

create function public.rule_sees_procurement_invoices() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.procurement_invoices z; end $$;
create function public.rule_sees_stock_documents() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.stock_documents z; end $$;
create function public.rule_sees_crew_tool_reports() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.crew_tool_reports z; end $$;
create function public.rule_sees_tasks() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.tasks z; end $$;
create function public.rule_sees_stock_document_lines() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.stock_document_lines z; end $$;
create function public.rule_sees_dsr_stock_postings() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.dsr_stock_postings z; end $$;
create function public.rule_sees_procurements() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.procurements z; end $$;
create function public.rule_sees_expense_claims() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.expense_claims z; end $$;
create function public.rule_sees_incident_reports() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.incident_reports z; end $$;
create function public.rule_sees_material_requests() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.material_requests z; end $$;
create function public.rule_sees_opening_balances() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.opening_balances z; end $$;
create function public.rule_sees_stock_document_lines_line() returns table(o_document_id uuid, o_item_id uuid, o_id uuid) language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.document_id, z.item_id, z.id FROM public.stock_document_lines z; end $$;
create function public.rule_sees_payments() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.payments z; end $$;
create function public.rule_project_or_own_procurements() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT p.id FROM public.procurements p WHERE ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))); end $$;
create function public.rule_sees_po_variations() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.po_variations z; end $$;
create function public.rule_sees_procurement_items() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.procurement_items z; end $$;
create function public.rule_own_procurements() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT p.id FROM public.procurements p WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_rental_procurements() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT p.id FROM (public.procurements p JOIN public.purchase_types t ON (((t.id = p.purchase_type_id) AND (t.org_id = p.org_id)))) WHERE (t.is_rental); end $$;
create function public.rule_sees_procurement_quotations() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.procurement_quotations z; end $$;
create function public.rule_own_procurement_quotations() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT q.id FROM (public.procurement_quotations q JOIN public.procurements p ON ((p.id = q.procurement_id))) WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_project_or_own_procurement_quotations() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.procurement_quotations r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))); end $$;
create function public.rule_sees_procurement_receipts() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.procurement_receipts z; end $$;
create function public.rule_own_procurement_receipts() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.procurement_receipts r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_own_procurements_masked() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT p.id FROM public.procurements_masked p WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_rental_purchase_types() returns table(o_org_id uuid, o_id uuid) language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT t.org_id, t.id FROM public.purchase_types t WHERE (t.is_rental); end $$;
create function public.rule_sees_progress_claims() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT c.id FROM public.progress_claims c; end $$;
create function public.rule_sees_purchase_orders() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.purchase_orders z; end $$;
create function public.rule_own_purchase_orders() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.purchase_orders r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_project_or_own_purchase_orders() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.purchase_orders r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))); end $$;
create function public.rule_sees_purchase_requests() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.purchase_requests z; end $$;
create function public.rule_own_purchase_requests_masked() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.purchase_requests_masked r JOIN public.procurements_masked p ON ((p.id = r.procurement_id))) WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_project_or_own_purchase_requests() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.purchase_requests r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))); end $$;
create function public.rule_sees_rfqs() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.rfqs z; end $$;
create function public.rule_own_rfqs() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.rfqs r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE (p.requested_by_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_project_or_own_rfqs() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT r.id FROM (public.rfqs r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))); end $$;
create function public.rule_receives_stock_transfers() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT t.id FROM public.stock_transfers t WHERE (t.to_user_id = ( SELECT auth.uid() AS uid)); end $$;
create function public.rule_sees_stock_transfers() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.stock_transfers z; end $$;
create function public.rule_sees_subcontract_acceptances() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.subcontract_acceptances z; end $$;
create function public.rule_sees_subcontract_certificates() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.subcontract_certificates z; end $$;
create function public.rule_sees_third_party_inspections() returns setof uuid language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return query SELECT z.id FROM public.third_party_inspections z; end $$;

revoke all on function
  public.rule_sees_procurement_invoices(),
  public.rule_sees_stock_documents(),
  public.rule_sees_crew_tool_reports(),
  public.rule_sees_tasks(),
  public.rule_sees_stock_document_lines(),
  public.rule_sees_dsr_stock_postings(),
  public.rule_sees_procurements(),
  public.rule_sees_expense_claims(),
  public.rule_sees_incident_reports(),
  public.rule_sees_material_requests(),
  public.rule_sees_opening_balances(),
  public.rule_sees_stock_document_lines_line(),
  public.rule_sees_payments(),
  public.rule_project_or_own_procurements(),
  public.rule_sees_po_variations(),
  public.rule_sees_procurement_items(),
  public.rule_own_procurements(),
  public.rule_rental_procurements(),
  public.rule_sees_procurement_quotations(),
  public.rule_own_procurement_quotations(),
  public.rule_project_or_own_procurement_quotations(),
  public.rule_sees_procurement_receipts(),
  public.rule_own_procurement_receipts(),
  public.rule_own_procurements_masked(),
  public.rule_rental_purchase_types(),
  public.rule_sees_progress_claims(),
  public.rule_sees_purchase_orders(),
  public.rule_own_purchase_orders(),
  public.rule_project_or_own_purchase_orders(),
  public.rule_sees_purchase_requests(),
  public.rule_own_purchase_requests_masked(),
  public.rule_project_or_own_purchase_requests(),
  public.rule_sees_rfqs(),
  public.rule_own_rfqs(),
  public.rule_project_or_own_rfqs(),
  public.rule_receives_stock_transfers(),
  public.rule_sees_stock_transfers(),
  public.rule_sees_subcontract_acceptances(),
  public.rule_sees_subcontract_certificates(),
  public.rule_sees_third_party_inspections()
  from public, anon;
grant execute on function
  public.rule_sees_procurement_invoices(),
  public.rule_sees_stock_documents(),
  public.rule_sees_crew_tool_reports(),
  public.rule_sees_tasks(),
  public.rule_sees_stock_document_lines(),
  public.rule_sees_dsr_stock_postings(),
  public.rule_sees_procurements(),
  public.rule_sees_expense_claims(),
  public.rule_sees_incident_reports(),
  public.rule_sees_material_requests(),
  public.rule_sees_opening_balances(),
  public.rule_sees_stock_document_lines_line(),
  public.rule_sees_payments(),
  public.rule_project_or_own_procurements(),
  public.rule_sees_po_variations(),
  public.rule_sees_procurement_items(),
  public.rule_own_procurements(),
  public.rule_rental_procurements(),
  public.rule_sees_procurement_quotations(),
  public.rule_own_procurement_quotations(),
  public.rule_project_or_own_procurement_quotations(),
  public.rule_sees_procurement_receipts(),
  public.rule_own_procurement_receipts(),
  public.rule_own_procurements_masked(),
  public.rule_rental_purchase_types(),
  public.rule_sees_progress_claims(),
  public.rule_sees_purchase_orders(),
  public.rule_own_purchase_orders(),
  public.rule_project_or_own_purchase_orders(),
  public.rule_sees_purchase_requests(),
  public.rule_own_purchase_requests_masked(),
  public.rule_project_or_own_purchase_requests(),
  public.rule_sees_rfqs(),
  public.rule_own_rfqs(),
  public.rule_project_or_own_rfqs(),
  public.rule_receives_stock_transfers(),
  public.rule_sees_stock_transfers(),
  public.rule_sees_subcontract_acceptances(),
  public.rule_sees_subcontract_certificates(),
  public.rule_sees_third_party_inspections()
  to authenticated, service_role;

alter policy opm_no_overhead on public.bill_match_exceptions using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (invoice_id in (select public.rule_sees_procurement_invoices())))));
alter policy opm_no_overhead on public.client_requisition_pickups using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (stock_document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.crew_tool_report_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((report_id IS NULL) OR (report_id in (select public.rule_sees_crew_tool_reports())))));
alter policy opm_no_overhead on public.crew_tool_reports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks())))));
alter policy opm_no_overhead on public.dsr_stock_posting_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((issue_line_id IS NULL) OR (issue_line_id in (select public.rule_sees_stock_document_lines()))) AND ((posting_id IS NULL) OR (posting_id in (select public.rule_sees_dsr_stock_postings()))))));
alter policy opm_no_overhead on public.dsr_stock_postings using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((issue_document_id IS NULL) OR (issue_document_id in (select public.rule_sees_stock_documents()))) AND ((reversal_document_id IS NULL) OR (reversal_document_id in (select public.rule_sees_stock_documents()))))));
alter policy opm_no_overhead on public.equipment_plan_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.erp_capture_invoice_assignments using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.erp_journal_line_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.erp_purchase_captures using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.expense_advance_returns using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((advance_id IS NULL) OR (advance_id in (select public.rule_sees_expense_claims())))));
alter policy opm_no_overhead on public.expense_claim_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (claim_id in (select public.rule_sees_expense_claims())))));
alter policy opm_no_overhead on public.expense_claim_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (claim_id in (select public.rule_sees_expense_claims())))));
alter policy opm_no_overhead on public.expense_posting_erp_mirror using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (claim_id in (select public.rule_sees_expense_claims())))));
alter policy opm_no_overhead on public.hourly_rental_checks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (invoice_id in (select public.rule_sees_procurement_invoices())))));
alter policy opm_no_overhead on public.incident_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((incident_id IS NULL) OR (incident_id in (select public.rule_sees_incident_reports())))));
alter policy opm_no_overhead on public.incident_reports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks())))));
alter policy opm_no_overhead on public.incident_tasks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks())))));
alter policy opm_no_overhead on public.material_request_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (request_id in (select public.rule_sees_material_requests())))));
alter policy opm_no_overhead on public.material_request_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (request_id in (select public.rule_sees_material_requests())))));
alter policy opm_no_overhead on public.material_request_steps using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (request_id in (select public.rule_sees_material_requests())))));
alter policy opm_no_overhead on public.material_request_usage_alerts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (request_id in (select public.rule_sees_material_requests())))));
alter policy opm_no_overhead on public.material_requests using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_document_id IS NULL) OR (transfer_document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.odoo_stock_cost_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (stock_document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.opening_balance_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((opening_id IS NULL) OR (opening_id in (select public.rule_sees_opening_balances())))));
alter policy opm_no_overhead on public.opening_balances using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (stock_document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.owner_material_movement_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (stock_line_id IS NULL) OR (item_id IS NULL) OR ((document_id, item_id, stock_line_id) in (select * from public.rule_sees_stock_document_lines_line())))));
alter policy opm_no_overhead on public.payment_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((payment_id IS NULL) OR (payment_id in (select public.rule_sees_payments())))));
alter policy opm_no_overhead on public.payments using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy payments_pa_project_only on public.payments using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.po_variation_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((variation_id IS NULL) OR (variation_id in (select public.rule_sees_po_variations())))));
alter policy opm_no_overhead on public.po_variations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.procurement_bill_match_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((item_id IS NULL) OR (item_id in (select public.rule_sees_procurement_items())))));
alter policy opm_no_overhead on public.procurement_bill_matches using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (invoice_id in (select public.rule_sees_procurement_invoices())))));
alter policy opm_no_overhead on public.procurement_documents using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_documents_engineer_read_scope on public.procurement_documents using ((( SELECT public.is_active_member() AS is_active_member) AND ((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (((record_kind IS NULL) OR (record_kind = ANY (ARRAY['purchase_request'::text, 'rfq'::text, 'quotation'::text, 'purchase_order'::text, 'goods_receipt'::text]))) AND (( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements())))))));
alter policy procurement_documents_pa_project_only on public.procurement_documents using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.procurement_erp_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.procurement_invoice_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (invoice_id in (select public.rule_sees_procurement_invoices())))));
alter policy opm_no_overhead on public.procurement_invoice_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (invoice_id in (select public.rule_sees_procurement_invoices())))));
alter policy opm_no_overhead on public.procurement_invoices using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_invoices_engineer_read_scope on public.procurement_invoices using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'buyer'::text) OR ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role) OR ((( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'equipment_officer'::text) AND (procurement_id in (select public.rule_rental_procurements())))));
alter policy procurement_invoices_pa_project_only on public.procurement_invoices using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.procurement_items using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_items_engineer_read_scope on public.procurement_items using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements()))));
alter policy procurement_items_pa_project_only on public.procurement_items using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.procurement_quotation_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((quotation_id IS NULL) OR (quotation_id in (select public.rule_sees_procurement_quotations())))));
alter policy procurement_quotation_files_engineer_read_scope on public.procurement_quotation_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (quotation_id in (select public.rule_own_procurement_quotations()))));
alter policy procurement_quotation_files_pa_project_only on public.procurement_quotation_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (quotation_id in (select public.rule_project_or_own_procurement_quotations()))));
alter policy opm_no_overhead on public.procurement_quotations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_quotations_engineer_read_scope on public.procurement_quotations using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements()))));
alter policy procurement_quotations_pa_project_only on public.procurement_quotations using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.procurement_receipt_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((receipt_id IS NULL) OR (receipt_id in (select public.rule_sees_procurement_receipts())))));
alter policy procurement_receipt_files_engineer_read_scope on public.procurement_receipt_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (receipt_id in (select public.rule_own_procurement_receipts()))));
alter policy opm_no_overhead on public.procurement_receipt_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((item_id IS NULL) OR (item_id in (select public.rule_sees_procurement_items()))) AND ((receipt_id IS NULL) OR (receipt_id in (select public.rule_sees_procurement_receipts()))))));
alter policy opm_no_overhead on public.procurement_receipts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_receipts_engineer_read_scope on public.procurement_receipts using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements_masked()))));
alter policy procurement_receipts_pa_project_only on public.procurement_receipts using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.procurement_status_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy procurement_status_events_engineer_read_scope on public.procurement_status_events using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements_masked()))));
alter policy procurement_status_events_pa_project_only on public.procurement_status_events using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy procurements_engineer_read_scope on public.procurements using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR ((( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'equipment_officer'::text) AND ((org_id, purchase_type_id) in (select * from public.rule_rental_purchase_types()))) OR (requested_by_id = ( SELECT auth.uid() AS uid))));
alter policy progress_claim_evidence_money_scope on public.progress_claim_evidence using ((( SELECT public.money_read_is_internal() AS money_read_is_internal) OR (claim_id in (select public.rule_sees_progress_claims()))));
alter policy progress_claim_lines_money_scope on public.progress_claim_lines using ((( SELECT public.money_read_is_internal() AS money_read_is_internal) OR (claim_id in (select public.rule_sees_progress_claims()))));
alter policy opm_no_overhead on public.purchase_history_imports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.purchase_order_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_order_id IS NULL) OR (purchase_order_id in (select public.rule_sees_purchase_orders())))));
alter policy purchase_order_files_engineer_read_scope on public.purchase_order_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (purchase_order_id in (select public.rule_own_purchase_orders()))));
alter policy purchase_order_files_pa_project_only on public.purchase_order_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (purchase_order_id in (select public.rule_project_or_own_purchase_orders()))));
alter policy opm_no_overhead on public.purchase_order_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((po_id IS NULL) OR (po_id in (select public.rule_sees_purchase_orders())))));
alter policy opm_no_overhead on public.purchase_order_revisions using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.purchase_orders using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy purchase_orders_engineer_read_scope on public.purchase_orders using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements()))));
alter policy purchase_orders_pa_project_only on public.purchase_orders using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.purchase_request_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_request_id IS NULL) OR (purchase_request_id in (select public.rule_sees_purchase_requests())))));
alter policy purchase_request_files_engineer_read_scope on public.purchase_request_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (purchase_request_id in (select public.rule_own_purchase_requests_masked()))));
alter policy purchase_request_files_pa_project_only on public.purchase_request_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (purchase_request_id in (select public.rule_project_or_own_purchase_requests()))));
alter policy opm_no_overhead on public.purchase_requests using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy purchase_requests_engineer_read_scope on public.purchase_requests using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements()))));
alter policy purchase_requests_pa_project_only on public.purchase_requests using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.rfq_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((rfq_id IS NULL) OR (rfq_id in (select public.rule_sees_rfqs())))));
alter policy rfq_files_engineer_read_scope on public.rfq_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (rfq_id in (select public.rule_own_rfqs()))));
alter policy rfq_files_pa_project_only on public.rfq_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (rfq_id in (select public.rule_project_or_own_rfqs()))));
alter policy opm_no_overhead on public.rfqs using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy rfqs_engineer_read_scope on public.rfqs using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (procurement_id in (select public.rule_own_procurements()))));
alter policy rfqs_pa_project_only on public.rfqs using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (procurement_id in (select public.rule_project_or_own_procurements()))));
alter policy opm_no_overhead on public.safety_officer_entries using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((incident_id IS NULL) OR (incident_id in (select public.rule_sees_incident_reports())))));
alter policy opm_no_overhead on public.stock_document_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.stock_document_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.stock_documents using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.stock_erp_mirror using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (stock_document_id in (select public.rule_sees_stock_documents())))));
alter policy light_account_scope_select on public.stock_handover_confirmations using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (transfer_id in (select public.rule_receives_stock_transfers()))));
alter policy opm_no_overhead on public.stock_handover_confirmations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (transfer_id in (select public.rule_sees_stock_transfers())))));
alter policy opm_no_overhead on public.stock_issue_cost_purchases using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_id IS NULL) OR (purchase_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.stock_reservation_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (request_id in (select public.rule_sees_material_requests())))));
alter policy light_account_scope_select on public.stock_transfer_lines using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (transfer_id in (select public.rule_receives_stock_transfers()))));
alter policy opm_no_overhead on public.stock_transfer_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (transfer_id in (select public.rule_sees_stock_transfers())))));
alter policy light_account_scope_select on public.stock_transfer_site_counts using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (transfer_id in (select public.rule_receives_stock_transfers()))));
alter policy opm_no_overhead on public.stock_transfer_site_counts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (transfer_id in (select public.rule_sees_stock_transfers())))));
alter policy opm_no_overhead on public.stock_transfers using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((send_document_id IS NULL) OR (send_document_id in (select public.rule_sees_stock_documents())))));
alter policy opm_no_overhead on public.subcontract_acceptance_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((acceptance_id IS NULL) OR (acceptance_id in (select public.rule_sees_subcontract_acceptances())))));
alter policy opm_no_overhead on public.subcontract_acceptances using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((po_id IS NULL) OR (po_id in (select public.rule_sees_purchase_orders())))));
alter policy opm_no_overhead on public.subcontract_backcharges using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claimed_by_certificate_id IS NULL) OR (claimed_by_certificate_id in (select public.rule_sees_subcontract_certificates())))));
alter policy opm_no_overhead on public.subcontract_certificate_backcharges using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (certificate_id in (select public.rule_sees_subcontract_certificates())))));
alter policy opm_no_overhead on public.subcontract_certificate_claims using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (certificate_id in (select public.rule_sees_subcontract_certificates())))));
alter policy opm_no_overhead on public.subcontract_certificate_deselections using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (certificate_id in (select public.rule_sees_subcontract_certificates())))));
alter policy opm_no_overhead on public.subcontract_certificate_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (certificate_id in (select public.rule_sees_subcontract_certificates())))));
alter policy opm_no_overhead on public.subcontract_certificates using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.task_dependencies using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((depends_on_id IS NULL) OR (depends_on_id in (select public.rule_sees_tasks()))) AND ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks()))))));
alter policy opm_no_overhead on public.task_groups using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.task_proofs using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks())))));
alter policy opm_no_overhead on public.task_reminders using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (task_id in (select public.rule_sees_tasks())))));
alter policy opm_no_overhead on public.tasks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((expense_claim_id IS NULL) OR (expense_claim_id in (select public.rule_sees_expense_claims()))) AND ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements()))))));
alter policy opm_no_overhead on public.third_party_inspection_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((inspection_id IS NULL) OR (inspection_id in (select public.rule_sees_third_party_inspections())))));
alter policy opm_no_overhead on public.third_party_inspections using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
alter policy opm_no_overhead on public.vendor_withholding_slip_bills using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (procurement_id in (select public.rule_sees_procurements())))));
