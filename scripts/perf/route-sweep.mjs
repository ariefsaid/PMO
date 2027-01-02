#!/usr/bin/env node
/* global document, getComputedStyle, innerHeight, innerWidth, location, window -- page.evaluate bodies run in the browser */
// Route sweep (#3018, issue 1129 speed round). LOCAL ONLY: drives a production build (vite build + vite preview)
// against the local Supabase stack seeded with scripts/perf/large-org-seed.sql + large-org-field-seed.sql, and records for
// every route a role can open: API reads started on open, peak reads in flight, time to first content, time to settled,
// unthrottled and at 4x CPU + Fast 4G. Measurement only; it changes no app code.
//
//   scripts/with-db-lock.sh node scripts/perf/route-sweep.mjs probe   [--roles a,b] [--routes frag]
//   scripts/with-db-lock.sh node scripts/perf/route-sweep.mjs measure [--roles a,b] [--routes frag | --route exact] [--runs 3]
//   node scripts/perf/route-sweep.mjs report [--runs 3] (writes the markdown tables from the recorded results)
//
// A probe or measure exception is appended to errors.jsonl (first message line, no query strings, tokens or headers).
// A rerun attempts that pair again; the report counts it as failed until a pass for it is recorded.
//
// Env: PERF_URL (default http://127.0.0.1:4173), PERF_OUTPUT (private directory OUTSIDE tracked files; default
// docs/private/perf/route-sweep, git-ignored), PERF_DB_URL (local only; resolves the record ids), PERF_PASSWORD (local seed password).
//
// Definitions (kept identical across every route so the table is comparable):
//  * read      = a fetch to the Supabase origin that is not /auth/v1 (table reads, rpc calls, edge functions, storage).
//  * peak      = the most reads in flight at once, counted from navigation start until settled.
//  * feedback  = the first visible [data-loading-feedback] cue.
//  * useful    = the first visible, ready [data-first-content] marker plus the visible main heading. Activity requires
//                the ready record-history marker inside its visible dialog; a heading behind the drawer cannot pass.
//                Unmarked pages retain firstViewport for comparison; a lone heading is not useful content.
//  * action    = on Activity, first time its Changes button is visible/enabled, verified by a reversible click after settle.
//  * settled   = the last read finish or DOM childList change after the configured quiet window with no read in flight
//                (PERF_QUIET, default 800 ms; capped at 30 s), preserving the established report definition.
//  * 4x        = CPU 4x + latency 165 ms, 1,012,500 B/s down, 168,750 B/s up (README's Fast 4G), HTTP cache disabled.
import { routeSweepObserver } from './route-sweep-observer.mjs';
import { isActivityRoute, verifyActivityInteraction } from './activity-interaction.mjs';
import { buildReport, recordError } from './route-sweep-report.mjs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.length < 3 || process.argv.includes('--help') || process.argv.includes('-h')) {
  console.log(`usage: node scripts/perf/route-sweep.mjs <command> [options]

commands:
  probe     check each role can open each route (needs a running local build and seeded stack)
  measure   time each role-route pair, 1x and 4x CPU throttled (--runs N, default 3)
  report    write table.md from recorded results: every listed pair, its run counts, failures and coverage
            (--runs N is the run count a complete pair needs, default 3)
  analyze   per-route cause summary for the slowest rows (--top N, default 15)

options:
  --roles a,b     subset of admin, executive, finance, pm, engineer, field
  --routes frag   only routes whose path or label contains frag
  --route a,b     only routes whose path or label is exactly a or b (e.g. /approvals, /work-orders/:id/material)
  --runs N        repetitions for measure
  --mode 1x|4x    measure only this mode (default both)
  --shard i/n     measure only part i of n (1/3, 2/3, 3/3), to run parts at the same time
  --top N         rows for analyze

env: PERF_URL (default http://127.0.0.1:4173), PERF_OUTPUT (default docs/private/perf/route-sweep, untracked),
     PERF_DB_URL, PERF_PASSWORD (local seed only). probe and measure must run under scripts/with-db-lock.sh.`);
  process.exit(0);
}
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { chromium } = createRequire(path.join(ROOT, 'pmo-portal/package.json'))('@playwright/test');

const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (name, dflt) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : dflt; };
const BASE = (process.env.PERF_URL ?? 'http://127.0.0.1:4173').replace(/\/$/u, '');
const OUT = process.env.PERF_OUTPUT ?? path.join(ROOT, 'docs/private/perf/route-sweep');
const PASSWORD = process.env.PERF_PASSWORD ?? 'Passw0rd!dev';
const DB_URL = process.env.PERF_DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres';
const QUIET = Number(process.env.PERF_QUIET ?? 800);
const SETTLE_CAP_MS = 30000;
const MILESTONE_VERSION = 2;
const VIEWPORT = process.env.PERF_PHONE === '1' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
// https: serve-dist.mjs speaks HTTP/2 over TLS with a throwaway certificate (#3617), so the contexts ignore certificate errors.
if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/u.test(BASE)) { console.error('local base only'); process.exit(2); }
mkdirSync(OUT, { recursive: true });

export const ROLES = {
  admin: 'admin@acme.test',
  executive: 'exec@acme.test',
  finance: 'finance@acme.test',
  pm: 'pm@acme.test',
  engineer: 'engineer@acme.test',
  field: 'lf-field_user-1@perf.test',
};

function sql(q) {
  return execFileSync('psql', [DB_URL, '-At', '-c', q], { encoding: 'utf8' }).trim().split('\n')[0] ?? '';
}
function resolveIds() {
  const f = path.join(OUT, 'ids.json');
  if (existsSync(f)) {
    const cached = JSON.parse(readFileSync(f, 'utf8'));
    // Older local inventories predate these direct-link samples. Refresh
    // once when a key is absent so buildRoutes never interpolates undefined.
    if (['task', 'vendorCompany', 'paymentRequest', 'paymentList'].every((key) => Object.hasOwn(cached, key))) return cached;
  }
  const ids = {
    // the large-org project with the most work orders (30 field projects carry 10 each, 1,000 tasks each)
    project: sql("select p.id from projects p join work_orders w on w.project_id=p.id group by p.id order by count(*) desc, p.id limit 1"),
    seedProject: sql("select id from projects where code not like 'LG-%' and archived_at is null order by created_at limit 1"),
    opportunity: sql("select id from projects where status='Leads' and archived_at is null order by created_at, id limit 1"),
    procurement: sql('select procurement_id from purchase_orders group by 1 order by count(*) desc, 1 limit 1'),
    po: sql('select id from purchase_orders order by id limit 1'),
    poProcurement: sql('select procurement_id from purchase_orders order by id limit 1'),
    company: sql('select id from companies order by created_at, id limit 1'),
    vendorCompany: sql("select id from companies where type='Vendor' and archived_at is null order by created_at, id limit 1"),
    contact: sql('select id from contacts order by id limit 1'),
    incident: sql('select id from incident_reports order by id limit 1'),
    meeting: sql('select id from meetings order by id limit 1'),
    task: sql('select id from tasks where archived_at is null order by created_at, id limit 1'),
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
 * left out: they measure their target. A detail route with no seed row is listed with id=null and is not measured. */
export function buildRoutes(id) {
  const R = [];
  const add = (p, label = p, needs) => R.push({ path: p, label, missing: needs !== undefined && !needs });
  for (const p of ['/', '/my', '/projects', '/projects/new', '/projects/work-in-hand', '/sales', '/procurement', '/procurement/new', '/payment-requests', '/payment-requests/new',
    '/purchase-types/settings', '/equipment-plans', '/equipment-plans/settings', '/timesheets', '/timesheets/review', '/approvals',
    '/companies', '/contacts', '/incidents', '/incidents/closing-time', '/my-tasks', '/calendar', '/meetings', '/meetings/new',
    '/expenses', '/expenses/new', '/material-requests', '/material-requests/new', '/material-requests/settings', '/work-orders',
    '/safety', '/imprest', '/equipment', '/equipment/assets', '/equipment/expiring', '/expiring-documents', '/equipment/availability', '/site-reports',
    '/site-reports/crews', '/quantity-changes', '/crews', '/people', '/leave', '/clearance', '/subcontract-certificates',
    '/administration/users', '/administration/people', '/administration/clearance', '/administration/integrations',
    '/administration/accounting', '/administration/projects', '/administration/credits', '/administration/exchange-rates',
    '/administration/labour-cost', '/administration/cost-attribution', '/administration/usage', '/administration/features', '/administration/terminology',
    '/administration/modules', '/administration/plan', '/administration/document-types', '/administration/document-categories',
    '/administration/scheduled-reports', '/administration/all-settings',
    '/administration', '/administration/email-notifications', '/administration/equipment-plan', '/administration/equipment-targets',
    '/administration/leave-phone', '/administration/material-requests', '/administration/purchase-types', '/administration/quantity-limit',
    '/administration/roles', '/administration/setup-workflows', '/administration/site-clearance', '/administration/stock-receiving',
    '/administration/stock-transfers', '/administration/task-templates', '/master-data/companies',
    '/finance', '/finance/receivables', '/finance/receivables/invoices', '/finance/receivables/payments', '/finance/billing-board', '/finance/billing-plan', '/finance/payables', '/finance/payment-lists', '/finance/reports',
    '/finance/work-in-hand', '/finance/opening-balances', '/finance/statements', '/journals', '/erp-purchases', '/integrations',
    '/views', '/views/new', '/settings/profile',
    '/master-data/product', '/master-data/warehouse', '/master-data/account',
    '/stock', '/stock/materials', '/stock/setup', '/stock/documents', '/stock/ledger', '/stock/reorder', '/stock/transfers', '/stock/transfers/new',
    '/stock/work-order-transfer', '/stock/usage-standards', '/stock/at-risk', '/stock/opening',
    '/stock/new/receive', '/stock/new/issue', '/stock/new/return', '/stock/new/transfer',
  ]) add(p);
  const project = id.project;
  add(`/projects/${project || 'NO-SEED-ROW'}`, '/projects/:projectId', Boolean(project));
  for (const t of ['overview', 'orders', 'budget', 'procurement', 'tasks', 'issues', 'contract', 'materials', 'documents', 'activity',
    'billing', 'boq', 'margin', 'schedule', 'stock', 'team', 'work-orders']) {
    add(`/projects/${project || 'NO-SEED-ROW'}/${t}`, `/projects/:projectId/${t}`, Boolean(project));
  }
  add(`/projects/${id.seedProject || 'NO-SEED-ROW'}/overview`, '/projects/:projectId/overview (seed demo project)', Boolean(id.seedProject));
  add(`/sales/${id.opportunity || 'NO-SEED-ROW'}`, '/sales/:opportunityId', Boolean(id.opportunity));
  const procurement = id.procurement;
  for (const t of ['', '/items', '/quotes', '/files', '/details', '/orders', '/receipts', '/invoices']) {
    add(`/procurement/${procurement || 'NO-SEED-ROW'}${t}`, `/procurement/:procurementId${t}`, Boolean(procurement));
  }
  add(`/procurement/${id.poProcurement || 'NO-SEED-ROW'}/purchase-orders/${id.po || 'NO-SEED-ROW'}/print`, '/procurement/:procurementId/purchase-orders/:orderId/print', Boolean(id.poProcurement && id.po));
  add(`/companies/${id.company || 'NO-SEED-ROW'}/contacts`, '/companies/:companyId/contacts', Boolean(id.company));
  add(`/companies/${id.company || 'NO-SEED-ROW'}/projects`, '/companies/:companyId/projects', Boolean(id.company));
  add(`/companies/${id.vendorCompany || 'NO-SEED-ROW'}/procurement`, '/companies/:companyId/procurement', Boolean(id.vendorCompany));
  add(`/companies/${id.company || 'NO-SEED-ROW'}/purchases`, '/companies/:companyId/purchases', Boolean(id.company));
  add(`/companies/${id.company || 'NO-SEED-ROW'}/activity`, '/companies/:companyId/activity', Boolean(id.company));
  add(`/contacts/${id.contact || 'NO-SEED-ROW'}/activity`, '/contacts/:contactId/activity', Boolean(id.contact));
  add(`/incidents/${id.incident || 'NO-SEED-ROW'}/investigation`, '/incidents/:incidentId/investigation', Boolean(id.incident));
  add(`/meetings/${id.meeting || 'NO-SEED-ROW'}/actions`, '/meetings/:meetingId/actions', Boolean(id.meeting));
  add(`/contacts/${id.contact || 'NO-SEED-ROW'}/meetings`, '/contacts/:contactId/meetings', Boolean(id.contact));
  add(`/incidents/${id.incident || 'NO-SEED-ROW'}/tasks`, '/incidents/:incidentId/tasks', Boolean(id.incident));
  add(`/incidents/${id.incident || 'NO-SEED-ROW'}/photos`, '/incidents/:incidentId/photos', Boolean(id.incident));
  add(`/tasks/${id.task || 'NO-SEED-ROW'}`, '/tasks/:id', Boolean(id.task));
  add(`/meetings/${id.meeting || 'NO-SEED-ROW'}/minutes`, '/meetings/:meetingId/minutes', Boolean(id.meeting));
  add(`/meetings/${id.meeting || 'NO-SEED-ROW'}/actionitems`, '/meetings/:meetingId/actionitems', Boolean(id.meeting));
  const D = [
    ['/companies/', id.company, ':companyId'], ['/contacts/', id.contact, ':contactId'], ['/incidents/', id.incident, ':incidentId'],
    ['/meetings/', id.meeting, ':meetingId'], ['/expenses/', id.claim, ':claimId'], ['/material-requests/', id.mr, ':requestId'],
    ['/work-orders/', id.wo, ':id'], ['/safety-days/', id.safetyDay, ':dayId'], ['/imprest/', id.imprest, ':floatId'],
    ['/equipment/assets/', id.asset, ':assetId'], ['/site-reports/', id.siteReport, ':reportId'],
    ['/quantity-changes/', id.qcr, ':requestId'], ['/subcontract-certificates/', id.cert, ':certificateId'],
    ['/people/', id.person, ':personId'], ['/administration/clearance/', id.person, ':personId'],
    ['/sales-invoices/', id.invoice, ':invoiceId'], ['/incoming-payments/', id.receipt, ':receiptId'],
    ['/views/', id.view, ':viewId'], ['/stock/documents/', id.stockDoc, ':documentId'],
    ['/stock/transfers/', id.transfer, ':transferId'], ['/stock/work-order-transfer/', id.woTransfer, ':transferId'],
    ['/payment-requests/', id.paymentRequest, ':id'], ['/finance/payment-lists/', id.paymentList, ':id'],
  ];
  for (const [prefix, v, param] of D) add(`${prefix}${v || 'NO-SEED-ROW'}`, `${prefix}${param}`, Boolean(v));
  add(`/clearance/${id.person || 'NO-SEED-ROW'}`, '/clearance/:personId', Boolean(id.person));
  for (const area of ['scope', 'cost', 'billing', 'material', 'checks', 'documents', 'issues', 'tasks', 'history', 'plan']) {
    add(`/work-orders/${id.wo || 'NO-SEED-ROW'}/${area}`, `/work-orders/:id/${area}`, Boolean(id.wo));
  }
  add(`/stock/transfers/${id.transfer || 'NO-SEED-ROW'}/print`, '/stock/transfers/:transferId/print', Boolean(id.transfer));
  add(`/material-requests/${id.mr || 'NO-SEED-ROW'}/edit`, '/material-requests/:requestId/edit', Boolean(id.mr));
  add(`/material-requests/${id.mr || 'NO-SEED-ROW'}/delivery-note`, '/material-requests/:requestId/delivery-note', Boolean(id.mr));
  add(`/work-orders/${id.wo || 'NO-SEED-ROW'}/material-completion`, '/work-orders/:id/material-completion', Boolean(id.wo));
  add(`/views/${id.view || 'NO-SEED-ROW'}/edit`, '/views/:viewId/edit', Boolean(id.view));
  add(`/stock/documents/${id.stockDocDraft || 'NO-SEED-ROW'}/edit`, '/stock/documents/:documentId/edit', Boolean(id.stockDocDraft));
  return R;
}

// ---- in-page instrumentation -------------------------------------------------------------------------------------
const INIT = routeSweepObserver();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = ['probe', 'measure'].includes(cmd) ? await chromium.launch({ headless: true }) : null;
const sessions = {};
async function stateFor(role) {
  const cur = sessions[role];
  if (cur && Date.now() - cur.at < 20 * 60 * 1000) return cur.state;
  const ctx = await browser.newContext({ viewport: VIEWPORT, ignoreHTTPSErrors: true });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/login`);
  await page.getByLabel(/email/i).fill(ROLES[role]);
  await page.getByLabel(/password/i).fill(PASSWORD);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 60000 });
  await page.waitForLoadState('networkidle').catch(() => {});
  const state = await ctx.storageState();
  await ctx.close();
  sessions[role] = { at: Date.now(), state };
  return state;
}

async function loadOnce(role, route, throttled) {
  const state = await stateFor(role);
  const ctx = await browser.newContext({ storageState: state, viewport: VIEWPORT, locale: 'en-US', timezoneId: 'UTC', serviceWorkers: 'block', ignoreHTTPSErrors: true });
  try {
    await ctx.addInitScript(INIT);
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttled ? 4 : 1 });
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false, latency: throttled ? 165 : 0, downloadThroughput: throttled ? 1012500 : -1, uploadThroughput: throttled ? 168750 : -1,
    });
    const t0 = Date.now();
    await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch((e) => { throw e; });
    let capped = false;
    for (;;) {
      await sleep(150);
      if (Date.now() - t0 > SETTLE_CAP_MS) { capped = true; break; }
      const s = await page.evaluate(() => { const S = window.__sw; return { now: performance.now(), inflight: S.inflight, lastApi: S.lastApi, lastMut: S.lastMut, drawn: S.firstViewport !== null || S.heading === null }; }).catch(() => null);
      if (!s) continue;
      const last = Math.max(s.lastApi, s.lastMut);
      // A slow drawing holds the page still too: one that still says it is loading gets longer to show its content.
      if (s.inflight === 0 && s.now - last >= (s.drawn ? QUIET : Math.max(QUIET, 4000)) && s.now > 600) break;
      if (Date.now() - t0 > SETTLE_CAP_MS) { capped = true; break; }
    }
    if (page.isClosed()) throw new Error('page closed');
    const d = await page.evaluate(() => {
      const S = window.__sw;
      const main = document.querySelector('main');
      const activityRoute = /^\/projects\/[^/]+\/(?:activity|history)\/?$/u.test(location.pathname);
      const history = document.querySelector('[role="dialog"] [data-testid="record-history"]');
      const dialog = history?.closest('[role="dialog"]') ?? null;
      const visible = (el) => {
        if (!el?.isConnected || el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
        for (let node = el; node && node.nodeType === 1; node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
        }
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
      };
      return {
        S: { reads: S.reads, peak: S.peak, lastApi: S.lastApi, lastMut: S.lastMut, shell: S.shell, heading: S.heading, first: S.first, firstFeedback: S.firstFeedback, firstUsefulContent: S.firstUsefulContent, firstContentError: S.firstContentError, firstInteractionReady: S.firstInteractionReady, firstViewport: S.firstViewport, drawerVisible: S.drawerVisible },
        activityRoute,
        activityDrawerVisible: activityRoute ? Boolean(dialog && visible(dialog)) : null,
        activityHistoryMarkerPresent: activityRoute ? Boolean(history?.hasAttribute('data-first-content')) : null,
        activityHistoryVisible: activityRoute ? Boolean(history && visible(history)) : null,
        activityHistoryState: activityRoute ? history?.getAttribute('data-first-content') ?? null : null,
        path: location.pathname, text: (main?.innerText || document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 200),
        h1: document.querySelector('main h1:not(.sr-only)')?.textContent?.trim() ?? null,
        // #3617: the protocol (h2 on the HTTP/2 file server) and the script files this open fetched.
        protocol: performance.getEntriesByType('navigation')[0]?.nextHopProtocol ?? null,
        scripts: performance.getEntriesByType('resource').filter((entry) => entry.initiatorType === 'script' || /\.js(\?|$)/u.test(entry.name)).length,
      };
    });
    const settled = Math.max(d.S.lastApi, d.S.lastMut);
    const tally = {};
    for (const r of d.S.reads) { const k = `${r.m} ${r.u.split('?')[0]}`; (tally[k] ??= { n: 0, ms: 0 }); tally[k].n++; tally[k].ms += (r.e ?? settled) - r.s; }
    const interaction = await verifyActivityInteraction(page, route, { ...d, firstInteractionReady: d.S.firstInteractionReady });
    return {
      measurementVersion: MILESTONE_VERSION,
      readsBeforeViewport: d.S.firstViewport === null ? null : d.S.reads.filter((r) => r.s <= d.S.firstViewport).length,
      firstFeedback: d.S.firstFeedback, firstUsefulContent: d.S.firstUsefulContent, firstContentError: d.S.firstContentError,
      firstInteractionReady: d.S.firstInteractionReady, firstWorkingInteraction: interaction.verified ? interaction.verifiedAt : null,
      interactionVerified: interaction.verified, interactionFailure: interaction.failure,
      firstViewport: d.S.firstViewport,
      activityDrawerVisible: d.activityDrawerVisible, activityHistoryMarkerPresent: d.activityHistoryMarkerPresent,
      activityHistoryVisible: d.activityHistoryVisible, activityHistoryState: d.activityHistoryState,
      reads: d.S.reads.length, peak: d.S.peak, first: d.S.first, heading: d.S.heading, settled: capped ? SETTLE_CAP_MS : settled, capped,
      settleQuietMs: QUIET, settleCapMs: SETTLE_CAP_MS,
      path: d.path, h1: d.h1, text: d.text, tally, protocol: d.protocol, scripts: d.scripts,
      timeline: d.S.reads.map((r) => [r.m === 'GET' ? '' : r.m[0], r.u.split('?')[0], Math.round(r.s), r.e == null ? null : Math.round(r.e), r.q]),
    };
  } finally { await ctx.close(); }
}

const selectRoles = () => (flag('roles', Object.keys(ROLES).join(',')).split(',').filter((r) => ROLES[r]));
const selectRoutes = (all) => {
  const exact = flag('route');
  if (exact) { const want = new Set(exact.split(',')); return all.filter((r) => want.has(r.path) || want.has(r.label)); }
  const f = flag('routes'); return f ? all.filter((r) => r.path.includes(f) || r.label.includes(f)) : all;
};
const jl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

const DENIED = /don'?t have access|may not have access|not found|limited to roles|can'?t be (edited|opened)|not authori[sz]ed|forbidden|access denied|tidak (memiliki|berwenang|ditemukan)/iu;
const isDenied = (p) => p.redirected || DENIED.test(p.text);
const ERRORS = path.join(OUT, 'errors.jsonl');

if (cmd === 'probe') {
  const routes = buildRoutes(resolveIds());
  const file = path.join(OUT, 'probe.jsonl');
  const done = new Set(jl(file).filter((r) => r.measurementVersion === MILESTONE_VERSION).map((r) => `${r.role}|${r.route}`));
  for (const role of selectRoles()) for (const route of selectRoutes(routes)) {
    if (route.missing || done.has(`${role}|${route.path}`)) continue;
    try {
      const r = await loadOnce(role, route.path, false);
      const redirected = r.path !== route.path.split('?')[0];
      const rec = { measurementVersion: r.measurementVersion, role, route: route.path, label: route.label, finalPath: r.path, redirected, denied: DENIED.test(r.text), h1: r.h1, text: r.text, reads: r.reads, settled: r.settled, capped: r.capped, settleQuietMs: r.settleQuietMs, settleCapMs: r.settleCapMs, first: r.first, firstViewport: r.firstViewport, firstFeedback: r.firstFeedback, firstUsefulContent: r.firstUsefulContent, firstContentError: r.firstContentError, firstInteractionReady: r.firstInteractionReady, firstWorkingInteraction: r.firstWorkingInteraction, interactionVerified: r.interactionVerified, interactionFailure: r.interactionFailure, activityDrawerVisible: r.activityDrawerVisible, activityHistoryMarkerPresent: r.activityHistoryMarkerPresent, activityHistoryVisible: r.activityHistoryVisible, activityHistoryState: r.activityHistoryState };
      appendFileSync(file, JSON.stringify(rec) + '\n');
      const ms = (n) => n == null ? 'n/a' : String(Math.round(n));
      const drawer = isActivityRoute(route.path) ? ` drawer=${r.activityDrawerVisible ? 'visible' : 'hidden'} marker=${r.activityHistoryMarkerPresent ? r.activityHistoryState ?? 'present' : 'unverified'}` : '';
      console.log(`${role.padEnd(9)} ${route.path.slice(0, 70).padEnd(70)} -> ${redirected ? r.path : 'ok'} feedback=${ms(r.firstFeedback)} useful=${ms(r.firstUsefulContent)} action=${ms(r.firstWorkingInteraction)} settled=${ms(r.settled)}${r.capped ? ' (cap)' : ''}${drawer} ${rec.denied ? 'DENIED?' : ''}`);
    } catch (e) {
      const failed = recordError(ERRORS, { version: MILESTONE_VERSION, phase: 'probe', role, route: route.path, label: route.label, error: e, secrets: [PASSWORD] });
      console.log(`${role} ${route.path} ERROR ${failed.error.slice(0, 120)}`);
    }
  }
}

if (cmd === 'measure') {
  const runs = Number(flag('runs', 3));
  const routes = buildRoutes(resolveIds());
  const byPath = new Map(routes.map((r) => [r.path, r]));
  const probe = jl(path.join(OUT, 'probe.jsonl'));
  const openable = probe.filter((p) => p.measurementVersion === MILESTONE_VERSION && !isDenied(p) && byPath.has(p.route));
  const file = path.join(OUT, 'runs.jsonl');
  const done = new Set(jl(file).filter((r) => r.measurementVersion === MILESTONE_VERSION).map((r) => `${r.role}|${r.route}|${r.mode}|${r.run}`));
  const want = new Set(selectRoles());
  const rs = selectRoutes(routes).map((r) => r.path);
  const [part, parts] = flag('shard', '1/1').split('/').map(Number);
  const modes = flag('mode') ? [flag('mode')] : ['1x', '4x'];
  for (const p of openable.filter((x) => want.has(x.role) && rs.includes(x.route)).filter((_, i) => i % parts === part - 1)) {
    for (const mode of modes) for (let run = 1; run <= runs; run++) {
      if (done.has(`${p.role}|${p.route}|${mode}|${run}`)) continue;
      try {
        const r = await loadOnce(p.role, p.route, mode === '4x');
        appendFileSync(file, JSON.stringify({ role: p.role, route: p.route, mode, run, ...r }) + '\n');
      } catch (e) {
        const failed = recordError(ERRORS, { version: MILESTONE_VERSION, phase: 'measure', role: p.role, route: p.route, label: byPath.get(p.route).label, mode, run, error: e, secrets: [PASSWORD] });
        console.log(`${p.role} ${p.route} ${mode}#${run} ERROR ${failed.error.slice(0, 120)}`);
      }
    }
    console.log(`measured ${p.role} ${p.route}`);
  }
}

if (cmd === 'report') {
  const routes = buildRoutes(resolveIds());
  const { rows, coverage: c, table } = buildReport({
    roles: selectRoles(), routes: selectRoutes(routes), expectedRuns: Number(flag('runs', 3)), version: MILESTONE_VERSION, isDenied, quiet: QUIET, cap: SETTLE_CAP_MS,
    probe: jl(path.join(OUT, 'probe.jsonl')), runs: jl(path.join(OUT, 'runs.jsonl')), errors: jl(ERRORS),
  });
  writeFileSync(path.join(OUT, 'rows.json'), JSON.stringify(rows));
  writeFileSync(path.join(OUT, 'table.md'), table);
  console.log(`${rows.length} role-route rows -> ${path.join(OUT, 'table.md')}`);
  console.log(`of ${c.listed} listed pairs: ${c.excluded} excluded, ${c.notProbed} not probed, ${c.probeFailed} probe failed, ${c.denied} denied, ${c.openable} openable (${c.complete} complete, ${c.partial} partial, ${c.notMeasured} not measured, ${c.withFailedRuns} with a failed run)`);
}

if (cmd === 'analyze') {
  // Per-route cause summary for the slowest rows: the median 4x run's reads, grouped by endpoint.
  const rows = JSON.parse(readFileSync(path.join(OUT, 'rows.json'), 'utf8'));
  const topN = Number(flag('top', 15));
  const seen = new Set();
  const out = [];
  for (const row of rows) {
    if (seen.has(row.route)) continue; // worst role per route
    seen.add(row.route);
    const runs4 = row.rs.filter((x) => x.mode === '4x').sort((a, b) => a.settled - b.settled);
    const m = runs4[runs4.length >> 1];
    if (!m) continue;
    const tl = m.timeline.map(([k, u, s, e]) => ({ k, u, s, e: e ?? m.settled }));
    const groups = {};
    for (const r of tl) { const g = (groups[r.u] ??= { n: 0, ms: 0, first: r.s, last: r.e }); g.n++; g.ms += r.e - r.s; g.first = Math.min(g.first, r.s); g.last = Math.max(g.last, r.e); }
    const ranked = Object.entries(groups).sort((a, b) => b[1].ms - a[1].ms).slice(0, 5).map(([u, g]) => `${u} x${g.n} (${Math.round(g.ms)} ms busy, ${Math.round(g.first)}-${Math.round(g.last)})`);
    const dup = Object.entries(groups).filter(([, g]) => g.n > 1).sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([u, g]) => `${u} x${g.n}`);
    const late = tl.filter((r) => m.first != null && r.s > m.first).length;
    const lastRead = [...tl].sort((a, b) => b.e - a.e)[0];
    // waterfall depth: longest chain where each read starts after the previous one finished
    const byStart = [...tl].sort((a, b) => a.s - b.s);
    const depth = []; let maxD = 0;
    for (const r of byStart) { let d = 1; for (let i = 0; i < depth.length; i++) if (depth[i].e <= r.s) d = Math.max(d, depth[i].d + 1); depth.push({ e: r.e, d }); maxD = Math.max(maxD, d); }
    out.push({ route: row.label, role: row.role, settled4: Math.round(row.settled4), first4: Math.round(row.first4 ?? -1), reads: m.reads, peak: m.peak, late, depth: maxD, lastRead: lastRead && `${lastRead.u} (${Math.round(lastRead.s)}-${Math.round(lastRead.e)})`, ranked, dup });
    if (out.length >= topN) break;
  }
  console.log(JSON.stringify(out, null, 1));
}
if (browser) await browser.close();
