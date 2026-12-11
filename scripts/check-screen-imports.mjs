#!/usr/bin/env node
/**
 * Guard: a screen or feature component does not import a part directly where a block or page
 * template covers that job. A screen is a file in pmo-portal/pages/ or in a feature folder of
 * pmo-portal/src/components/ (not shadcn, reui, ui, blocks, templates or print).
 * COVERS maps a part to the piece that does the job; add a line when a new block or template
 * takes over a part. Existing breaches are counted per file in scripts/screen-imports-baseline.json:
 * a count above it fails, a count below it fails as stale (--update lowers it), and a file not in
 * it must be at zero.
 *
 * Run: node scripts/check-screen-imports.mjs [--self-test] [--update]
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = 'scripts/screen-imports-baseline.json';
// part import path (regex on the import specifier) -> the piece that covers the job
export const COVERS = [
  [/components\/reui\/data-grid/, 'ListPage (the list page template)'],
  [/components\/reui\/filters/, 'ListPage (the list page template)'],
];
const SKIP = /node_modules|\.test\.|\/e2e\/|\/__tests__\//;
const NOT_SCREEN = /^pmo-portal\/src\/components\/(shadcn|reui|ui|blocks|templates|print)\//;
const IMPORT = /from\s+['"]([^'"]+)['"]/g;

export function isScreen(path) {
  if (SKIP.test(path) || !/\.tsx$/.test(path) || NOT_SCREEN.test(path)) return false;
  return /^pmo-portal\/pages\//.test(path) || /^pmo-portal\/src\/components\/[^/]+\/.+/.test(path);
}

/** One entry per direct part import that a block or template covers. */
export function breaches(path, text) {
  if (!isScreen(path)) return [];
  const out = [];
  for (const m of text.matchAll(IMPORT)) {
    const hit = COVERS.find(([re]) => re.test(m[1]));
    if (hit) out.push(`${m[1]} -> use ${hit[1]}`);
  }
  return out;
}

export function evaluate(counts, baseline) {
  const failures = [];
  for (const path of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
    const actual = counts[path] ?? 0;
    const allowed = baseline[path] ?? 0;
    if (actual > allowed) failures.push(`${path}: ${actual} direct part import(s), limit ${allowed}: use the block or page template that covers the job (docs/ui-catalog.md).`);
    else if (actual < allowed) failures.push(`${path}: ${actual}, baseline ${allowed}: lower it with node scripts/check-screen-imports.mjs --update.`);
  }
  return failures;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(p).isDirectory()) walk(p, out); else if (/\.tsx$/.test(name)) out.push(p);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`check-screen-imports self-test: ${what}: ${JSON.stringify(a)}`); process.exit(1); } };
  const page = 'pmo-portal/pages/Demo.tsx';
  const bad = "import { DataGrid } from '@/src/components/reui/data-grid/data-grid';";
  const good = "import { ListPage } from '@/src/components/templates/ListPage';";
  eq(breaches(page, bad).length, 1, 'screen importing a part directly');
  eq(breaches(page, good), [], 'same screen built from the template');
  eq(breaches('pmo-portal/src/components/budget/Grid.tsx', bad).length, 1, 'feature component');
  eq(breaches('pmo-portal/src/components/templates/ListPage.tsx', bad), [], 'a template may import parts');
  eq(breaches('pmo-portal/src/components/blocks/X.tsx', bad), [], 'a block may import parts');
  eq(breaches('pmo-portal/pages/Demo.test.tsx', bad), [], 'tests');
  eq(evaluate({ [page]: 1 }, {}).length, 1, 'new file with a breach fails');
  eq(evaluate({}, {}), [], 'clean');
  eq(evaluate({ [page]: 1 }, { [page]: 1 }), [], 'baselined breach passes');
  eq(evaluate({}, { [page]: 1 }).length, 1, 'stale baseline');
  process.exit(0);
}

const counts = {};
for (const root of ['pmo-portal/pages', 'pmo-portal/src/components']) {
  for (const file of walk(join(REPO, root))) {
    const path = relative(REPO, file);
    const n = breaches(path, readFileSync(file, 'utf8')).length;
    if (n) counts[path] = n;
  }
}
const baselinePath = join(REPO, BASELINE_FILE);
if (process.argv.includes('--update')) {
  const old = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;
  const next = {};
  for (const [p, n] of Object.entries(counts)) { const v = old ? Math.min(old[p] ?? 0, n) : n; if (v) next[p] = v; }
  writeFileSync(baselinePath, JSON.stringify(Object.fromEntries(Object.entries(next).sort()), null, 1) + '\n');
  console.log(`${BASELINE_FILE} written: ${Object.keys(next).length} files`);
  process.exit(0);
}
if (!existsSync(baselinePath)) { console.error(`${BASELINE_FILE} is missing; run node scripts/check-screen-imports.mjs --update`); process.exit(1); }
const failures = evaluate(counts, JSON.parse(readFileSync(baselinePath, 'utf8')));
if (failures.length) { console.error(`check-screen-imports: ${failures.length} problem(s)\n  ${failures.slice(0, 40).join('\n  ')}`); process.exit(1); }
console.log(`check-screen-imports: ${Object.keys(counts).length} baselined files, no new breach`);
