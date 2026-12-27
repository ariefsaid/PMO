import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';

const routeSweepFile = fileURLToPath(new URL('./route-sweep.mjs', import.meta.url));
const routeSweepSource = readFileSync(routeSweepFile, 'utf8');

function isolatedFunction(source, signature, expressionPrefix = '') {
  const match = source.match(new RegExp(`${expressionPrefix}function ${signature} \\{[\\s\\S]*?\\n\\}`, 'u'));
  assert.ok(match, `route-sweep.mjs must define ${signature}`);
  return match[0].replace(/^export function/u, 'function');
}

const buildRoutes = runInNewContext(`(${isolatedFunction(routeSweepSource, 'buildRoutes\\(id\\)', 'export ')})`);
const resolveIdsSource = isolatedFunction(routeSweepSource, 'resolveIds\\(\\)');

const ids = {
  project: 'project-1', seedProject: 'seed-project-1', procurement: 'procurement-1', po: 'purchase-order-1',
  poProcurement: 'po-procurement-1', company: 'company-1', vendorCompany: 'vendor-company-1', contact: 'contact-1',
  incident: 'incident-1', meeting: 'meeting-1', task: 'task-1', claim: 'claim-1', mr: 'request-1', wo: 'work-order-1',
  safetyDay: 'safety-day-1', imprest: 'imprest-1', asset: 'asset-1', siteReport: 'site-report-1', qcr: 'qcr-1',
  cert: 'certificate-1', person: 'person-1', invoice: 'invoice-1', receipt: 'receipt-1', view: 'view-1',
  stockDoc: 'stock-document-1', stockDocDraft: 'draft-document-1', transfer: 'transfer-1', woTransfer: 'wo-transfer-1',
};

const routesFor = (fixtureIds = ids) => Array.from(buildRoutes(fixtureIds));
const pathSetFor = (fixtureIds = ids) => new Set(routesFor(fixtureIds).map(({ path: routePath }) => routePath));

test('the signed-in route inventory samples the registered default, tab, and detail destinations', () => {
  const paths = pathSetFor();
  const expected = [
    `/projects/${ids.project}`,
    `/projects/${ids.project}/issues`,
    `/companies/${ids.company}/contacts`,
    `/companies/${ids.company}/projects`,
    `/companies/${ids.vendorCompany}/procurement`,
    `/contacts/${ids.contact}/meetings`,
    `/incidents/${ids.incident}/tasks`,
    `/incidents/${ids.incident}/photos`,
    `/tasks/${ids.task}`,
    ...['billing', 'boq', 'margin', 'schedule', 'stock', 'team', 'work-orders'].map((tab) => `/projects/${ids.project}/${tab}`),
    '/administration/stock-transfers',
    `/meetings/${ids.meeting}/minutes`,
    `/meetings/${ids.meeting}/actionitems`,
    ...['scope', 'cost', 'billing', 'material', 'checks', 'documents', 'issues', 'tasks', 'history', 'plan'].map((area) => `/work-orders/${ids.wo}/${area}`),
    '/expiring-documents',
    '/people',
    '/clearance',
    `/clearance/${ids.person}`,
    '/finance/receivables/invoices',
    '/finance/receivables/payments',
    '/stock/materials',
    `/stock/transfers/${ids.transfer}/print`,
    '/my',
    `/stock/transfers/${ids.transfer}`,
    '/settings/profile',
  ];

  for (const expectedPath of expected) assert.ok(paths.has(expectedPath), `missing route sample ${expectedPath}`);
});

test('route labels stay distinct while the seed demo project keeps its explanation', () => {
  const routes = routesFor();
  const labels = routes.map(({ label }) => label);
  assert.equal(new Set(labels).size, labels.length, 'each measured route has a distinct label');
  assert.ok(labels.includes('/projects/:projectId/overview (seed demo project)'));
});

test('missing fixture IDs use a marked sentinel path instead of the string undefined', () => {
  const routes = routesFor({});
  for (const route of routes) {
    assert.equal(route.path.includes('undefined'), false, `${route.label} must not interpolate undefined`);
    if (route.path.includes('NO-SEED-ROW')) assert.equal(route.missing, true, `${route.label} must be skipped without a fixture`);
  }
  assert.equal(routes.some(({ path: routePath }) => routePath.includes('NO-SEED-ROW') && routePath.includes('undefined')), false);
});

test('resolveIds selects a task and a vendor company for nested read-only route samples', () => {
  const queries = [];
  let saved;
  const resolveIds = runInNewContext(`(${resolveIdsSource})`, {
    OUT: '/private-output',
    path: { join: (...parts) => parts.join('/') },
    existsSync: () => false,
    readFileSync: () => { throw new Error('unexpected cache read'); },
    writeFileSync: (_file, content) => { saved = JSON.parse(content); },
    sql: (query) => { queries.push(query); return `fixture-${queries.length}`; },
  });

  const resolved = resolveIds();
  assert.equal(resolved.task, saved.task);
  assert.equal(resolved.vendorCompany, saved.vendorCompany);
  assert.ok(queries.some((query) => /from tasks\b/u.test(query)), 'the detail route has a task fixture query');
  assert.ok(queries.some((query) => /from companies\b/u.test(query) && /type\s*=\s*'Vendor'/u.test(query)), 'the procurement tab has a Vendor fixture query');
  assert.ok(queries.every((query) => /^\s*select\b/iu.test(query)), 'fixture lookup stays read-only');
});

test('resolveIds refreshes a cached fixture file created before the new route IDs existed', () => {
  const queries = [];
  let saved;
  const legacyIds = { project: 'old-project', company: 'old-company' };
  const resolveIds = runInNewContext(`(${resolveIdsSource})`, {
    OUT: '/private-output',
    path: { join: (...parts) => parts.join('/') },
    existsSync: () => true,
    readFileSync: () => JSON.stringify(legacyIds),
    writeFileSync: (_file, content) => { saved = JSON.parse(content); },
    sql: (query) => { queries.push(query); return `fixture-${queries.length}`; },
  });

  const resolved = resolveIds();
  assert.ok(resolved.task, 'the task fixture is added to the cached inventory');
  assert.ok(resolved.vendorCompany, 'the Vendor fixture is added to the cached inventory');
  assert.ok(queries.length > 0, 'a stale cache triggers fresh read-only fixture lookups');
  assert.deepEqual(JSON.parse(JSON.stringify(resolved)), saved);
});
