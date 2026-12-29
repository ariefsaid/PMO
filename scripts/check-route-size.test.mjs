// #3534: the size check reads the route map of a finished build. The map here comes from the real build
// plugin, so a change in how the map is written fails this test and not only the CI step.
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { startupPreload } from '../pmo-portal/src/lib/build/startupPreload.ts';
import {
  NOISE_BYTES, ceilingFor, failuresFor, lowered, measure, raised, uncoveredRoutes,
} from './check-route-size.mjs';

const bodies = {
  'index-aaaaaaaa.js': 'import"./app-startup-aaaaaaaa.js";',
  'app-startup-aaaaaaaa.js': 'export const startup=1;',
  'app-routes-aaaaaaaa.js': 'import"./app-startup-aaaaaaaa.js";export const routes=2;',
  'List-aaaaaaaa.js': 'import"./shared-aaaaaaaa.js";export const list=3;',
  'Detail-aaaaaaaa.js': 'export const detail=4;',
  'shared-aaaaaaaa.js': 'export const shared=5;',
  'PersonDetail-aaaaaaaa.js': 'import{a}from"./shared-aaaaaaaa.js";const later=()=>import("./Detail-aaaaaaaa.js");',
};
const gz = (...names) => names.reduce((sum, name) => sum + gzipSync(bodies[`${name}-aaaaaaaa.js`]).length, 0);

function build() {
  const dist = mkdtempSync(join(tmpdir(), 'route-size-'));
  mkdirSync(join(dist, 'assets'));
  for (const [name, body] of Object.entries(bodies)) writeFileSync(join(dist, 'assets', name), body);
  const chunk = (source, ...imports) => ({ type: 'chunk', facadeModuleId: `/app/${source}`, imports: imports.map((name) => `assets/${name}-aaaaaaaa.js`) });
  const entry = '<script type="module" src="/assets/index-aaaaaaaa.js"></script>';
  const tags = startupPreload({ '/list': ['routes.ts', 'List.tsx'], '/list/:id': ['routes.ts', 'Detail.tsx'] }).transformIndexHtml.handler(entry, { bundle: {
    'assets/app-startup-aaaaaaaa.js': chunk('startupApp.tsx'),
    'assets/app-routes-aaaaaaaa.js': chunk('routes.ts', 'app-startup'),
    'assets/List-aaaaaaaa.js': chunk('List.tsx', 'shared'),
    'assets/Detail-aaaaaaaa.js': chunk('Detail.tsx'),
    'assets/shared-aaaaaaaa.js': chunk('shared.ts'),
  } });
  const html = tags.map((tag) => (tag.tag === 'script' ? `<script>${tag.children}</script>` : `<link rel="modulepreload" href="${tag.attrs.href}">`)).join('');
  writeFileSync(join(dist, 'index.html'), entry + html);
  return dist;
}

test('a route holds the startup files, its page and what the page imports, in compressed bytes', () => {
  const sizes = measure(build(), { '/people/:personId': 'PersonDetail' });
  assert.deepEqual(sizes.routes['/list'], { bytes: gz('index', 'app-startup', 'app-routes', 'List', 'shared'), scripts: 5 });
  assert.deepEqual(sizes.routes['/list/:id'], { bytes: gz('index', 'app-startup', 'app-routes', 'Detail'), scripts: 4 });
});

test('a route that the map leaves out is measured from its page file, without the files it loads later', () => {
  const sizes = measure(build(), { '/people/:personId': 'PersonDetail' });
  assert.deepEqual(sizes.routes['/people/:personId'], { bytes: gz('index', 'app-startup', 'app-routes', 'PersonDetail', 'shared'), scripts: 5 });
  assert.throws(() => measure(build(), { '/gone': 'Gone' }), /Gone/);
});

test('the shared shell is every script that all routes download, the route table included', () => {
  assert.deepEqual(measure(build(), {}).shell, { bytes: gz('index', 'app-startup', 'app-routes'), scripts: 3 });
});

test('a build without the route map stops the check', () => {
  const dist = build();
  writeFileSync(join(dist, 'index.html'), '<script src="/assets/index-aaaaaaaa.js"></script>');
  assert.throws(() => measure(dist, {}), /route map/);
});

test('ceilings follow #3534 and #3526', () => {
  assert.deepEqual(ceilingFor('shell'), { bytes: 300_000, scripts: 45 });
  assert.deepEqual(ceilingFor('/stock'), { bytes: 480_000, scripts: 45 });
  for (const [route, bytes] of Object.entries({ procurement: 480_000, tasks: 480_000, activity: 400_000, history: 400_000, overview: 450_000, ':tab': 450_000, contract: 480_000, budget: 440_000, orders: 460_000, materials: 430_000, documents: 440_000, issues: 430_000 }))
    assert.equal(ceilingFor(`/projects/:projectId/${route}`).bytes, bytes, route);
  assert.equal(ceilingFor('/projects/:projectId').bytes, 450_000);
});

const sizes = (route, shell = { bytes: 1, scripts: 1 }) => ({ shell, routes: { '/a': route } });

test('a route with no recorded limit fails above its ceiling only', () => {
  assert.deepEqual(failuresFor(sizes({ bytes: 480_000, scripts: 45 }), {}), []);
  assert.match(failuresFor(sizes({ bytes: 480_001, scripts: 45 }), {}).join(), /^\/a: 480,001 bytes/);
  assert.match(failuresFor(sizes({ bytes: 1, scripts: 46 }), {}).join(), /^\/a: 46 scripts/);
  assert.match(failuresFor(sizes({ bytes: 1, scripts: 1 }, { bytes: 300_001, scripts: 1 }), {}).join(), /^shell: 300,001 bytes/);
});

test('a route over its ceiling passes at its recorded size and fails when it grows', () => {
  const limits = { '/a': { bytes: 600_000, scripts: 60 } };
  assert.deepEqual(failuresFor(sizes({ bytes: 600_000 + NOISE_BYTES, scripts: 60 }), limits), []);
  assert.equal(failuresFor(sizes({ bytes: 600_001 + NOISE_BYTES, scripts: 60 }), limits).length, 1);
  assert.equal(failuresFor(sizes({ bytes: 600_000, scripts: 61 }), limits).length, 1);
  // Only the figure that is over has a recorded limit. The other keeps its ceiling.
  assert.equal(failuresFor(sizes({ bytes: 600_000, scripts: 46 }), { '/a': { bytes: 600_000 } }).length, 1);
});

test('a limit for a route that is gone must leave the file', () => {
  assert.match(failuresFor(sizes({ bytes: 1, scripts: 1 }), { '/old': { bytes: 500_000 } }).join(), /\/old/);
});

test('recorded limits only go down', () => {
  const before = { '/a': { bytes: 600_000 } };
  assert.deepEqual(raised(before, { '/a': { bytes: 599_999 } }), []);
  assert.deepEqual(raised(before, {}), []);
  assert.equal(raised(before, { '/a': { bytes: 600_001 } }).length, 1);
  assert.equal(raised(before, { '/a': { bytes: 600_000, scripts: 46 } }).length, 1);
  assert.equal(raised(before, { '/b': { bytes: 500_000 } }).length, 1);
});

test('writing limits records what is over, then only lowers', () => {
  assert.deepEqual(lowered(sizes({ bytes: 600_000, scripts: 45 }), null), { '/a': { bytes: 600_000 } });
  assert.deepEqual(lowered(sizes({ bytes: 700_000, scripts: 50 }), { '/a': { bytes: 600_000 } }), { '/a': { bytes: 600_000 } });
  assert.deepEqual(lowered(sizes({ bytes: 500_000, scripts: 45 }), { '/a': { bytes: 600_000 } }), { '/a': { bytes: 500_000 } });
  assert.deepEqual(lowered(sizes({ bytes: 480_000, scripts: 45 }), { '/a': { bytes: 600_000 } }), {});
});

test('every address of the app has a measured route', () => {
  const table = "{ path: '/a', element: <A /> },\n{\n  path: '/a/:id/edit',\n element: <E /> },\n{ path: '/home', element: <R /> },\n{ path: '*', element: <N /> }";
  assert.deepEqual(uncoveredRoutes(table, ['/a', '/a/:id/:tab']), []);
  assert.deepEqual(uncoveredRoutes(table, ['/a']), ['/a/:id/edit']);
});

test('CI runs the check once, on the build the job already made', () => {
  const workflow = readFileSync(new URL('../.github/workflows/ci.yml', import.meta.url), 'utf8');
  const checks = workflow.slice(workflow.indexOf('\n  checks:\n'), workflow.indexOf('\n  deno:\n'));
  assert.equal(workflow.split('node scripts/check-route-size.mjs').length, 2);
  assert.ok(checks.indexOf('node scripts/check-route-size.mjs') > checks.indexOf('run: npm run build'));
  assert.equal(checks.split('run: npm run build').length, 2);
});
