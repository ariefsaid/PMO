import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readName, compareBudget, lowerBudget, measureReads, screenReady, validateRatchet, installReadObserver, expectedOutcome, measurePairs, scrollPage, selectBudgetRows, applyBaseline, validateCatalogueCoverage, reportBudget, capturedBaseline } from './read-budget-core.mjs';

test('counts sweep data endpoints, excluding auth, static and preflight', () => {
  for (const path of ['/rest/v1/projects', '/rest/v1/rpc/totals', '/functions/v1/report', '/storage/v1/object/a']) {
    assert.equal(readName(`http://127.0.0.1:54321${path}`, 'POST', 'http://127.0.0.1:54321'), path);
  }
  for (const [url, method] of [['http://127.0.0.1:54321/auth/v1/token', 'POST'], ['http://localhost:3000/app.js', 'GET'], ['http://127.0.0.1:54321/rest/v1/projects', 'OPTIONS']]) {
    assert.equal(readName(url, method, 'http://127.0.0.1:54321'), null);
  }
});
test('report mode prints target overruns and missing baselines without failing, while blocking mode fails', () => {
  const ceiling = { route: '/a', role: 'finance', first: 12, total: 30 };
  const actual = { first: 13, total: 31, names: [] };
  const report = reportBudget(actual, ceiling, false, false);
  assert.match(report.messages.join('\n'), /finance \/a.*over budget.*13.*31/i);
  assert.match(report.messages.join('\n'), /finance \/a.*no baseline/i);
  assert.equal(report.failed, false);
  assert.equal(reportBudget(actual, ceiling, false, true).failed, true);
  assert.equal(reportBudget({ first: 9, total: 20 }, ceiling, true, true).failed, false);
  assert.equal(reportBudget({ first: 8, total: 15 }, ceiling, false, true).failed, true);
});
test('the CI runner defaults to reporting and exposes the blocking switch', () => {
  const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const shell = readFileSync(new URL('./check-read-budget.sh', import.meta.url), 'utf8');
  const spec = readFileSync(new URL('../../pmo-portal/e2e/PERF-BUDGET-001-read-budget.spec.ts', import.meta.url), 'utf8');
  assert.match(ci, /continue-on-error: \$\{\{ !inputs\.read_budget_blocking \}\}/);
  assert.match(ci, /PERF_BUDGET_BLOCKING: \$\{\{ inputs\.read_budget_blocking && '1' \|\| '0' \}\}/);
  assert.match(shell, /--blocking.*PERF_BUDGET_BLOCKING=1/);
  assert.match(spec, /process\.env\.PERF_BUDGET_BLOCKING === '1'/);
});
test('a captured baseline contains actual scrolled counts and refuses incomplete sweeps', () => {
  const rows = [{ route: '/a', role: 'finance' }, { route: '/b', role: 'admin' }];
  const results = [{ ...rows[0], first: 9, total: 30 }, { ...rows[1], first: 2, total: 4 }];
  assert.deepEqual(capturedBaseline(rows, results, []), { routes: results.map((row) => ({ ...row, scrolled: true })) });
  assert.throws(() => capturedBaseline(rows, results.slice(0, 1), []), /incomplete/);
  assert.throws(() => capturedBaseline(rows, results, ['load failed']), /incomplete/);
});
test('existing routes may keep their measured ceiling but may not regress', () => {
  const ceiling = { first: 20, total: 30 };
  assert.deepEqual(compareBudget({ first: 20, total: 30, names: [] }, ceiling), []);
  assert.match(compareBudget({ first: 21, total: 30, names: ['projects'] }, ceiling).join(' '), /first=21.*20.*projects/);
  assert.match(compareBudget({ first: 20, total: 31, names: ['projects'] }, ceiling).join(' '), /total=31.*30.*projects/);
});
test('release guard checks every role for a route', () => {
  const rows = [{ route: '/projects', role: 'admin', first: 8, total: 15 }, { route: '/projects', role: 'pm', first: 9, total: 12 }];
  assert.deepEqual(selectBudgetRows(rows, { release: true }), rows);
});
test('measured baseline controls existing pairs and new pairs use the target', () => {
  const catalogue = [
    { route: '/old', role: 'admin', first: 6, total: 7, expectedOutcome: 'content' },
    { route: '/new', role: 'pm', first: 100, total: 100, expectedOutcome: 'content' },
  ];
  const result = applyBaseline(catalogue, [{ route: '/old', role: 'admin', first: 12, total: 30 }]);
  assert.deepEqual(result.map(({ route, first, total }) => ({ route, first, total })), [
    { route: '/old', first: 12, total: 30 }, { route: '/new', first: 8, total: 15 },
  ]);
  assert.deepEqual(compareBudget({ first: 12, total: 30 }, result[0]), []);
  assert.match(compareBudget({ first: 9, total: 15 }, result[1]).join(' '), /first=9/);
});
test('the route catalogue cannot silently drop a recorded role and route', () => {
  const recorded = [{ route: '/old', role: 'admin', first: 12, total: 30 }];
  assert.throws(() => validateCatalogueCoverage([], recorded), /missing.*catalogue/i);
  assert.doesNotThrow(() => validateCatalogueCoverage([{ route: '/old', role: 'admin' }, { route: '/new', role: 'pm' }], recorded));
});
test('recorded total ceiling still prevents a regression below the absolute limit', () => {
  const ceiling = { first: 8, total: 15 };
  assert.deepEqual(compareBudget({ first: 8, total: 15, names: [] }, ceiling), []);
  assert.match(compareBudget({ first: 9, total: 16, names: ['projects'] }, ceiling).join(' '), /total=16 ceiling=15.*projects/);
  assert.match(compareBudget({ first: 8, total: 12, names: [] }, { first: 8, total: 11 }).join(' '), /total=12 ceiling=11/);
  assert.throws(() => compareBudget({ first: 0, total: 0 }, { first: null, total: null }), /unmeasured/);
});
test('ratchet lowers phases independently, never raises, preserves metadata', () => {
  assert.deepEqual(lowerBudget({ route: '/', role: 'admin', first: 20, total: 30 }, { first: 12, total: 35 }), { route: '/', role: 'admin', first: 12, total: 30 });
  assert.throws(() => lowerBudget({ first: null, total: null }, { first: 1, total: 2 }), /unmeasured/);
});

import { EventEmitter } from 'node:events';
function fakePage(finish = true) {
  const page = new EventEmitter();
  page.addInitScript = async () => {};
  page.waitForTimeout = async () => {};
  page.url = () => 'http://localhost:4173/projects';
  page.evaluate = async (fn) => fn.toString().includes('__readBudget') ? 1 : fn.name === 'scrollPage' ? false : true;
  page.goto = async () => {
    const request = { resourceType: () => 'fetch', url: () => 'http://127.0.0.1:54321/rest/v1/projects', method: () => 'GET' };
    page.emit('request', request);
    if (finish) page.emit('requestfinished', request);
  };
  return page;
}

function activityReadinessFixture({
  markerState = 'ready',
  markerInsideDialog = true,
  markerRect = { left: 12, top: 24, width: 340, height: 240 },
  dialogRect = { left: 0, top: 0, width: 390, height: 844 },
  dialogStyle = { display: 'block', visibility: 'visible', opacity: '1' },
  markerStyle = { display: 'block', visibility: 'visible', opacity: '1' },
  dialogHidden = false,
  includeHiddenDialog = true,
  includeDialog = true,
  includeHistory = true,
  includeAlert = true,
} = {}) {
  const rect = ({ left, top, width, height }) => ({ left, top, width, height, right: left + width, bottom: top + height });
  const makeElement = ({ box, style, attributes = {}, hidden = false, parentElement = null } = {}) => ({
    isConnected: true,
    hidden,
    parentElement,
    _style: style,
    _attributes: attributes,
    getBoundingClientRect: () => rect(box),
    getAttribute(name) { return this._attributes[name] ?? null; },
    hasAttribute(name) { return Object.hasOwn(this._attributes, name); },
    querySelectorAll() { return []; },
  });
  const historyAttributes = { 'data-testid': 'record-history' };
  if (markerState !== null) historyAttributes['data-first-content'] = markerState;
  const history = makeElement({
    box: markerRect,
    style: markerStyle,
    attributes: historyAttributes,
  });
  const dialog = makeElement({ box: dialogRect, style: dialogStyle, hidden: dialogHidden });
  const hiddenDialog = makeElement({
    box: { left: 0, top: 0, width: 0, height: 0 },
    style: { display: 'block', visibility: 'visible', opacity: '1' },
  });
  history.parentElement = markerInsideDialog ? dialog : null;
  dialog.querySelectorAll = (selector) => selector === '[data-testid="record-history"]' && markerInsideDialog && includeHistory ? [history] : [];
  const alert = makeElement({ box: { left: 4, top: 4, width: 200, height: 30 }, style: { display: 'block', visibility: 'visible', opacity: '1' } });
  const main = {
    innerText: 'A complete project page is visible behind the Activity dialog.',
    textContent: 'A complete project page is visible behind the Activity dialog.',
    querySelectorAll(selector) {
      if (selector === '[role="alert"]') return includeAlert ? [alert] : [];
      if (selector === '[data-testid="record-history"]') return !markerInsideDialog && includeHistory ? [history] : [];
      return [];
    },
  };
  if (!markerInsideDialog) history.parentElement = main;
  return {
    main,
    dialog,
    history,
    document: {
      body: main,
      querySelector: (selector) => selector === 'main' ? main : null,
      querySelectorAll: (selector) => selector === '[role="dialog"]'
        ? [...(includeHiddenDialog ? [hiddenDialog] : []), ...(includeDialog ? [dialog] : [])]
        : [],
    },
  };
}
test('measures both phases and always removes listeners', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  assert.deepEqual(await measureReads(page, page.url(), 'http://127.0.0.1:54321'), { first: 1, total: 1, names: ['GET /rest/v1/projects'], walkSteps: 1 });
  assert.equal(page.listenerCount('request'), 0);
});
test('unfinished reads fail rather than supplying a low ceiling', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage(false);
  await assert.rejects(measureReads(page, page.url(), 'http://127.0.0.1:54321'), /did not settle/);
  assert.equal(page.listenerCount('requestfailed'), 0);
});

test('empty bootstrap shell is never a settled screen', (t) => {
  const main = { textContent: '', querySelector: () => null, querySelectorAll: () => [] };
  const oldDocument = globalThis.document;
  const oldLocation = globalThis.location;
  globalThis.document = { querySelector: () => main };
  globalThis.location = { pathname: '/calendar' };
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; if (oldLocation === undefined) delete globalThis.location; else globalThis.location = oldLocation; });
  assert.equal(screenReady(), false);
  main.querySelectorAll = (selector) => selector.startsWith('h1') ? [{ getBoundingClientRect: () => ({ height: 24, width: 120 }) }] : [];
  assert.equal(screenReady(), true);
});

test('Activity readiness requires visible ready history in its visible dialog', (t) => {
  const originals = Object.fromEntries(['document', 'location', 'innerWidth', 'innerHeight', 'getComputedStyle'].map((key) => [key, globalThis[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  globalThis.getComputedStyle = (element) => element._style;
  const setRoute = (pathname) => { globalThis.location = { pathname }; };
  const setFixture = (options) => {
    const fixture = activityReadinessFixture(options);
    globalThis.document = fixture.document;
    return fixture;
  };

  setRoute('/projects/p1/activity');
  setFixture();
  assert.equal(screenReady(), true);
  setRoute('/projects/p1/history');
  setFixture();
  assert.equal(screenReady(), true);

  const incomplete = [
    { includeDialog: false },
    { includeHistory: false },
    { markerState: null },
    { markerInsideDialog: false },
    { markerState: 'pending' },
    { markerState: 'error' },
    { markerRect: { left: 12, top: 900, width: 340, height: 240 } },
    { dialogRect: { left: 0, top: 900, width: 390, height: 844 } },
    { dialogStyle: { display: 'none', visibility: 'visible', opacity: '1' } },
    { dialogHidden: true },
    { markerStyle: { display: 'block', visibility: 'hidden', opacity: '1' } },
    { includeDialog: false, includeAlert: true },
  ];
  for (const options of incomplete) {
    setFixture(options);
    assert.equal(screenReady(), false, JSON.stringify(options));
    assert.equal(screenReady('denied'), false, `denied: ${JSON.stringify(options)}`);
  }
});

test('a heading with a visible loading region is not first content', (t) => {
  const oldDocument = globalThis.document;
  const oldHeight = globalThis.innerHeight;
  const heading = { textContent: 'Projects', getBoundingClientRect: () => ({ height: 24, width: 120, top: 20, bottom: 44 }) };
  let top = 80;
  let marker = null;
  const skeleton = { getBoundingClientRect: () => ({ height: 40, width: 200, top, bottom: top + 40 }) };
  globalThis.innerHeight = 844;
  globalThis.document = { querySelector: () => ({
    innerText: 'Projects',
    querySelector: () => marker,
    querySelectorAll: (selector) => selector.startsWith('h1') ? [heading] : selector.includes('aria-busy') ? [skeleton] : [],
  }) };
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; if (oldHeight === undefined) delete globalThis.innerHeight; else globalThis.innerHeight = oldHeight; });
  assert.equal(screenReady(), false);
  top = 900;
  assert.equal(screenReady(), true);
  top = 80;
  marker = { getBoundingClientRect: () => ({ height: 40, width: 200 }), getAttribute: () => 'ready' };
  assert.equal(screenReady(), true);
});

import { mkdtempSync, writeFileSync, rmSync, readFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
test('catalogue resolves seeded detail routes and flags absent fixtures', async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'read-budget-test-'));
  const oldPath = process.env.PATH;
  const oldOutput = process.env.PERF_OUTPUT;
  writeFileSync(path.join(dir, 'psql'), '#!/bin/sh\nprintf "fixture-id\\n"\n', { mode: 0o755 });
  process.env.PATH = `${dir}:${oldPath}`;
  process.env.PERF_OUTPUT = dir;
  t.after(() => { process.env.PATH = oldPath; if (oldOutput === undefined) delete process.env.PERF_OUTPUT; else process.env.PERF_OUTPUT = oldOutput; rmSync(dir, { recursive: true, force: true }); });
  const { resolveIds, buildRoutes } = await import(`./read-budget-routes.mjs?unit=${Date.now()}`);
  const routes = buildRoutes(resolveIds());
  const catalogue = JSON.parse(readFileSync(new URL('../../docs/perf/read-budget.json', import.meta.url), 'utf8'));
  for (const row of catalogue.routes) {
    assert.ok(routes.some((route) => route.label === row.route), `missing sweep route: ${row.route}`);
    assert.equal(row.expectedOutcome, expectedOutcome(row.route, row.role));
  }
  assert.ok(routes.every((route) => !route.missing));
  assert.equal(routes.find((route) => route.label === '/companies/:companyId').path, '/companies/fixture-id');
  assert.equal(routes.find((route) => route.label === '/clearance').path, '/clearance');
  assert.equal(routes.find((route) => route.label === '/clearance/:personId').path, '/clearance/fixture-id');
  assert.equal(routes.find((route) => route.label === '/expiring-documents').path, '/expiring-documents');
  assert.ok(!routes.some((route) => ['/administration/clearance', '/administration/clearance/:personId', '/equipment/expiring'].includes(route.label)));
  assert.equal(buildRoutes({}).find((route) => route.label === '/companies/:companyId').missing, true);
});

test('the adopted baseline cannot be raised in a later commit before it reaches the base branch', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'read-budget-adoption-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  mkdirSync(path.join(dir, 'scripts/perf'), { recursive: true });
  mkdirSync(path.join(dir, 'docs/perf'), { recursive: true });
  for (const name of ['read-budget-ratchet.mjs', 'read-budget-core.mjs']) copyFileSync(new URL(`./${name}`, import.meta.url), path.join(dir, 'scripts/perf', name));
  const row = { route: '/old', role: 'admin', first: 12, total: 20 };
  writeFileSync(path.join(dir, 'docs/perf/read-budget.json'), JSON.stringify({ routes: [row] }));
  git('init', '-q');
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'base');
  git('branch', 'origin/dev');
  writeFileSync(path.join(dir, 'scripts/perf/read-budget-baseline.json'), JSON.stringify({ routes: [row] }));
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'adopt');
  const command = () => spawnSync(process.execPath, ['scripts/perf/read-budget-ratchet.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(command().status, 0);
  writeFileSync(path.join(dir, 'scripts/perf/read-budget-baseline.json'), JSON.stringify({ routes: [{ ...row, total: 21 }] }));
  const result = command();
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /ceiling increase/);
  // The one-time refresh is explicitly adopted before the baseline reaches the base branch.
  writeFileSync(path.join(dir, 'scripts/perf/read-budget-refresh.json'), JSON.stringify({ source: 'Fresh route sweep.' }));
  assert.equal(command().status, 0);
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'refresh');
  writeFileSync(path.join(dir, 'scripts/perf/read-budget-baseline.json'), JSON.stringify({ routes: [{ ...row, total: 22 }] }));
  const afterRefresh = command();
  assert.notEqual(afterRefresh.status, 0);
  assert.match(afterRefresh.stderr, /ceiling increase/);
  rmSync(path.join(dir, 'scripts/perf/read-budget-refresh.json'));
  assert.notEqual(command().status, 0);
});

test('ceilings cannot rise even with a reason, and rows cannot disappear', () => {
  const before = { routes: [{ route: '/', role: 'admin', first: 8, total: 15 }] };
  assert.throws(() => validateRatchet(before, { routes: [] }), /removed/);
  assert.throws(() => validateRatchet(before, { routes: [{ route: '/', role: 'admin', first: 8, total: 16 }] }), /increase/);
  assert.throws(() => validateRatchet(before, { routes: [{ route: '/', role: 'admin', first: 8, total: 16, reason: 'Extra data.' }] }), /increase/);
  assert.throws(() => validateRatchet(before, { routes: [{ route: '/', role: 'admin', first: 9, total: 15 }] }), /increase/);
  assert.doesNotThrow(() => validateRatchet(before, { routes: [{ route: '/', role: 'admin', first: 7, total: 14 }] }));
});

test('a newly added route and role must start within 8 first and 15 total reads', () => {
  const row = { route: '/new', role: 'admin', first: 8, total: 15 };
  assert.doesNotThrow(() => validateRatchet({ routes: [] }, { routes: [row] }));
  assert.throws(() => validateRatchet({ routes: [] }, { routes: [{ ...row, first: 9 }] }), /new.*budget/i);
  assert.throws(() => validateRatchet({ routes: [] }, { routes: [{ ...row, total: 16 }] }), /new.*budget/i);
});

test('the three redirect route renames preserve each role ceiling exactly', () => {
  const before = { routes: [
    { route: '/administration/clearance', role: 'admin', first: 9, total: 17, expectedOutcome: 'content' },
    { route: '/administration/clearance/:personId', role: 'finance', first: 14, total: 14, expectedOutcome: 'content' },
    { route: '/equipment/expiring', role: 'engineer', first: 2, total: 13, expectedOutcome: 'content' },
    { route: '/equipment/people/:personId', role: 'pm', first: 5, total: 14, expectedOutcome: 'content' },
  ] };
  const after = { routes: [
    { route: '/clearance', role: 'admin', first: 9, total: 17, expectedOutcome: 'content' },
    { route: '/clearance/:personId', role: 'finance', first: 14, total: 14, expectedOutcome: 'content' },
    { route: '/expiring-documents', role: 'engineer', first: 2, total: 13, expectedOutcome: 'content' },
    { route: '/people/:personId', role: 'pm', first: 5, total: 14, expectedOutcome: 'content' },
  ] };
  assert.doesNotThrow(() => validateRatchet(before, after));
  assert.throws(() => validateRatchet(before, { routes: after.routes.map((row) => row.route === '/clearance' ? { ...row, total: 18 } : row) }), /changed ceiling/);
});

test('first snapshots three reads at content, total includes five later reads', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  page.addInitScript = async () => {};
  page.evaluate = async (fn) => fn.toString().includes('__readBudget') ? 3 : fn.name === 'scrollPage' ? false : true;
  page.goto = async () => {
    for (let i = 0; i < 8; i++) {
      const request = { resourceType: () => 'fetch', url: () => 'http://127.0.0.1:54321/rest/v1/projects', method: () => 'GET' };
      page.emit('request', request); page.emit('requestfinished', request);
    }
  };
  const actual = await measureReads(page, page.url(), 'http://127.0.0.1:54321');
  assert.equal(actual.first, 3);
  assert.equal(actual.total, 8);
});

test('browser observer binds the first snapshot to content, before later fetches', async (t) => {
  const originals = Object.fromEntries(['window', 'MutationObserver', 'requestAnimationFrame', 'fetch'].map((key) => [key, globalThis[key]]));
  t.after(() => { for (const [key, value] of Object.entries(originals)) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; } });
  globalThis.window = globalThis;
  globalThis.fetch = async () => ({});
  let check;
  globalThis.MutationObserver = class { constructor(callback) { check = callback; } observe() {} disconnect() {} };
  globalThis.requestAnimationFrame = () => 0;
  const oldDocument = globalThis.document;
  globalThis.document = {};
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; delete globalThis.__readBudget; });
  let visible = false;
  installReadObserver('http://127.0.0.1:54321', 'content', () => visible, readName);
  for (let i = 0; i < 3; i++) await fetch('http://127.0.0.1:54321/rest/v1/projects');
  visible = true; check();
  for (let i = 0; i < 5; i++) await fetch('http://127.0.0.1:54321/rest/v1/projects');
  await fetch('/locales/en/common.json');
  await fetch('http://127.0.0.1:54321/auth/v1/token');
  assert.deepEqual(globalThis.__readBudget, { first: 3, started: 8 });
});

test('expected denied pairs come from price access, not observed failures', () => {
  const route = '/procurement/:procurementId/purchase-orders/:orderId/print';
  assert.equal(expectedOutcome(route, 'engineer'), 'denied');
  assert.equal(expectedOutcome(route, 'field'), 'denied');
  for (const role of ['admin', 'executive', 'finance', 'pm']) assert.equal(expectedOutcome(route, role), 'content');
  assert.equal(expectedOutcome('/projects', 'engineer'), 'content');
});

test('measurement continues after failures and preserves every failing URL', async () => {
  const pairs = [{ route: '/one', role: 'admin' }, { route: '/two', role: 'pm' }, { route: '/three', role: 'finance' }];
  const seen = [];
  const result = await measurePairs(pairs, async (row) => {
    seen.push(row.route);
    if (row.route !== '/two') throw new Error(`http://localhost${row.route}: failed`);
    return { first: 3, total: 8 };
  });
  assert.deepEqual(seen.sort(), ['/one', '/three', '/two']);
  assert.equal(result.results.length, 1);
  assert.equal(result.failures.length, 2);
  assert.match(result.failures.join(' '), /http:\/\/localhost\/one.*http:\/\/localhost\/three/);
});

test('a terminal error is settled content as well as an expected denied state', (t) => {
  const oldDocument = globalThis.document;
  globalThis.document = { querySelector: () => ({
    querySelector: () => null,
    querySelectorAll: (selector) => selector === '[role="alert"]' ? [{ getBoundingClientRect: () => ({ height: 30, width: 200 }) }] : [],
  }) };
  t.after(() => { if (oldDocument === undefined) delete globalThis.document; else globalThis.document = oldDocument; });
  assert.equal(screenReady('denied'), true);
  assert.equal(screenReady('content'), true);
});

test('denied reads are budgeted up to the declared error state', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  const actual = await measureReads(page, page.url(), 'http://127.0.0.1:54321', 'denied');
  assert.equal(actual.first, 1);
  assert.equal(actual.total, 1);
});

test('a tracked unsettled ceiling cannot pass the guard without measurement', () => {
  const ceiling = { route: '/', role: 'pm', first: null, total: null, status: 'unsettled', issue: '#3220' };
  assert.match(compareBudget({ first: 99, total: 100 }, ceiling).join(' '), /unsettled/);
  assert.throws(() => validateRatchet({ routes: [] }, { routes: [ceiling] }), /new.*budget/i);
  assert.throws(() => validateRatchet({ routes: [] }, { routes: [{ ...ceiling, issue: undefined }] }), /issue/);
  assert.throws(() => validateRatchet({ routes: [{ ...ceiling, first: 8, total: 15, status: 'measured' }] }, { routes: [ceiling] }), /increase/);
});
test('seed-owned view edits and administration gates classify from their rules', () => {
  for (const role of ['pm', 'engineer', 'executive', 'finance']) assert.equal(expectedOutcome('/views/:viewId/edit', role), 'denied');
  assert.equal(expectedOutcome('/views/:viewId/edit', 'admin'), 'content');
  for (const role of ['admin', 'executive']) for (const route of ['/administration/features', '/administration/usage']) assert.equal(expectedOutcome(route, role), 'denied');
  for (const route of ['/administration/document-categories', '/administration/exchange-rates', '/administration/scheduled-reports']) assert.equal(expectedOutcome(route, 'executive'), 'denied');
});

test('a tracked unsettled pair becomes enforced after successful remeasurement', () => {
  const before = { route: '/', role: 'pm', first: null, total: null, status: 'unsettled', issue: '#3220', reason: 'Tracked baseline timeout.' };
  const after = lowerBudget(before, { first: 3, total: 8 });
  assert.deepEqual(after, { route: '/', role: 'pm', first: 3, total: 8, status: 'measured' });
  assert.doesNotThrow(() => validateRatchet({ routes: [before] }, { routes: [after] }));
});

test('first-only baseline increases fail the ratchet', () => {
  const row = { route: '/', role: 'admin', first: 3, total: 15 };
  assert.throws(() => validateRatchet({ routes: [row] }, { routes: [{ ...row, first: 9 }] }), /increase/);
});

test('scroll ignores one-pixel sr-only spans and walks the actual container', (t) => {
  const old = globalThis.document;
  const hidden = { clientHeight: 1, scrollHeight: 620, scrollTop: 0 };
  const main = { clientHeight: 900, scrollHeight: 3215, scrollTop: 0 };
  Object.defineProperty(main, 'scrollTop', { get() { return this.position ?? 0; }, set(value) { this.position = Math.min(value, this.scrollHeight - this.clientHeight); } });
  globalThis.document = { scrollingElement: main, querySelectorAll: () => [hidden] };
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  let steps = 0;
  while (scrollPage()) { steps++; assert.ok(steps < 6); }
  assert.equal(hidden.scrollTop, 0);
  assert.equal(main.scrollTop, 2315);
});
test('Activity read-budget scroll stays inside the visible history dialog', (t) => {
  const originals = Object.fromEntries(['document', 'location', 'innerWidth', 'innerHeight', 'getComputedStyle'].map((key) => [key, globalThis[key]]));
  t.after(() => {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  });
  globalThis.location = { pathname: '/projects/p1/activity' };
  globalThis.innerWidth = 390;
  globalThis.innerHeight = 844;
  globalThis.getComputedStyle = (element) => element._style;
  const scrollable = (clientHeight, scrollHeight, box, style = { display: 'block', visibility: 'visible', opacity: '1' }) => {
    const surface = {
      clientHeight,
      scrollHeight,
      _style: style,
      isConnected: true,
      getBoundingClientRect: () => ({ ...box, right: box.left + box.width, bottom: box.top + box.height }),
      getAttribute: () => null,
      hasAttribute: () => false,
    };
    Object.defineProperty(surface, 'scrollTop', {
      get() { return this.position ?? 0; },
      set(value) { this.position = Math.min(value, this.scrollHeight - this.clientHeight); },
    });
    return surface;
  };
  const main = scrollable(800, 2400, { left: 0, top: 0, width: 390, height: 844 });
  const hiddenDialog = scrollable(1, 800, { left: 0, top: 0, width: 0, height: 0 });
  const dialog = scrollable(700, 2000, { left: 0, top: 0, width: 390, height: 844 });
  const historyBox = { left: 20, top: 24, width: 340, height: 240 };
  const history = scrollable(240, 240, historyBox);
  history.getAttribute = (name) => name === 'data-first-content' ? 'ready' : null;
  history.parentElement = dialog;
  dialog.querySelectorAll = (selector) => selector === '[data-testid="record-history"]' ? [history] : selector === '*' ? [history] : [];
  hiddenDialog.querySelectorAll = () => [];
  main.querySelectorAll = () => [];
  globalThis.document = {
    scrollingElement: main,
    querySelectorAll: (selector) => selector === '[role="dialog"]' ? [hiddenDialog, dialog] : [main],
  };

  assert.equal(scrollPage(), true);
  assert.equal(dialog.scrollTop, 560);
  assert.equal(main.scrollTop, 0);
  assert.equal(hiddenDialog.scrollTop, 0);
  historyBox.top = 900;
  assert.equal(scrollPage(), true);
  assert.equal(dialog.scrollTop, 1120);
  assert.equal(main.scrollTop, 0);
});
test('readiness uses the body when a light route has no main and recognises div denial titles', (t) => {
  const old = globalThis.document;
  const body = { textContent: 'You cannot edit this view. Go to My Views', querySelectorAll: () => [] };
  globalThis.document = { querySelector: () => null, body };
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  assert.equal(screenReady('denied'), true);
  body.textContent = 'Profile preferences';
  body.querySelectorAll = () => [{ getBoundingClientRect: () => ({ height: 30, width: 200 }) }];
  assert.equal(screenReady(), true);
});

test('an app error boundary is not mistaken for route content or a business denial', (t) => {
  const old = globalThis.document;
  const heading = { textContent: 'Something went wrong', getBoundingClientRect: () => ({ height: 30, width: 200 }) };
  globalThis.document = { querySelector: () => ({ innerText: 'Something went wrong The page hit an unexpected error', querySelectorAll: () => [heading] }) };
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  assert.equal(screenReady(), false);
  assert.equal(screenReady('denied'), false);
});

test('quiet data settles after first content even when a deferred card is not ready', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  page.evaluate = async (fn) => fn === screenReady ? false : fn.name === 'scrollPage' ? false : 1;
  const measured = await measureReads(page, page.url(), 'http://127.0.0.1:54321');
  assert.equal(measured.first, 1);
  assert.equal(measured.total, 1);
});

test('Activity measurement does not settle from a stale first snapshot', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  page.url = () => 'http://localhost:4173/projects/p1/activity';
  let outcomeChecks = 0;
  page.evaluate = async (fn) => {
    if (fn.toString().includes('__readBudget')) return 1;
    if (fn === screenReady) { outcomeChecks++; return false; }
    if (fn.name === 'scrollPage') return false;
    return true;
  };

  await assert.rejects(measureReads(page, page.url(), 'http://127.0.0.1:54321'), /data did not settle/);
  assert.ok(outcomeChecks > 0);
});

test('Activity measurement rechecks the ready drawer after its scoped scroll', async (t) => {
  let now = 0;
  t.mock.method(Date, 'now', () => now += 1000);
  const page = fakePage();
  page.url = () => 'http://localhost:4173/projects/p1/history';
  const outcomes = [];
  page.evaluate = async (fn, options) => {
    if (fn.toString().includes('__readBudget')) return 1;
    if (fn === screenReady) { outcomes.push(options); return true; }
    if (fn.name === 'scrollPage') return false;
    return true;
  };

  const measured = await measureReads(page, page.url(), 'http://127.0.0.1:54321');
  assert.deepEqual(measured, { first: 1, total: 1, names: ['GET /rest/v1/projects'], walkSteps: 1 });
  assert.ok(outcomes.length >= 2);
  assert.ok(outcomes.every((options) => options.activityMarkerViewport === false));
});

test('work-in-hand route gates deny Engineer on both entry URLs', () => {
  for (const route of ['/projects/work-in-hand', '/finance/work-in-hand']) {
    assert.equal(expectedOutcome(route, 'engineer'), 'denied');
    for (const role of ['admin', 'executive', 'finance', 'pm']) assert.equal(expectedOutcome(route, role), 'content');
  }
});

test('work-in-hand AccessDenied region is recognised without a generic alert title', (t) => {
  const old = globalThis.document;
  globalThis.document = { querySelector: () => ({
    innerText: 'Work in hand\nWork in hand is available to Finance, Executive, Admin,\nand Project Managers for their assigned projects.',
    querySelectorAll: () => [],
  }) };
  t.after(() => { if (old === undefined) delete globalThis.document; else globalThis.document = old; });
  assert.equal(screenReady('denied'), true);
});

test('the harness takes the API and database URL from the stack, not a fixed port (#3345)', async () => {
  const { readFileSync } = await import('node:fs');
  const here = (f) => readFileSync(new URL(f, import.meta.url), 'utf8');
  const script = here('./check-read-budget.sh');
  assert.match(script, /supabase status -o env/);
  assert.match(script, /psql "\$PERF_DB_URL"/);
  assert.doesNotMatch(script, /5432[12]/);
  assert.match(here('../../pmo-portal/e2e/PERF-BUDGET-001-read-budget.spec.ts'), /process\.env\.PERF_API_URL \?\?/);
});
