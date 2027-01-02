// Catalogue and seed resolver from the 29 November route sweep.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const OUT = process.env.PERF_OUTPUT;
const DB_URL = process.env.PERF_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
if (!['localhost', '127.0.0.1'].includes(new URL(DB_URL).hostname)) throw new Error('local database only');

function sql(q) {
  return execFileSync('psql', [DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim().split('\n')[0] ?? '';
}
export function resolveIds() {
  const f = path.join(OUT, 'ids.json');
  const ids = {
    // the large-org project with the most work orders (30 field projects carry 10 each, 1,000 tasks each)
    project: sql("select p.id from projects p join work_orders w on w.project_id=p.id group by p.id order by count(*) desc, p.id limit 1"),
    seedProject: sql("select id from projects where code not like 'LG-%' and archived_at is null order by created_at limit 1"),
    procurement: sql('select procurement_id from purchase_orders group by 1 order by count(*) desc, 1 limit 1'),
    po: sql('select id from purchase_orders order by id limit 1'),
    poProcurement: sql('select procurement_id from purchase_orders order by id limit 1'),
    company: sql('select id from companies order by created_at, id limit 1'),
    contact: sql('select id from contacts order by id limit 1'),
    incident: sql('select id from incident_reports order by id limit 1'),
    meeting: sql('select id from meetings order by id limit 1'),
    claim: sql('select id from expense_claims order by id limit 1'),
    mr: sql('select id from material_requests order by created_at, id limit 1'),
    wo: sql('select id from work_orders order by id limit 1'),
    safetyDay: sql('select id from safety_days order by id limit 1'),
    imprest: sql('select id from imprest_floats order by id limit 1'),
    asset: sql('select id from equipment_assets order by id limit 1'),
    siteReport: sql('select id from daily_site_reports order by id limit 1'),
    qcr: sql('select id from quantity_change_requests order by id limit 1'),
    cert: sql('select id from subcontract_certificates order by id limit 1'),
    person: sql('select id from people order by id limit 1'),
    invoice: sql('select id from sales_invoices order by id limit 1'),
    receipt: sql('select id from incoming_payments order by id limit 1'),
    view: sql('select id from user_views order by id limit 1'),
    stockDoc: sql("select id from stock_documents order by id limit 1"),
    stockDocDraft: sql("select id from stock_documents where status='Draft' order by id limit 1"),
    transfer: sql('select id from stock_transfers order by id limit 1'),
    woTransfer: sql('select id from stock_wo_transfers order by id limit 1'),
    paymentRequest: sql("select id from payment_requests where status = 'waiting' order by sent_at desc, id limit 1"),
    paymentList: sql('select list_id from payment_list_lines group by 1 order by count(*) desc, 1 limit 1'),
  };
  writeFileSync(f, JSON.stringify(ids, null, 1));
  return ids;
}

/** Every route a signed-in person can open (App.tsx appRouteConfig + preload rules). Legacy redirect-only paths
 * (/home, /reports, /sales-invoices, /incoming-payments, /revenue-by-project, /financial-statements, /sales/:id) are
 * left out: they measure their target. Clearance and expiring-document aliases are catalogued at their canonical paths.
 * A detail route with no seed row is listed with id=null and is not measured. */
export function buildRoutes(id) {
  const R = [];
  const add = (p, label = p, ...needs) => R.push({ path: p, label, missing: needs.length > 0 && !needs[0] });
  for (const p of ['/', '/my', '/projects', '/projects/new', '/projects/work-in-hand', '/sales', '/procurement', '/procurement/new', '/payment-requests', '/payment-requests/new',
    '/purchase-types/settings', '/equipment-plans', '/equipment-plans/settings', '/timesheets', '/timesheets/review', '/approvals',
    '/companies', '/contacts', '/incidents', '/incidents/closing-time', '/my-tasks', '/calendar', '/meetings', '/meetings/new',
    '/expenses', '/expenses/new', '/material-requests', '/material-requests/new', '/material-requests/settings', '/work-orders',
    '/safety', '/imprest', '/equipment', '/equipment/assets', '/expiring-documents', '/equipment/availability', '/site-reports',
    '/site-reports/crews', '/daily-sales', '/quantity-changes', '/crews', '/leave', '/subcontract-certificates',
    '/administration/users', '/administration/people', '/clearance', '/administration/integrations',
    '/administration/accounting', '/administration/projects', '/administration/credits', '/administration/exchange-rates',
    '/administration/labour-cost', '/administration/cost-attribution', '/administration/usage', '/administration/features', '/administration/terminology',
    '/administration/modules', '/administration/plan', '/administration/document-types', '/administration/document-categories',
    '/administration/scheduled-reports', '/administration/all-settings',
    '/finance', '/finance/receivables', '/finance/billing-board', '/finance/billing-plan', '/finance/payables', '/finance/payment-lists', '/finance/reports',
    '/finance/work-in-hand', '/finance/opening-balances', '/finance/statements', '/journals', '/erp-purchases', '/integrations',
    '/views', '/views/new', '/settings/profile',
    '/master-data/product', '/master-data/warehouse', '/master-data/account',
    '/stock', '/stock/setup', '/stock/documents', '/stock/ledger', '/stock/reorder', '/stock/transfers', '/stock/transfers/new',
    '/stock/work-order-transfer', '/stock/usage-standards', '/stock/at-risk', '/stock/opening',
    '/stock/new/receive', '/stock/new/issue', '/stock/new/return', '/stock/new/transfer',
  ]) add(p);
  const project = id.project;
  for (const t of ['overview', 'orders', 'budget', 'procurement', 'tasks', 'contract', 'materials', 'documents', 'activity']) {
    add(`/projects/${project}/${t}`, `/projects/:projectId/${t}`, project);
  }
  add(`/projects/${id.seedProject}/overview`, '/projects/:projectId/overview (seed demo project)', id.seedProject);
  for (const t of ['', '/items', '/quotes', '/files', '/details']) add(`/procurement/${id.procurement}${t}`, `/procurement/:procurementId${t}`, id.procurement);
  add(`/procurement/${id.poProcurement}/purchase-orders/${id.po}/print`, '/procurement/:procurementId/purchase-orders/:orderId/print', id.po);
  const D = [
    ['/companies/', id.company, ':companyId'], ['/contacts/', id.contact, ':contactId'], ['/incidents/', id.incident, ':incidentId'],
    ['/meetings/', id.meeting, ':meetingId'], ['/expenses/', id.claim, ':claimId'], ['/material-requests/', id.mr, ':requestId'],
    ['/work-orders/', id.wo, ':id'], ['/safety-days/', id.safetyDay, ':dayId'], ['/imprest/', id.imprest, ':floatId'],
    ['/equipment/assets/', id.asset, ':assetId'], ['/site-reports/', id.siteReport, ':reportId'],
    ['/quantity-changes/', id.qcr, ':requestId'], ['/subcontract-certificates/', id.cert, ':certificateId'],
    ['/people/', id.person, ':personId'], ['/clearance/', id.person, ':personId'],
    ['/sales-invoices/', id.invoice, ':invoiceId'], ['/incoming-payments/', id.receipt, ':receiptId'],
    ['/views/', id.view, ':viewId'], ['/stock/documents/', id.stockDoc, ':documentId'],
    ['/stock/transfers/', id.transfer, ':transferId'], ['/stock/work-order-transfer/', id.woTransfer, ':transferId'],
    ['/payment-requests/', id.paymentRequest, ':id'], ['/finance/payment-lists/', id.paymentList, ':id'],
  ];
  for (const [prefix, v, param] of D) add(`${prefix}${v || 'NO-SEED-ROW'}`, `${prefix}${param}`, v);
  add(`/material-requests/${id.mr}/edit`, '/material-requests/:requestId/edit', id.mr);
  add(`/material-requests/${id.mr}/delivery-note`, '/material-requests/:requestId/delivery-note', id.mr);
  add(`/work-orders/${id.wo}/material-completion`, '/work-orders/:id/material-completion', id.wo);
  add(`/views/${id.view}/edit`, '/views/:viewId/edit', id.view);
  add(`/stock/documents/${id.stockDocDraft || 'NO-SEED-ROW'}/edit`, '/stock/documents/:documentId/edit', id.stockDocDraft);
  return R;
}
