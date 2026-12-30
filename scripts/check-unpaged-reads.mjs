#!/usr/bin/env node
/**
 * Guard: no NEW list read that stops at the API's row cap without a sign (#1770, FPR-12, #3793).
 *
 * PostgREST `max_rows = 1000` truncates SILENTLY (HTTP 200, short body, no error), so a read without pages is correct
 * until the list passes 1,000 rows, then quietly wrong (see `pmo-portal/src/lib/pagedRead.ts`). The cap applies to a
 * table, to the rows of a function, to a nested list of each parent, and to a `.limit()` that asks for more.
 *
 * Files: `pmo-portal/src/lib/**` and `supabase/functions/**`, without tests. Offenders (key = `file :: what #n`):
 *   `table`          `.from(…).select(…)` with no bound. A table name from a helper or a variable is shown as written.
 *   `function name`  `.rpc('name')` with no bound, when the generated types say that it returns a list.
 *   `nested table`   a to-many embed (`lines:progress_claim_lines(*)`), found from the foreign keys in the generated types.
 *   `limit n`        `.limit(n)` above the cap, written as a number or a constant of the same file.
 *
 * Heuristic (deliberately simple): the chain is its statement (up to the `;` at paren depth 0). The bound markers are
 * searched in the WINDOW: from the call to the next `.from(` / `.rpc(` or top-level `}` / `export`, so
 * `let q = …select(); … q.limit(n)` counts. Not an offender:
 *   bounded:   `.range(` `.limit(` `.single()` `.maybeSingle()` `head: true` `.eq('id', …)`
 *   wrapped:   `pagedRead` / `fetchAllPages` / `fetchAllRowsByKeyset` / `fetchAll…`
 *   not a read: chain contains `.insert(` `.update(` `.upsert(` `.delete(` (their `.select()` is a RETURNING)
 *   nested:    a `(count)` embed, or a file that completes that list with `completeNestedLists`
 * Known ceilings: `.in('id', ids)` is NOT treated as bounded (flagged; group the ids or allowlist); a marker anywhere in
 * the window counts, so a multi-query statement can mask one read; a nested list whose parent table is in another file
 * is found only through its foreign key hint.
 *
 * Every offender that is bounded for another reason is in ALLOWLIST (or BOUNDED_FUNCTIONS) with that reason. A NEW
 * offender fails; a STALE entry (no longer an offender) fails too.
 *
 * A second class (#3803): a fixed `.limit(n)` that nobody reports. A read that stops at 500 or 200 rows hides the rest with no sign, as
 * the cap of 1,000 did. In `pmo-portal/src/lib/{db,repositories,routeQueries}` a `.limit(n)` with a number or a constant of the same
 * file (2 to 1,000) is an unreported limit unless the call reads one row more (`limit + 1`) or its function names `truncated` or
 * `hasMore`. The last way out is `// bounded: <reason>` on the line of the `.limit(` or the line above it: a chunk of ids as long
 * as the limit, a cap the database enforces, a deliberate "at most 2". An empty reason does not count. There is no baseline.
 * A refusal is not a bound: a read that throws when its page is full stops the screen at that size. A reason that only says so
 * does not count, and a `limit + 1` whose function throws above the limit needs a reason that says why no real list gets there.
 *
 * Run: node scripts/check-unpaged-reads.mjs [--self-test]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve, relative } from 'node:path';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['pmo-portal/src/lib', 'supabase/functions'];
const TYPES = 'pmo-portal/src/lib/supabase/database.types.ts';
const ROW_CAP = 1000;

const BOUNDED = [/\.range\(/, /\.limit\(/, /\.single\(\)/, /\.maybeSingle\(\)/, /head:\s*true/, /\.eq\(\s*['"]id['"]/];
const WRAPPED = /pagedRead|fetchAll\w*/;
const WRITE = /\.(insert|update|upsert|delete)\(/;

/** Statement text from `start` to the `;` at depth 0 (or EOF). Strings/templates are not parsed. */
function statementFrom(src, start) {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) { depth--; if (depth < 0) return src.slice(start, i); }
    else if (c === ';' && depth === 0) return src.slice(start, i);
  }
  return src.slice(start);
}

/** What the generated types say: the functions that return a list, and the foreign keys of each table. */
export function readSchema(types) {
  const pub = types.slice(types.indexOf('\n  public: {'));
  const at = pub.indexOf('\n    Functions: {');
  const block = (text) => [...text.matchAll(/\n {6}(\w+):([\s\S]*?)(?=\n {6}\w+:|\n {4}\})/g)];
  const lists = new Set();
  for (const [, name, body] of block(pub.slice(at, pub.indexOf('\n    Enums: {')))) {
    const returns = body.split('Returns:').slice(1).join('');
    if (/\[\]/.test(returns.split('SetofOptions')[0]) || /isSetofReturn: true/.test(returns)) lists.add(name);
  }
  const keys = {};
  for (const [, name, body] of block(pub.slice(0, at))) {
    keys[name] = [...body.matchAll(/foreignKeyName: "(\w+)"\s+columns: \[[^\]]*\]\s+isOneToOne: (\w+)\s+referencedRelation: "(\w+)"/g)]
      .map(([, key, one, to]) => ({ key, one: one === 'true', to }));
  }
  return { lists, keys };
}

/** Offender keys for one source text. */
export function findOffenders(file, src, { lists, keys } = { lists: new Set(), keys: {} }) {
  const seen = {};
  const out = [];
  const add = (what) => {
    const k = `${file} :: ${what}`;
    seen[k] = (seen[k] ?? 0) + 1;
    out.push(`${k} #${seen[k]}`);
  };
  src = src.replace(/^\s*(\*|\/\*|\/\/).*$/gm, ''); // a read in a comment is not a read
  const parents = new Set();
  for (const m of src.matchAll(/\.(from|rpc)\(\s*((?:[^()]|\([^()]*\))*)/g)) {
    const literal = /^(['"`])([^'"`]+)\1/.exec(m[2]);
    const isTable = m[1] === 'from';
    if (isTable) for (const [, t] of m[2].matchAll(/['"](\w+)['"]/g)) parents.add(t);
    if (!isTable && !(literal && lists.has(literal[2]))) continue;
    const stmt = statementFrom(src, m.index);
    const rest = src.slice(m.index + 1);
    const win = stmt + rest.slice(stmt.length - 1).split(/\.from\(|\.rpc\(|\n\}|\nexport /)[0];
    if (/fetchAllByIds\([^;]*$/.test(src.slice(Math.max(0, m.index - 200), m.index))) continue; // one page of ids, one row each
    if ((isTable && !/\.select\(/.test(stmt)) || WRITE.test(stmt) || WRAPPED.test(win) || BOUNDED.some((r) => r.test(win))) continue;
    add(isTable ? (literal?.[2] ?? m[2].replace(/\s+as\s.*$/, '').replace(/\s+/g, ' ')) : `function ${literal[2]}`);
  }
  for (const [, table, hints] of src.matchAll(/(?<![\w.])(\w+)((?:!\w+)*)\((?!\)|count\))/g)) {
    if (!Object.hasOwn(keys, table)) continue;
    const hint = hints.split('!').find((h) => h && h !== 'inner' && h !== 'left');
    const toOne = [...parents].some((p) => keys[p]?.some((k) => k.to === table));
    const many = hint ? keys[table].some((k) => k.key === hint && !k.one) : !toOne && keys[table].some((k) => parents.has(k.to) && !k.one);
    if (many && !(/completeNestedLists/.test(src) && parents.has(table))) add(`nested ${table}`);
  }
  const constant = (name) => new RegExp(`const ${name}\\s*=\\s*([\\d_]+)`).exec(src)?.[1];
  for (const [, n, plus] of src.matchAll(/\.limit\(\s*([\w]+)(\s*\+\s*1)?\s*[,)]/g)) {
    const value = Number((/^\d/.test(n) ? n : constant(n) ?? '0').replace(/_/g, '')) + (plus ? 1 : 0);
    if (value > ROW_CAP) add(`limit ${value}`);
  }
  return out;
}

const LIMIT_DIRS = ['pmo-portal/src/lib/db', 'pmo-portal/src/lib/repositories', 'pmo-portal/src/lib/routeQueries'];
const REPORTS_CUT = /truncated|hasMore|has_more/;

// Three words at least: one character is not a reason. Above the line, only a comment on its own line counts, so the reason
// of a neighbouring limit never covers the next one.
const BOUNDED_REASON = /\/\/\s*bounded:\s*\S+\s+\S+\s+\S+/;
const BOUNDED_LINE = /^\s*\/\/\s*bounded:\s*\S+\s+\S+\s+\S+/;
// "The read refuses a full page" says what happens at the limit, not that the list stays below it.
const REFUSAL_REASON = /bounded:.*\b(refus\w*|throws?|rejects?|saturated)\b/i;

/**
 * `.limit(n)` calls whose cut nobody reports: the key text of each, `limit n`. A limit is accepted when the call reads one
 * row more, its function reports the cut, or `// bounded: <reason>` stands on its line or the line directly above.
 */
export function findUnreportedLimits(src) {
  const lines = src.split('\n');
  src = src.replace(/^[ \t]*(\*|\/\*|\/\/).*$/gm, '');
  const constant = (name) => new RegExp(`const ${name}\\s*=\\s*([\\d_]+)`).exec(src)?.[1];
  const out = [];
  for (const m of src.matchAll(/\.limit\(\s*([\w]+)(\s*\+\s*1)?\s*[,)]/g)) {
    const line = src.slice(0, m.index).split('\n').length - 1;
    const n = Number((/^\d/.test(m[1]) ? m[1] : constant(m[1]) ?? '0').replace(/_/g, ''));
    if (n < 2 || n > ROW_CAP) continue; // one row is a lookup; above the cap is the first class
    const reason = [BOUNDED_REASON.exec(lines[line] ?? ''), BOUNDED_LINE.exec(lines[line - 1] ?? '')].find(Boolean)?.input;
    if (reason && (n === 2 || !REFUSAL_REASON.test(reason))) continue; // "at most 2" reads two rows to refuse a second one
    const before = src.slice(0, m.index);
    const start = Math.max(before.lastIndexOf('\nexport '), before.lastIndexOf('\nfunction '), before.lastIndexOf('\nasync function '), 0);
    const after = src.slice(m.index).search(/\nexport |\nfunction |\nasync function /);
    const fn = src.slice(start, after === -1 ? src.length : m.index + after);
    // One row more than it shows: the caller can say that the list is cut, unless the function throws instead.
    if (m[2] ? new RegExp(`length > ${m[1]}\\)\\s*\\{?\\s*throw`).test(fn) : !REPORTS_CUT.test(fn)) out.push(`limit ${n}`);
  }
  return out;
}

function listFiles(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = resolve(dir, n);
    if (statSync(p).isDirectory()) { if (!['__tests__', 'testing', 'node_modules', 'supabase'].includes(n)) out.push(...listFiles(p)); }
    else if (/\.(ts|tsx)$/.test(n) && !/\.test\.|\.d\.ts$|harness|fixture/i.test(n)) out.push(p);
  }
  return out;
}

/** Returns { fresh, stale } given offender keys and the allowlist keys. */
export function compare(offenders, allowKeys) {
  const allow = new Set(allowKeys);
  const found = new Set(offenders);
  return { fresh: offenders.filter((k) => !allow.has(k)), stale: [...allow].filter((k) => !found.has(k)) };
}

/** Reason -> functions whose rows stay under the cap at every call. */
const BOUNDED_FUNCTIONS = {
  'the function has its own row limit (or takes a page size), at most 1,000': [
    'billing_board', 'billing_plan_candidates', 'billing_unaccepted_progress', 'budget_version_read', 'dsr_validation_queue',
    'get_imprest_open_requests', 'list_orders_to_receive', 'list_record_history', 'list_vendor_withholding_bills', 'list_vendor_withholding_slips',
    'lookup_procurement_import_cases', 'my_waiting_billing_steps', 'my_waiting_closeout_items', 'my_waiting_work_order_steps', 'om_material_lines',
    'om_material_rollup', 'overdue_billing_steps_by_claim', 'phone_check_in_requests', 'search_receiving_orders', 'claim_connect_sends',
    'checkin_photos_due', 'claim_email_outbox', 'expense_posting_queue', 'odoo_pmo_units', 'm365_record_folder_candidates',
    'select_trigger_events',
  ],
  'one row, or a few totals (per currency, status or role)': [
    'billing_entry_links', 'count_daily_reports_by_status', 'fx_rate_on', 'get_expense_advance_aging_totals', 'get_imprest_position',
    'get_org_fiscal_year_setting', 'get_project_drawdown', 'get_project_overview_read', 'get_project_tab_counts', 'get_supplier_payables_totals', 'operator_usage_summary',
    'org_usage_summary', 'org_agent_run_stats', 'operator_agent_run_stats', 'po_variation_route', 'procurement_payment_within_ceiling',
    'project_discipline_revenue', 'project_reserved_position', 'project_subcontract_exposure', 'qcr_approval_state', 'qcr_work_order_budget',
    'resolved_org_plan', 'm365_org_app_resolve', 'm365_org_app_status', 'get_budget_push_status', 'connect_open_purchase_statuses',
  ],
  'a write that returns the record it wrote': [
    'apply_native_receipt', 'correct_vendor_withholding_slip', 'import_budget_line_v2', 'po_set_order_job_roles', 'record_receipt_match_lines',
    'record_vendor_withholding_slip', 'set_daily_report_validate_roles', 'set_sales_invoice_efaktur', 'set_sales_invoice_received_date', 'submit_sales_invoice',
    'void_vendor_withholding_slip', 'grant_sales_invoice_submit_clearance',
  ],
  'fixed set: feature keys, plans, months or fiscal years': [
    'operator_org_overrides', 'operator_plan_catalogue', 'operator_resolved_org_features', 'resolved_org_features', 'service_resolved_org_features',
    'get_paid_receipt_months', 'list_budget_fiscal_years',
  ],
  'rows of one record or one person, far below the cap': [
    'approved_timesheet_for_push', 'dsr_report_revenue', 'get_imprest_plan_usage', 'get_work_order_effective_hours', 'mrq_plan_for',
    'mrq_section_plan_for', 'person_clearance_items', 'site_checkpoints_for_day', 'safety_work_order_days', 'stock_transfer_receiving_items',
    'subcontract_cap_exceptions', 'tpi_costs', 'work_order_cost_variations', 'work_order_roster', 'work_order_section_rollup',
    'om_material_section_rollup', 'get_budget_projection', 'get_budget_comparison',
  ],
  'what waits for one person, or the records one person runs': [
    'actor_money_projects', 'mrq_waiting_for_me', 'my_manpower_to_fill', 'my_open_ahead_alerts', 'stock_kept_locations',
    'stock_my_default_kept_warehouses', 'stock_my_supervised_sites', 'supervisor_loan_crews', 'supervisor_task_issue_work_orders',
  ],
  'one row per id, and the caller sends one page or a group of ids': [
    'get_projects_money_collection', 'project_budget_positions', 'person_clearance_summary', 'task_linked_records', 'work_order_issue_eligibility',
    'normalize_procurement_import_refs', 'get_imprest_positions', 'get_imprest_requester_routes', 'm365_claim_document_checks',
  ],
  'the caller reads one row more than it shows and says when the list is cut': [
    'list_equipment_allocations', 'list_equipment_usage_totals', 'list_tm_claims', 'preview_tm_claim',
  ],
  'settings kept by hand, or a preview of one setting': [
    'list_cost_attribution_rules', 'preview_cost_attribution', 'list_equipment_costing', 'preview_equipment_costing',
  ],
  'a report of one period, grouped by crew, department or machine': [
    'attendance_rate_by_crew', 'get_issue_closing_time_report', 'list_equipment_breakdowns',
  ],
  'people on leave on one day: revisit past about 1,000 people on leave': [
    'leave_on_date',
  ],
  'open orders of one vendor, one row per work order or project': [
    'vendor_exposed_work_orders',
  ],
  'one opening for each location of the file': [
    'load_stock_opening_history',
  ],
  'one row per organisation: revisit past 1,000 organisations': [
    'operator_list_orgs',
  ],
  'a work queue: what the cap leaves out is read by the next run': [
    'outbox_reconcile_candidates', 'outbox_retry_pending',
  ],
};
/** Reason -> nested lists that stay under the cap for one parent. */
const BOUNDED_NESTED = {
  'lines or steps of one record, limited by the database or by hand entry (about 500 at most)': [
    'billing_stage_template_documents', 'claim_billing_stage_documents', 'billing_step_template_steps', 'task_dependencies', 'dsr_progress_lines',
    'dsr_idle_periods', 'dsr_consumables', 'dsr_photos', 'dsr_events', 'equipment_plan_lines',
    'equipment_plan_lines_masked', 'incident_tasks', 'material_request_lines', 'material_request_steps', 'material_request_events',
    'meeting_attendees', 'stock_transfer_lines', 'stock_transfer_site_counts', 'stock_document_lines', 'progress_claim_lines',
    'progress_claim_evidence', 'claim_billing_stages', 'sales_invoice_authors', 'incoming_payment_allocations', 'survey_participants',
    'survey_record_documents', 'task_template_items', 'task_template_item_dependencies', 'work_order_billing_step_documents', 'work_order_billing_steps',
    'work_order_candidate_items',
  ],
  'one week of one person': [
    'timesheet_entries',
  ],
  'records of one purchase': [
    'procurement_quotations', 'procurement_receipts', 'procurement_invoices', 'purchase_requests', 'rfqs',
    'purchase_orders', 'payments', 'procurement_status_events',
  ],
  'paged or limited in the query through referencedTable': [
    'equipment_status_days', 'rate_catalogue_rates', 'tasks', 'task_groups', 'work_orders',
    'agent_runs',
  ],
};

/** key -> one-line reason. */
const ALLOWLIST = {
  'pmo-portal/src/lib/db/companies.ts :: companies #1': 'bounded: .in(id) chunked by BY_IDS_CHUNK',
  'pmo-portal/src/lib/db/adminUsers.ts :: profiles #1': 'bounded: .in(id) of the managers of one directory page, at most one per row of that page',
  'pmo-portal/src/lib/db/externalDomainOwnership.ts :: external_domain_ownership #1': 'bounded: one row per (tier, domain), fixed set',
  'pmo-portal/src/lib/db/fxRates.ts :: fx_rates #1': 'bounded: .in(rate_date, dates), one row per date, caller-bounded',
  'pmo-portal/src/lib/db/imprest.ts :: imprest_plan_lines #1': 'bounded: lines of one plan, one per budget category',
  'pmo-portal/src/lib/db/opportunity.ts :: projects #1': 'bounded: .in(id) chunked by BY_IDS_CHUNK',
  'pmo-portal/src/lib/db/procurementCrud.ts :: procurement_documents #1': 'bounded: documents of one procurement (one per type)',
  'pmo-portal/src/lib/db/procurementFiles.ts :: procurement_quotation_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: procurement_receipt_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: purchase_request_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: rfq_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: purchase_order_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: payment_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/procurementFiles.ts :: procurement_invoice_files #1': 'bounded: attachments of one parent record',
  'pmo-portal/src/lib/db/profiles.ts :: profiles #1': 'bounded: org members (users), well under 1000; revisit past ~1000 users',
  'pmo-portal/src/lib/db/projectStageEntries.ts :: project_stage_entries #1': 'bounded: stage history of one project',
  'pmo-portal/src/lib/db/projectTransitions.ts :: pipeline_stage_config #1': 'bounded: one row per pipeline stage',
  'pmo-portal/src/lib/db/projects.ts :: projects #1': 'bounded: projects of one client',
  'pmo-portal/src/lib/db/revenue.ts :: projects #1': 'bounded: .in(id) name lookup over ids already in hand',
  'pmo-portal/src/lib/db/revenue.ts :: sales_invoices #1': 'bounded: .in(id) name lookup over ids already in hand',
  'pmo-portal/src/lib/db/subcontracts.ts :: purchase_order_revisions #1': 'bounded: revisions/lines/variations of one PO',
  'pmo-portal/src/lib/db/subcontracts.ts :: po_variations #1': 'bounded: revisions/lines/variations of one PO',
  'pmo-portal/src/lib/db/timesheetPush.ts :: timesheets #1': 'bounded: chunked <=100 ids per request',
  'pmo-portal/src/lib/db/timesheetPush.ts :: erp_employees #1': 'bounded: employees with a proposed link, one-off setup queue',
  'pmo-portal/src/lib/db/timesheetTransition.ts :: external_command_outbox #1': 'bounded: non-terminal push commands for the sheets above',
  'pmo-portal/src/lib/db/vendorWithholdingSlips.ts :: projects #1': 'bounded: .in(id) over one slip batch',
  'pmo-portal/src/lib/db/workOrderBilling.ts :: sales_invoices #1': 'bounded: .in(id) over the listed work orders / invoices',
  'pmo-portal/src/lib/db/workOrderBilling.ts :: projects #1': 'bounded: .in(id) over the listed work orders / invoices',
  'pmo-portal/src/lib/db/workOrderBilling.ts :: work_orders #1': 'bounded: .in(id) over the listed work orders / invoices',
  'pmo-portal/src/lib/db/emailNotifications.ts :: email_event_settings #1': 'bounded: four event keys by CHECK (migration 1220), one row per key per org',
  'pmo-portal/src/lib/db/scheduledReports.ts :: profiles #1': 'bounded: org members (users), well under 1000; revisit past ~1000 users',
  'pmo-portal/src/lib/adapterSeam/erpnext/dispatchBudget.ts :: budget_category_account_map #1': 'bounded: one row per budget category or account key of one organisation',
  'pmo-portal/src/lib/adapterSeam/erpnext/dispatchProcurement.ts :: procurement_items #1': 'first page only: a full page is read again by id',
  'pmo-portal/src/lib/adapterSeam/erpnext/dispatchProcurement.ts :: procurement_erp_links #1': 'bounded: ERP documents of one purchase',
  'pmo-portal/src/lib/adapterSeam/erpnext/dispatchProcurement.ts :: procurement_erp_links #2': 'bounded: ERP documents of one purchase',
  'pmo-portal/src/lib/adapterSeam/erpnext/dispatchRevenue.ts :: contract_rate_lines #1': 'bounded: one current rate per line key of one claim (500 lines at most)',
  'pmo-portal/src/lib/adapterSeam/refs.ts :: external_refs #1': 'bounded: .in(id) over one group of ids',
  'pmo-portal/src/lib/adapterSeam/refs.ts :: external_refs #2': 'bounded: ids of one record and its lines (200 lines at most)',
  "pmo-portal/src/lib/db/paymentChannels.ts :: priceSource('procurements') #1": 'bounded: .in(id) over the listed purchases',
  'pmo-portal/src/lib/db/procurementFiles.ts :: FILE_TABLE_BY_PHASE[phase] #1': 'bounded: files of at most BY_IDS_CHUNK parent records',
  "pmo-portal/src/lib/db/vendorWithholdingSlips.ts :: priceSource('procurements') #1": 'bounded: .in(id) over one page of bills',
  'pmo-portal/src/lib/db/workOrderCostMoney.ts :: TABLE[source] #1': 'bounded: .in(id) over one group of ids (CHUNK, 200)',
  'pmo-portal/src/lib/db/workOrderCostMoney.ts :: tables[source] #1': 'bounded: .in(id) over one group of ids (CHUNK, 200)',
  'pmo-portal/src/lib/repositories/budgetOccupant.ts :: budget_version_account_erp_mirror #1': 'bounded: accounts of one budget version and year',
  'pmo-portal/src/lib/repositories/budgetOccupant.ts :: budget_version_erp_mirror #1': 'bounded: one row per budget version and year',
  'pmo-portal/src/lib/repositories/budgetProjection.ts :: budget_version_account_erp_mirror #1': 'bounded: accounts of one budget version and year',
  'pmo-portal/src/lib/repositories/expensePostings.ts :: expense_account_map #1': 'bounded: one row per budget category or account key of one organisation',
  'pmo-portal/src/lib/repositories/integrations.ts :: external_org_bindings #1': 'bounded: one row per ERP tier',
  'pmo-portal/src/lib/repositories/odoo.ts :: revenue_erp_mirror #1': 'a query builder: each caller adds .limit() or .range()',
  'pmo-portal/src/lib/repositories/odoo.ts :: external_command_outbox #1': 'bounded: unfinished sends of one purchase',
  'pmo-portal/src/lib/repositories/odoo.ts :: external_command_outbox #2': 'bounded: unfinished sends of one invoice',
  'pmo-portal/src/lib/repositories/odoo.ts :: external_command_outbox #3': 'bounded: unfinished sends of the listed invoices',
  'pmo-portal/src/lib/repositories/projectOdooChoices.ts :: external_master_records #1': 'a query builder: each caller adds .range() or .maybeSingle()',
  'pmo-portal/src/lib/repositories/recordHistory.ts :: profiles #1': 'bounded: .in(id) over one group of ids',
  'pmo-portal/src/lib/repositories/recordHistory.ts :: table #1': 'bounded: .in(id) over one group of ids',
  'pmo-portal/src/lib/repositories/recordHistory.ts :: projects #1': 'bounded: .in(id) over one group of ids',
  'pmo-portal/src/lib/repositories/recordHistory.ts :: vendor_withholding_slip_bills #1': 'bounded: .in(id) over one group of ids',
  'supabase/functions/_shared/clickupOrgSecret.ts :: external_org_bindings #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/_shared/companyCandidates.ts :: external_refs #1': 'bounded: companies with the same name or tax id',
  'supabase/functions/_shared/erpFeedEmployee.ts :: profiles #1': 'bounded: people with one work email',
  'supabase/functions/_shared/erpFeedNotifications.ts :: profiles #1': 'bounded: Admin and Finance users of one organisation',
  'supabase/functions/_shared/erpFeedNotifications.ts :: profiles #2': 'bounded: Admin and Finance users of one organisation',
  'supabase/functions/_shared/erpnextContacts.ts :: contacts #1': 'bounded: contacts of one company with one name',
  'supabase/functions/_shared/erpnextFeedDeps.ts :: incoming_payments #1': 'bounded: receipts of one invoice',
  'supabase/functions/_shared/inFlightAnchorProbe.ts :: external_command_outbox #1': 'bounded: the keys of one document',
  'supabase/functions/_shared/odooLedgerFeed.ts :: external_domain_ownership #1': 'bounded: one row per organisation and domain',
  'supabase/functions/_shared/odooPartyFeed.ts :: external_refs #1': 'bounded: ids of one feed page',
  'supabase/functions/_shared/odooPartyFeed.ts :: companies #1': 'bounded: .in(id) over one group of ids',
  'supabase/functions/_shared/odooPurchaseRefs.ts :: boq_items #1': 'bounded: .in(id) over one group of ids',
  'supabase/functions/_shared/odooPurchaseRefs.ts :: external_master_records #1': 'bounded: the tax ids of one line',
  'supabase/functions/_shared/odooRevenueRefs.ts :: external_master_records #1': 'bounded: one tax id',
  'supabase/functions/_shared/projectInvoiceAttribution.ts :: projects #1': 'bounded: .in(id) over one group of ids',
  'supabase/functions/adapter-dispatch/budgetOccupant.ts :: budget_category_account_map #1': 'bounded: one row per budget category or account key of one organisation',
  'supabase/functions/adapter-dispatch/odooPaymentGate.ts :: external_command_outbox #1': 'bounded: sends of one invoice',
  'supabase/functions/agent-chat/draftInvoice.ts :: external_domain_ownership #1': 'bounded: the domains that one connection owns, a fixed set',
  'supabase/functions/agent-chat/draftInvoice.ts :: projects #1': 'bounded: projects of at most CANDIDATE_LIMIT matches',
  'supabase/functions/agent-chat/overdue.ts :: profiles #1': 'bounded: people of at most OVERDUE_TASK_CAP tasks',
  'supabase/functions/agent-chat/overdue.ts :: projects #1': 'bounded: projects of the capped task and invoice lists',
  'supabase/functions/clickup-onboard/index.ts :: profiles #1': 'bounded: org members (users), well under 1000; revisit past ~1000 users',
  'supabase/functions/external-link/index.ts :: profiles #1': 'bounded: org members (users), well under 1000; revisit past ~1000 users',
  'supabase/functions/clickup-sweep/index.ts :: external_project_bindings #1': 'bounded: linked projects of one organisation',
  'supabase/functions/clickup-sweep/index.ts :: external_domain_ownership #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-sweep/budgetBackstopLive.ts :: budget_version_account_erp_mirror #1': 'bounded: accounts of one budget version',
  'supabase/functions/erpnext-sweep/doctypePoll.ts :: external_sync_watermarks #1': 'bounded: the domains that one connection owns, a fixed set',
  'supabase/functions/erpnext-sweep/expensePostingBackstopLive.ts :: expense_account_map #1': 'bounded: one row per budget category or account key of one organisation',
  'supabase/functions/erpnext-sweep/expensePostingBackstopLive.ts :: expense_posting_erp_mirror #1': 'bounded: postings of the sends in one sweep; the next sweep reads the rest',
  'supabase/functions/erpnext-sweep/fiscalYear.ts :: external_command_outbox #1': 'bounded: sends of one record',
  'supabase/functions/erpnext-sweep/imprestPostingBackstopLive.ts :: imprest_posting_erp_mirror #1': 'bounded: postings of the sends in one sweep; the next sweep reads the rest',
  'supabase/functions/erpnext-sweep/index.ts :: external_org_bindings #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-sweep/index.ts :: external_org_bindings #2': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-sweep/index.ts :: external_domain_ownership #1': 'bounded: a few domains per connected organisation; revisit past about 100 of them',
  'supabase/functions/erpnext-sweep/index.ts :: external_sync_watermarks #1': 'bounded: a few domains per connected organisation; revisit past about 50 of them',
  'supabase/functions/erpnext-sweep/index.ts :: erp_sweep_full_run #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-sweep/index.ts :: erp_statement_pass_run #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-sweep/index.ts :: erp_financial_statement_report_batch #1': 'bounded: one row per organisation, in groups of 100',
  'supabase/functions/erpnext-sweep/linkRepair.ts :: external_refs #1': 'bounded: links of one page of invoices',
  'supabase/functions/erpnext-sweep/linkRepair.ts :: external_refs #2': 'bounded: links of one page of invoices',
  'supabase/functions/erpnext-webhook/index.ts :: external_org_bindings #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/erpnext-webhook/index.ts :: external_domain_ownership #1': 'bounded: the domains that one connection owns, a fixed set',
  'supabase/functions/external-set-company/connect.ts :: target.table #1': 'bounded: records named by the open match proposals; a missing name shows the id',
  'supabase/functions/external-set-company/index.ts :: external_domain_ownership #1': 'bounded: the domains that one connection owns, a fixed set',
  'supabase/functions/external-set-company/odoo/projectLinks.ts :: external_master_records #1': 'a query builder: each caller adds .range()',
  'supabase/functions/external-set-company/odoo/purchasing.ts :: external_master_records #1': 'bounded: journals of one accounting system',
  'supabase/functions/external-set-company/setup.ts :: external_domain_ownership #1': 'bounded: the domains that one connection owns, a fixed set',
  'supabase/functions/m365-token-custody/documentVerification.ts :: project_documents #1': 'bounded: at most MAX_IDS (20) items',
  'supabase/functions/m365-token-custody/documentVerification.ts :: procurement_documents #1': 'bounded: at most MAX_IDS (20) items',
  'supabase/functions/m365-token-custody/documentVerification.ts :: budget_version_document_links #1': 'bounded: at most MAX_IDS (20) items',
  'supabase/functions/m365-token-custody/index.ts :: limit 18000 #1': 'not a row limit: a time limit in milliseconds',
  'supabase/functions/m365-token-custody/index.ts :: limit 30000 #1': 'not a row limit: a time limit in milliseconds',
  'supabase/functions/m365-token-custody/index.ts :: limit 12000 #1': 'not a row limit: a time limit in milliseconds',
  'supabase/functions/m365-token-custody/index.ts :: limit 12000 #2': 'not a row limit: a time limit in milliseconds',
  'supabase/functions/m365-token-custody/recordFolders.ts :: isProc ? "procurement_documents" : "project_documents" #1': 'bounded: records linked to the folders of one search',
  'supabase/functions/odoo-sweep/index.ts :: external_org_bindings #1': 'bounded: one connection per organisation; revisit past 1,000 connected organisations',
  'supabase/functions/operator-org/index.ts :: org_features #1': 'bounded: feature switches of one organisation',
  'supabase/functions/telegram-notify/index.ts :: alert_send_log #1': 'bounded: one row per organisation and alert code',
};

function selfTest() {
  const bad = `export const f = () => supabase.from('things').select('*').order('id');`;
  const paged = `export const f = () => fetchAllPages((a, b) => supabase.from('things').select('*').range(a, b));
  const g = () => supabase.from('things').select('*').eq('id', x).single();
  const h = () => supabase.from('things').select('id', { count: 'exact', head: true });
  const w = () => supabase.from('things').insert(r).select().single();
  const l = () => supabase.from('things').select('*').order('id').limit(50);`;
  const o = findOffenders('x.ts', bad);
  const fails = [];
  if (o.join() !== 'x.ts :: things #1') fails.push(`offender not caught: ${o}`);
  if (findOffenders('x.ts', paged).length) fails.push('paged/bounded read flagged');
  if (compare(o, []).fresh.length !== 1) fails.push('new offender not reported');
  if (compare([], ['gone #1']).stale.length !== 1) fails.push('stale entry not reported');
  if (compare(o, o).fresh.length + compare(o, o).stale.length) fails.push('matched allowlist flagged');
  const schema = readSchema(`
  public: {
    Tables: {
      claims: {
        Relationships: []
      }
      claim_lines: {
        Relationships: [
          {
            foreignKeyName: "claim_lines_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "claims"
          }
        ]
      }
    }
    Functions: {
      many_rows: { Args: never; Returns: { id: string }[] }
      one_value: { Args: never; Returns: number }
    }
    Enums: {
    }
`);
  const found = (src) => findOffenders('x.ts', src, schema).map((k) => k.replace('x.ts :: ', '')).join();
  const cases = [
    ['a table name from a helper', "supabase.from(priceSource('things') as 'things').select('*').order('id');", "priceSource('things') #1"],
    ['a table name from a variable', "supabase.from(table).select('*');", 'table #1'],
    ['a function that returns a list', "supabase.rpc('many_rows');", 'function many_rows #1'],
    ['a function that returns one value', "supabase.rpc('one_value');", ''],
    ['a function read by page', "fetchAllPages((a, b) => supabase.rpc('many_rows').range(a, b));", ''],
    ['a function asked about groups of ids', "fetchAllByIds(ids, (group) => supabase.rpc('many_rows', { p_ids: group }));", ''],
    ['a nested list', "supabase.from('claims').select('*, lines:claim_lines(*)').limit(50);", 'nested claim_lines #1'],
    ['a nested list by its foreign key', "const S = 'lines:claim_lines!claim_lines_claim_id_fkey(id)';", 'nested claim_lines #1'],
    ['a nested count, and a parent record', "supabase.from('claims').select('claim_lines(count)').limit(5); supabase.from('claim_lines').select('claims(id)').limit(5);", ''],
    ['a completed nested list', "completeNestedLists(rows, 'lines', (p, a, b) => supabase.from('claim_lines').select('*').range(a, b)); supabase.from('claims').select('*, lines:claim_lines(*)').limit(50);", ''],
    ['a limit above the cap', "supabase.from('claims').select('id').limit(5000);", 'limit 5000 #1'],
    ['a constant above the cap', "const MAX = 1_000;\nsupabase.from('claims').select('id').limit(MAX + 1);", 'limit 1001 #1'],
    ['a read in a comment', "// supabase.from('claims').select('id');", ''],
  ];
  for (const [name, src, want] of cases) if (found(src) !== want) fails.push(`${name}: got "${found(src)}", want "${want}"`);
  const limits = (src) => findUnreportedLimits(src).join();
  const limitCases = [
    ['a fixed limit that nobody reports', "export async function list() { return supabase.from('t').select('*').limit(500); }", 'limit 500'],
    ['a constant limit that nobody reports', "const LIST_LIMIT = 200;\nexport async function list() { return supabase.from('t').select('*').limit(LIST_LIMIT); }", 'limit 200'],
    ['a limit that reads one row more', "const LIST_LIMIT = 200;\nexport async function list() { return supabase.from('t').select('*').limit(LIST_LIMIT + 1); }", ''],
    ['a limit whose function reports the cut', "export async function list() { const r = await supabase.from('t').select('*').limit(50); return { rows: r.data, truncated: r.data.length === 50 }; }", ''],
    ['a one row lookup', "export async function one() { return supabase.from('t').select('*').limit(1); }", ''],
    ['a limit that is a page size', "export async function page(limit) { return supabase.from('t').select('*').limit(limit); }", ''],
    ['a limit with a reason on its line', "export async function a() { return supabase.from('t').select('*').limit(10); // bounded: one row per stage key\n}", ''],
    ['a limit with a reason on the line above', "export async function a() {\n  // bounded: the database allows 15 rows\n  return supabase.from('t').select('*').limit(15);\n}", ''],
    ['a limit with an empty reason', "export async function a() { return supabase.from('t').select('*').limit(10); // bounded:\n}", 'limit 10'],
    ['a limit with a reason two lines above', "export async function a() {\n  // bounded: the database allows 15 rows\n  const q = supabase.from('t').select('*');\n  return q.limit(15);\n}", 'limit 15'],
    ['a limit with a one-word reason', "export async function a() { return supabase.from('t').select('*').limit(10); // bounded: ok\n}", 'limit 10'],
    ['a limit below another limit that has a reason', "export async function a() {\n  await supabase.from('t').select('*').limit(10); // bounded: one row per stage key\n  return supabase.from('u').select('*').limit(20);\n}", 'limit 20'],
    ['a limit whose reason is that a full page is refused', "const LIST_LIMIT = 1000;\nexport async function a() { return supabase.from('t').select('*').limit(LIST_LIMIT); // bounded: the check below throws when the page is full\n}", 'limit 1000'],
    ['the same reason on the line above', "export async function a() {\n  // bounded: a full page is refused below, never shown as a list\n  return supabase.from('t').select('*').limit(500);\n}", 'limit 500'],
    ['two rows read to refuse a second one', "export async function a() { return supabase.from('t').select('*').limit(2); // bounded: two rows are read to refuse a second one\n}", ''],
    ['one row more, then a throw', "const MAX = 500;\nexport async function a() {\n  const r = await supabase.from('t').select('*').limit(MAX + 1);\n  if (r.data.length > MAX) {\n    throw new Error('too many');\n  }\n  return r.data;\n}", 'limit 500'],
    ['one row more, then a throw, with a reason', "const MAX = 500;\nexport async function a() {\n  const r = await supabase.from('t').select('*').limit(MAX + 1); // bounded: one row per stage key\n  if (r.data.length > MAX) throw new Error('too many');\n  return r.data;\n}", ''],
    ['a limit with a different comment', "export async function a() { return supabase.from('t').select('*').limit(10); // it is short\n}", 'limit 10'],
    ['two functions, only the second reports', "export async function a() { return supabase.from('t').select('*').limit(10); }\nexport async function b() { return { hasMore: true, rows: await supabase.from('t').select('*').limit(10) }; }", 'limit 10'],
  ];
  for (const [name, src, want] of limitCases) if (limits(src) !== want) fails.push(`${name}: got "${limits(src)}", want "${want}"`);
  if (fails.length) { console.error('check-unpaged-reads self-test FAILED:\n  ' + fails.join('\n  ')); process.exit(1); }
  console.log('check-unpaged-reads self-test OK');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const schema = readSchema(readFileSync(resolve(REPO, TYPES), 'utf8'));
    const offenders = DIRS.flatMap((dir) => listFiles(resolve(REPO, dir))).sort()
      .flatMap((f) => findOffenders(relative(REPO, f), readFileSync(f, 'utf8'), schema));
    const reasoned = [...Object.values(BOUNDED_FUNCTIONS).flat().map((n) => `function ${n}`), ...Object.values(BOUNDED_NESTED).flat().map((n) => `nested ${n}`)];
    const whatOf = (key) => key.split(' :: ')[1].replace(/ #\d+$/, '');
    const byName = offenders.filter((k) => /^(function|nested) /.test(whatOf(k)));
    const { fresh, stale } = compare(offenders.filter((k) => !byName.includes(k)), Object.keys(ALLOWLIST));
    const named = compare(byName.map(whatOf), reasoned);
    fresh.push(...byName.filter((k) => named.fresh.includes(whatOf(k))));
    stale.push(...named.stale);
    // Second class: a fixed limit needs a report of the cut or a written `// bounded: reason`.
    for (const dir of LIMIT_DIRS) for (const f of listFiles(resolve(REPO, dir)).sort()) {
      const n = findUnreportedLimits(readFileSync(f, 'utf8')).length;
      if (n > 0) fresh.push(`${relative(REPO, f)} :: ${n} unreported limit(s)`);
    }
    if (fresh.length || stale.length) {
      for (const k of fresh) console.error(`UNPAGED READ: ${k}\n  add .range()/.limit()/pagedRead (or allowlist with a reason if provably bounded).\n  For a fixed .limit(n): read every page, read one row more (.limit(n + 1)) and report that the list is cut, or write "// bounded: <what enforces it>" on the line.`);
      for (const k of stale) console.error(`STALE ALLOWLIST ENTRY: ${k}\n  no longer an offender; remove it`);
      process.exit(1);
    }
    console.log(`check-unpaged-reads OK (${offenders.length} with a written reason, 0 unreported limits)`);
  }
}
