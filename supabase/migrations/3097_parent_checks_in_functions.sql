-- One parent check per access rule is worked out only when the rule needs it (#3757).
-- A read rule of the form "this role, or the parent record is visible" had the parent check written inside the rule. The database
-- planned that check for every read, with all the rules of the parent and of its parents, also when the role already answered the
-- rule. Planning one read of a purchase and its records took 119 MB. It takes 8 MB with the checks in functions.
-- Each function holds the same check, word for word, and runs as the caller (security invoker), so the same row rules apply inside.
-- plpgsql keeps the database from writing the check back into the rule. Who sees which row does not change:
-- 3097_parent_checks_in_functions.test.sql. Rollback: rollback/3097_parent_checks_in_functions_down.sql.

create function public.rule_sees_procurement_invoices(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurement_invoices z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_stock_documents(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.stock_documents z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_crew_tool_reports(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.crew_tool_reports z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_tasks(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.tasks z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_stock_document_lines(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.stock_document_lines z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_dsr_stock_postings(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.dsr_stock_postings z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_procurements(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurements z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_expense_claims(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.expense_claims z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_incident_reports(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.incident_reports z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_material_requests(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.material_requests z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_opening_balances(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.opening_balances z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_stock_document_lines_line(p_document_id uuid, p_item_id uuid, p_stock_line_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.stock_document_lines z WHERE ((z.document_id = p_document_id) AND (z.id = p_stock_line_id) AND (z.item_id = p_item_id))); end $$;
create function public.rule_sees_payments(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.payments z WHERE (z.id = p_id)); end $$;
create function public.rule_project_or_own_procurements(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurements p WHERE ((p.id = p_id) AND ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))))); end $$;
create function public.rule_sees_po_variations(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.po_variations z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_procurement_items(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurement_items z WHERE (z.id = p_id)); end $$;
create function public.rule_own_procurements(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurements p WHERE ((p.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_rental_procurements(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.procurements p JOIN public.purchase_types t ON (((t.id = p.purchase_type_id) AND (t.org_id = p.org_id)))) WHERE ((p.id = p_id) AND t.is_rental)); end $$;
create function public.rule_sees_procurement_quotations(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurement_quotations z WHERE (z.id = p_id)); end $$;
create function public.rule_own_procurement_quotations(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.procurement_quotations q JOIN public.procurements p ON ((p.id = q.procurement_id))) WHERE ((q.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_project_or_own_procurement_quotations(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.procurement_quotations r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))))); end $$;
create function public.rule_sees_procurement_receipts(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurement_receipts z WHERE (z.id = p_id)); end $$;
create function public.rule_own_procurement_receipts(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.procurement_receipts r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_own_procurements_masked(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.procurements_masked p WHERE ((p.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_rental_purchase_types(p_org_id uuid, p_purchase_type_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.purchase_types t WHERE ((t.id = p_purchase_type_id) AND (t.org_id = p_org_id) AND t.is_rental)); end $$;
create function public.rule_sees_progress_claims(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.progress_claims c WHERE (c.id = p_id)); end $$;
create function public.rule_sees_purchase_orders(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.purchase_orders z WHERE (z.id = p_id)); end $$;
create function public.rule_own_purchase_orders(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.purchase_orders r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_project_or_own_purchase_orders(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.purchase_orders r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))))); end $$;
create function public.rule_sees_purchase_requests(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.purchase_requests z WHERE (z.id = p_id)); end $$;
create function public.rule_own_purchase_requests_masked(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.purchase_requests_masked r JOIN public.procurements_masked p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_project_or_own_purchase_requests(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.purchase_requests r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))))); end $$;
create function public.rule_sees_rfqs(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.rfqs z WHERE (z.id = p_id)); end $$;
create function public.rule_own_rfqs(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.rfqs r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND (p.requested_by_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_project_or_own_rfqs(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM (public.rfqs r JOIN public.procurements p ON ((p.id = r.procurement_id))) WHERE ((r.id = p_id) AND ((p.project_id IS NOT NULL) OR (p.requested_by_id = ( SELECT auth.uid() AS uid))))); end $$;
create function public.rule_receives_stock_transfers(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.stock_transfers t WHERE ((t.id = p_id) AND (t.to_user_id = ( SELECT auth.uid() AS uid)))); end $$;
create function public.rule_sees_stock_transfers(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.stock_transfers z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_subcontract_acceptances(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.subcontract_acceptances z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_subcontract_certificates(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.subcontract_certificates z WHERE (z.id = p_id)); end $$;
create function public.rule_sees_third_party_inspections(p_id uuid) returns boolean language plpgsql stable security invoker set search_path = public, pg_temp as $$
begin return EXISTS ( SELECT 1 FROM public.third_party_inspections z WHERE (z.id = p_id)); end $$;

revoke all on function
  public.rule_sees_procurement_invoices(uuid),
  public.rule_sees_stock_documents(uuid),
  public.rule_sees_crew_tool_reports(uuid),
  public.rule_sees_tasks(uuid),
  public.rule_sees_stock_document_lines(uuid),
  public.rule_sees_dsr_stock_postings(uuid),
  public.rule_sees_procurements(uuid),
  public.rule_sees_expense_claims(uuid),
  public.rule_sees_incident_reports(uuid),
  public.rule_sees_material_requests(uuid),
  public.rule_sees_opening_balances(uuid),
  public.rule_sees_stock_document_lines_line(uuid, uuid, uuid),
  public.rule_sees_payments(uuid),
  public.rule_project_or_own_procurements(uuid),
  public.rule_sees_po_variations(uuid),
  public.rule_sees_procurement_items(uuid),
  public.rule_own_procurements(uuid),
  public.rule_rental_procurements(uuid),
  public.rule_sees_procurement_quotations(uuid),
  public.rule_own_procurement_quotations(uuid),
  public.rule_project_or_own_procurement_quotations(uuid),
  public.rule_sees_procurement_receipts(uuid),
  public.rule_own_procurement_receipts(uuid),
  public.rule_own_procurements_masked(uuid),
  public.rule_rental_purchase_types(uuid, uuid),
  public.rule_sees_progress_claims(uuid),
  public.rule_sees_purchase_orders(uuid),
  public.rule_own_purchase_orders(uuid),
  public.rule_project_or_own_purchase_orders(uuid),
  public.rule_sees_purchase_requests(uuid),
  public.rule_own_purchase_requests_masked(uuid),
  public.rule_project_or_own_purchase_requests(uuid),
  public.rule_sees_rfqs(uuid),
  public.rule_own_rfqs(uuid),
  public.rule_project_or_own_rfqs(uuid),
  public.rule_receives_stock_transfers(uuid),
  public.rule_sees_stock_transfers(uuid),
  public.rule_sees_subcontract_acceptances(uuid),
  public.rule_sees_subcontract_certificates(uuid),
  public.rule_sees_third_party_inspections(uuid)
  from public, anon;
grant execute on function
  public.rule_sees_procurement_invoices(uuid),
  public.rule_sees_stock_documents(uuid),
  public.rule_sees_crew_tool_reports(uuid),
  public.rule_sees_tasks(uuid),
  public.rule_sees_stock_document_lines(uuid),
  public.rule_sees_dsr_stock_postings(uuid),
  public.rule_sees_procurements(uuid),
  public.rule_sees_expense_claims(uuid),
  public.rule_sees_incident_reports(uuid),
  public.rule_sees_material_requests(uuid),
  public.rule_sees_opening_balances(uuid),
  public.rule_sees_stock_document_lines_line(uuid, uuid, uuid),
  public.rule_sees_payments(uuid),
  public.rule_project_or_own_procurements(uuid),
  public.rule_sees_po_variations(uuid),
  public.rule_sees_procurement_items(uuid),
  public.rule_own_procurements(uuid),
  public.rule_rental_procurements(uuid),
  public.rule_sees_procurement_quotations(uuid),
  public.rule_own_procurement_quotations(uuid),
  public.rule_project_or_own_procurement_quotations(uuid),
  public.rule_sees_procurement_receipts(uuid),
  public.rule_own_procurement_receipts(uuid),
  public.rule_own_procurements_masked(uuid),
  public.rule_rental_purchase_types(uuid, uuid),
  public.rule_sees_progress_claims(uuid),
  public.rule_sees_purchase_orders(uuid),
  public.rule_own_purchase_orders(uuid),
  public.rule_project_or_own_purchase_orders(uuid),
  public.rule_sees_purchase_requests(uuid),
  public.rule_own_purchase_requests_masked(uuid),
  public.rule_project_or_own_purchase_requests(uuid),
  public.rule_sees_rfqs(uuid),
  public.rule_own_rfqs(uuid),
  public.rule_project_or_own_rfqs(uuid),
  public.rule_receives_stock_transfers(uuid),
  public.rule_sees_stock_transfers(uuid),
  public.rule_sees_subcontract_acceptances(uuid),
  public.rule_sees_subcontract_certificates(uuid),
  public.rule_sees_third_party_inspections(uuid)
  to authenticated, service_role;

alter policy opm_no_overhead on public.bill_match_exceptions using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (public.rule_sees_procurement_invoices(invoice_id)))));
alter policy opm_no_overhead on public.client_requisition_pickups using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (public.rule_sees_stock_documents(stock_document_id)))));
alter policy opm_no_overhead on public.crew_tool_report_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((report_id IS NULL) OR (public.rule_sees_crew_tool_reports(report_id)))));
alter policy opm_no_overhead on public.crew_tool_reports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (public.rule_sees_tasks(task_id)))));
alter policy opm_no_overhead on public.dsr_stock_posting_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((issue_line_id IS NULL) OR (public.rule_sees_stock_document_lines(issue_line_id))) AND ((posting_id IS NULL) OR (public.rule_sees_dsr_stock_postings(posting_id))))));
alter policy opm_no_overhead on public.dsr_stock_postings using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((issue_document_id IS NULL) OR (public.rule_sees_stock_documents(issue_document_id))) AND ((reversal_document_id IS NULL) OR (public.rule_sees_stock_documents(reversal_document_id))))));
alter policy opm_no_overhead on public.equipment_plan_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.erp_capture_invoice_assignments using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.erp_journal_line_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.erp_purchase_captures using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.expense_advance_returns using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((advance_id IS NULL) OR (public.rule_sees_expense_claims(advance_id)))));
alter policy opm_no_overhead on public.expense_claim_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (public.rule_sees_expense_claims(claim_id)))));
alter policy opm_no_overhead on public.expense_claim_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (public.rule_sees_expense_claims(claim_id)))));
alter policy opm_no_overhead on public.expense_posting_erp_mirror using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claim_id IS NULL) OR (public.rule_sees_expense_claims(claim_id)))));
alter policy opm_no_overhead on public.hourly_rental_checks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (public.rule_sees_procurement_invoices(invoice_id)))));
alter policy opm_no_overhead on public.incident_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((incident_id IS NULL) OR (public.rule_sees_incident_reports(incident_id)))));
alter policy opm_no_overhead on public.incident_reports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (public.rule_sees_tasks(task_id)))));
alter policy opm_no_overhead on public.incident_tasks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (public.rule_sees_tasks(task_id)))));
alter policy opm_no_overhead on public.material_request_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (public.rule_sees_material_requests(request_id)))));
alter policy opm_no_overhead on public.material_request_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (public.rule_sees_material_requests(request_id)))));
alter policy opm_no_overhead on public.material_request_steps using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (public.rule_sees_material_requests(request_id)))));
alter policy opm_no_overhead on public.material_request_usage_alerts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (public.rule_sees_material_requests(request_id)))));
alter policy opm_no_overhead on public.material_requests using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_document_id IS NULL) OR (public.rule_sees_stock_documents(transfer_document_id)))));
alter policy opm_no_overhead on public.odoo_stock_cost_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (public.rule_sees_stock_documents(stock_document_id)))));
alter policy opm_no_overhead on public.opening_balance_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((opening_id IS NULL) OR (public.rule_sees_opening_balances(opening_id)))));
alter policy opm_no_overhead on public.opening_balances using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (public.rule_sees_stock_documents(stock_document_id)))));
alter policy opm_no_overhead on public.owner_material_movement_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (stock_line_id IS NULL) OR (item_id IS NULL) OR (public.rule_sees_stock_document_lines_line(document_id, item_id, stock_line_id)))));
alter policy opm_no_overhead on public.payment_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((payment_id IS NULL) OR (public.rule_sees_payments(payment_id)))));
alter policy opm_no_overhead on public.payments using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy payments_pa_project_only on public.payments using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.po_variation_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((variation_id IS NULL) OR (public.rule_sees_po_variations(variation_id)))));
alter policy opm_no_overhead on public.po_variations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.procurement_bill_match_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((item_id IS NULL) OR (public.rule_sees_procurement_items(item_id)))));
alter policy opm_no_overhead on public.procurement_bill_matches using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (public.rule_sees_procurement_invoices(invoice_id)))));
alter policy opm_no_overhead on public.procurement_documents using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_documents_engineer_read_scope on public.procurement_documents using ((( SELECT public.is_active_member() AS is_active_member) AND ((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (((record_kind IS NULL) OR (record_kind = ANY (ARRAY['purchase_request'::text, 'rfq'::text, 'quotation'::text, 'purchase_order'::text, 'goods_receipt'::text]))) AND (( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id)))))));
alter policy procurement_documents_pa_project_only on public.procurement_documents using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.procurement_erp_links using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.procurement_invoice_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (public.rule_sees_procurement_invoices(invoice_id)))));
alter policy opm_no_overhead on public.procurement_invoice_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((invoice_id IS NULL) OR (public.rule_sees_procurement_invoices(invoice_id)))));
alter policy opm_no_overhead on public.procurement_invoices using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_invoices_engineer_read_scope on public.procurement_invoices using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'buyer'::text) OR ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role) OR ((( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'equipment_officer'::text) AND (public.rule_rental_procurements(procurement_id)))));
alter policy procurement_invoices_pa_project_only on public.procurement_invoices using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.procurement_items using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_items_engineer_read_scope on public.procurement_items using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id))));
alter policy procurement_items_pa_project_only on public.procurement_items using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.procurement_quotation_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((quotation_id IS NULL) OR (public.rule_sees_procurement_quotations(quotation_id)))));
alter policy procurement_quotation_files_engineer_read_scope on public.procurement_quotation_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurement_quotations(quotation_id))));
alter policy procurement_quotation_files_pa_project_only on public.procurement_quotation_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurement_quotations(quotation_id))));
alter policy opm_no_overhead on public.procurement_quotations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_quotations_engineer_read_scope on public.procurement_quotations using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id))));
alter policy procurement_quotations_pa_project_only on public.procurement_quotations using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.procurement_receipt_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((receipt_id IS NULL) OR (public.rule_sees_procurement_receipts(receipt_id)))));
alter policy procurement_receipt_files_engineer_read_scope on public.procurement_receipt_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR (public.rule_own_procurement_receipts(receipt_id))));
alter policy opm_no_overhead on public.procurement_receipt_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((item_id IS NULL) OR (public.rule_sees_procurement_items(item_id))) AND ((receipt_id IS NULL) OR (public.rule_sees_procurement_receipts(receipt_id))))));
alter policy opm_no_overhead on public.procurement_receipts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_receipts_engineer_read_scope on public.procurement_receipts using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements_masked(procurement_id))));
alter policy procurement_receipts_pa_project_only on public.procurement_receipts using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.procurement_status_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy procurement_status_events_engineer_read_scope on public.procurement_status_events using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements_masked(procurement_id))));
alter policy procurement_status_events_pa_project_only on public.procurement_status_events using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy procurements_engineer_read_scope on public.procurements using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR ((( SELECT public.actor_bill_job_role() AS actor_bill_job_role) = 'equipment_officer'::text) AND (public.rule_rental_purchase_types(org_id, purchase_type_id))) OR (requested_by_id = ( SELECT auth.uid() AS uid))));
alter policy progress_claim_evidence_money_scope on public.progress_claim_evidence using ((( SELECT public.money_read_is_internal() AS money_read_is_internal) OR (public.rule_sees_progress_claims(claim_id))));
alter policy progress_claim_lines_money_scope on public.progress_claim_lines using ((( SELECT public.money_read_is_internal() AS money_read_is_internal) OR (public.rule_sees_progress_claims(claim_id))));
alter policy opm_no_overhead on public.purchase_history_imports using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.purchase_order_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_order_id IS NULL) OR (public.rule_sees_purchase_orders(purchase_order_id)))));
alter policy purchase_order_files_engineer_read_scope on public.purchase_order_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_purchase_orders(purchase_order_id))));
alter policy purchase_order_files_pa_project_only on public.purchase_order_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_purchase_orders(purchase_order_id))));
alter policy opm_no_overhead on public.purchase_order_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((po_id IS NULL) OR (public.rule_sees_purchase_orders(po_id)))));
alter policy opm_no_overhead on public.purchase_order_revisions using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.purchase_orders using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy purchase_orders_engineer_read_scope on public.purchase_orders using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id))));
alter policy purchase_orders_pa_project_only on public.purchase_orders using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.purchase_request_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_request_id IS NULL) OR (public.rule_sees_purchase_requests(purchase_request_id)))));
alter policy purchase_request_files_engineer_read_scope on public.purchase_request_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_purchase_requests_masked(purchase_request_id))));
alter policy purchase_request_files_pa_project_only on public.purchase_request_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_purchase_requests(purchase_request_id))));
alter policy opm_no_overhead on public.purchase_requests using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy purchase_requests_engineer_read_scope on public.purchase_requests using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id))));
alter policy purchase_requests_pa_project_only on public.purchase_requests using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.rfq_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((rfq_id IS NULL) OR (public.rule_sees_rfqs(rfq_id)))));
alter policy rfq_files_engineer_read_scope on public.rfq_files using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_rfqs(rfq_id))));
alter policy rfq_files_pa_project_only on public.rfq_files using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_rfqs(rfq_id))));
alter policy opm_no_overhead on public.rfqs using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy rfqs_engineer_read_scope on public.rfqs using (((( SELECT public.auth_role() AS auth_role) = ANY (ARRAY['Admin'::public.user_role, 'Executive'::public.user_role, 'Project Manager'::public.user_role, 'Finance'::public.user_role])) OR ( SELECT public.actor_may_order_purchases() AS actor_may_order_purchases) OR (public.rule_own_procurements(procurement_id))));
alter policy rfqs_pa_project_only on public.rfqs using (((NOT ( SELECT public.actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR (public.rule_project_or_own_procurements(procurement_id))));
alter policy opm_no_overhead on public.safety_officer_entries using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((incident_id IS NULL) OR (public.rule_sees_incident_reports(incident_id)))));
alter policy opm_no_overhead on public.stock_document_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (public.rule_sees_stock_documents(document_id)))));
alter policy opm_no_overhead on public.stock_document_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((document_id IS NULL) OR (public.rule_sees_stock_documents(document_id)))));
alter policy opm_no_overhead on public.stock_documents using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.stock_erp_mirror using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((stock_document_id IS NULL) OR (public.rule_sees_stock_documents(stock_document_id)))));
alter policy light_account_scope_select on public.stock_handover_confirmations using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (public.rule_receives_stock_transfers(transfer_id))));
alter policy opm_no_overhead on public.stock_handover_confirmations using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (public.rule_sees_stock_transfers(transfer_id)))));
alter policy opm_no_overhead on public.stock_issue_cost_purchases using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((purchase_id IS NULL) OR (public.rule_sees_procurements(purchase_id)))));
alter policy opm_no_overhead on public.stock_reservation_events using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((request_id IS NULL) OR (public.rule_sees_material_requests(request_id)))));
alter policy light_account_scope_select on public.stock_transfer_lines using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (public.rule_receives_stock_transfers(transfer_id))));
alter policy opm_no_overhead on public.stock_transfer_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (public.rule_sees_stock_transfers(transfer_id)))));
alter policy light_account_scope_select on public.stock_transfer_site_counts using (((( SELECT public.actor_is_light() AS actor_is_light) IS NOT TRUE) OR (public.rule_receives_stock_transfers(transfer_id))));
alter policy opm_no_overhead on public.stock_transfer_site_counts using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((transfer_id IS NULL) OR (public.rule_sees_stock_transfers(transfer_id)))));
alter policy opm_no_overhead on public.stock_transfers using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((send_document_id IS NULL) OR (public.rule_sees_stock_documents(send_document_id)))));
alter policy opm_no_overhead on public.subcontract_acceptance_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((acceptance_id IS NULL) OR (public.rule_sees_subcontract_acceptances(acceptance_id)))));
alter policy opm_no_overhead on public.subcontract_acceptances using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((po_id IS NULL) OR (public.rule_sees_purchase_orders(po_id)))));
alter policy opm_no_overhead on public.subcontract_backcharges using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((claimed_by_certificate_id IS NULL) OR (public.rule_sees_subcontract_certificates(claimed_by_certificate_id)))));
alter policy opm_no_overhead on public.subcontract_certificate_backcharges using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (public.rule_sees_subcontract_certificates(certificate_id)))));
alter policy opm_no_overhead on public.subcontract_certificate_claims using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (public.rule_sees_subcontract_certificates(certificate_id)))));
alter policy opm_no_overhead on public.subcontract_certificate_deselections using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (public.rule_sees_subcontract_certificates(certificate_id)))));
alter policy opm_no_overhead on public.subcontract_certificate_lines using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((certificate_id IS NULL) OR (public.rule_sees_subcontract_certificates(certificate_id)))));
alter policy opm_no_overhead on public.subcontract_certificates using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.task_dependencies using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((depends_on_id IS NULL) OR (public.rule_sees_tasks(depends_on_id))) AND ((task_id IS NULL) OR (public.rule_sees_tasks(task_id))))));
alter policy opm_no_overhead on public.task_groups using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.task_proofs using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (public.rule_sees_tasks(task_id)))));
alter policy opm_no_overhead on public.task_reminders using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((task_id IS NULL) OR (public.rule_sees_tasks(task_id)))));
alter policy opm_no_overhead on public.tasks using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR (((expense_claim_id IS NULL) OR (public.rule_sees_expense_claims(expense_claim_id))) AND ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id))))));
alter policy opm_no_overhead on public.third_party_inspection_files using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((inspection_id IS NULL) OR (public.rule_sees_third_party_inspections(inspection_id)))));
alter policy opm_no_overhead on public.third_party_inspections using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
alter policy opm_no_overhead on public.vendor_withholding_slip_bills using (((( SELECT public.actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((procurement_id IS NULL) OR (public.rule_sees_procurements(procurement_id)))));
