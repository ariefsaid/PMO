#!/usr/bin/env node
/**
 * Guard: screens are assembled from the library (src/components/shadcn, src/components/reui), and
 * what is written by hand only shrinks. Three per-file counts, held in scripts/ui-library-baseline.json:
 *   hand-built-import  an import of the hand-built set (src/components/ui) from outside it
 *   raw-table          a hand-written <table> (src/components/ui, print and the library folders exempt)
 *   page-spacing       a padding, margin, gap or space utility in a pmo-portal/pages file
 * A count above its baseline fails. A count below it fails as stale until the baseline is lowered
 * (--update), so a gain is kept. A file not in the baseline must be at zero for hand-built-import and
 * raw-table, so new work starts on the library. Against origin/dev no count may rise and no file may
 * be added. A library file that imports the hand-built set always fails.
 *
 * page-spacing in a NEW page file is not failed yet: the page templates that will hold spacing do not
 * exist (see the interface layers ticket). Set NEW_PAGES_SPACING_FREE to true when the first lands.
 *
 * Run: node scripts/check-ui-library.mjs [--self-test] [--update]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const NEW_PAGES_SPACING_FREE = false;
const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = 'scripts/ui-library-baseline.json';
const RULES = ['hand-built-import', 'raw-table', 'page-spacing'];
const REMEDY = {
  'hand-built-import': 'build from src/components/shadcn and src/components/reui (scripts/ui-add.sh adds a part)',
  'raw-table': 'use the library data grid (src/components/reui/data-grid)',
  'page-spacing': 'spacing belongs in a page template or a library part, not in the page',
};
const SKIP = /node_modules|\.test\.|\/e2e\/|\/__tests__\//;
const LIBRARY = /^pmo-portal\/src\/components\/(shadcn|reui)\//;
const HAND_BUILT = /^pmo-portal\/src\/components\/ui\//;
const TABLE_EXEMPT = /^pmo-portal\/src\/components\/(ui|print|shadcn|reui)\//;
const PAGES = /^pmo-portal\/pages\//;
const IMPORT = /from\s+['"][^'"]*components\/ui(\/[^'"]*)?['"]/g;
// ponytail: a text match, not a parse; a "<table" inside a comment or string counts too. Parse if that ever misfires.
const TABLE = /<table[\s>]/g;
const SPACING = /(?<![\w-])-?(?:p|px|py|pt|pb|pl|pr|ps|pe|m|mx|my|mt|mb|ml|mr|ms|me|gap|gap-x|gap-y|space-x|space-y)-[\w[\].$%{}/]+/g;
const STRINGS = /(['"`])(?:\\.|(?!\1)[^\\])*\1/gs;

/** { rule -> count } for one file. Paths are repo-relative. */
export function countFile(path, text) {
  const counts = {};
  if (SKIP.test(path) || !/\.tsx?$/.test(path)) return counts;
  const add = (rule, n) => { if (n > 0) counts[rule] = n; };
  if (!HAND_BUILT.test(path)) add('hand-built-import', (text.match(IMPORT) ?? []).length);
  if (/\.tsx$/.test(path) && !TABLE_EXEMPT.test(path)) add('raw-table', (text.match(TABLE) ?? []).length);
  if (/\.tsx$/.test(path) && PAGES.test(path)) add('page-spacing', (text.match(STRINGS) ?? []).reduce((n, s) => n + (s.match(SPACING) ?? []).length, 0));
  return counts;
}

export function evaluate(counts, baseline) {
  const failures = [];
  for (const path of new Set([...Object.keys(baseline), ...Object.keys(counts)])) {
    for (const rule of RULES) {
      const actual = counts[path]?.[rule] ?? 0;
      const allowed = Number(baseline[path]?.[rule] ?? 0);
      if (LIBRARY.test(path) && rule === 'hand-built-import' && actual > 0) failures.push(`${path}: a library file imports the hand-built components.`);
      else if (actual > allowed) {
        if (rule === 'page-spacing' && !baseline[path] && !NEW_PAGES_SPACING_FREE) continue;
        failures.push(`${path}: ${rule} ${actual}, limit ${allowed}: ${REMEDY[rule]}.`);
      } else if (actual < allowed) failures.push(`${path}: ${rule} ${actual}, baseline ${allowed}: lower it with node scripts/check-ui-library.mjs --update.`);
    }
  }
  return failures;
}

/** Today's counts, never above an existing count; a new file enters only with page-spacing, at today's count. */
export function nextBaseline(existing, counts) {
  if (existing === null) return counts;
  const next = {};
  for (const path of new Set([...Object.keys(existing), ...Object.keys(counts)])) {
    const merged = {};
    for (const rule of RULES) {
      const now = counts[path]?.[rule] ?? 0;
      const kept = existing[path] ? Math.min(Number(existing[path][rule] ?? 0), now) : (rule === 'page-spacing' && !NEW_PAGES_SPACING_FREE ? now : 0);
      if (kept > 0) merged[rule] = kept;
    }
    if (Object.keys(merged).length) next[path] = merged;
  }
  return next;
}

/** Against the base branch: hand-built-import and raw-table may not rise or appear in a new file. */
export function compareWithBase(base, head) {
  const errors = [];
  for (const [path, rules] of Object.entries(head)) {
    for (const rule of RULES) {
      if (rule === 'page-spacing' && !base[path] && !NEW_PAGES_SPACING_FREE) continue;
      const was = Number(base[path]?.[rule] ?? 0);
      if (Number(rules[rule] ?? 0) > was) errors.push(`${path}: ${rule} baseline raised ${was} -> ${rules[rule]}`);
    }
  }
  return errors;
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (name === 'node_modules') continue;
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`check-ui-library self-test: ${what}: ${JSON.stringify(a)}`); process.exit(1); } };
  const page = 'pmo-portal/pages/Demo.tsx';
  eq(countFile(page, "import { Button } from '@/src/components/ui';\nimport X from '../src/components/ui/DataTable';"), { 'hand-built-import': 2 }, 'imports');
  eq(countFile(page, "import { Button } from '@/src/components/shadcn/button';"), {}, 'library import');
  eq(countFile('pmo-portal/src/components/ui/A.tsx', "import B from '@/src/components/ui/B'; const t = <table />;"), {}, 'inside the hand-built set');
  eq(countFile(page, 'const t = <table className="w-full"><tbody /></table>;'), { 'raw-table': 1 }, 'raw table');
  eq(countFile('pmo-portal/src/components/reui/T.tsx', '<table />'), {}, 'library table');
  eq(countFile(page, '<div className="p-2 m-4 md:px-3 hover:py-1 -mt-2 pe-[10px] gap-x-2 space-y-1">x</div>'), { 'page-spacing': 8 }, 'spacing');
  eq(countFile('pmo-portal/src/lib/x.tsx', '<div className="p-2" />'), {}, 'spacing outside pages');
  eq(countFile('pmo-portal/pages/Demo.test.tsx', "import X from '@/src/components/ui'; <table />"), {}, 'tests');
  eq(evaluate({ [page]: { 'hand-built-import': 1 } }, {}).length, 1, 'new file importing the hand-built set');
  eq(evaluate({ [page]: { 'page-spacing': 5 } }, {}).length, NEW_PAGES_SPACING_FREE ? 1 : 0, 'new page spacing');
  eq(evaluate({ [page]: { 'page-spacing': 5 } }, { [page]: { 'page-spacing': 3 } }).length, 1, 'spacing above baseline');
  eq(evaluate({ [page]: { 'raw-table': 1 } }, { [page]: { 'raw-table': 2 } }).length, 1, 'stale baseline');
  eq(evaluate({ 'pmo-portal/src/components/shadcn/x.tsx': { 'hand-built-import': 1 } }, { 'pmo-portal/src/components/shadcn/x.tsx': { 'hand-built-import': 1 } }).length, 1, 'library importing hand-built');
  eq(nextBaseline({ [page]: { 'raw-table': 1 } }, { [page]: { 'raw-table': 3 }, 'pmo-portal/pages/N.tsx': { 'hand-built-import': 2 } }), { [page]: { 'raw-table': 1 } }, 'update never raises or adds');
  eq(compareWithBase({ [page]: { 'raw-table': 1 } }, { [page]: { 'raw-table': 2 } }).length, 1, 'raised against base');
  eq(compareWithBase({}, { [page]: { 'hand-built-import': 1 } }).length, 1, 'added against base');
  process.exit(0);
}

const counts = {};
for (const root of ['pmo-portal/pages', 'pmo-portal/src']) {
  for (const file of walk(join(REPO, root))) {
    const path = relative(REPO, file);
    const c = countFile(path, readFileSync(file, 'utf8'));
    if (Object.keys(c).length) counts[path] = c;
  }
}
const total = (rule) => Object.values(counts).reduce((n, c) => n + (c[rule] ?? 0), 0);
const files = (rule) => Object.values(counts).filter((c) => c[rule]).length;
const summary = RULES.map((r) => `${r} ${total(r)} in ${files(r)} files`).join(' · ');
const baselinePath = join(REPO, BASELINE_FILE);
const existing = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, 'utf8')) : null;

if (process.argv.includes('--update')) {
  const next = nextBaseline(existing, counts);
  writeFileSync(baselinePath, JSON.stringify(Object.fromEntries(Object.entries(next).sort()), null, 1) + '\n');
  console.log(`${BASELINE_FILE} ${existing ? 'lowered where counts fell' : 'created from today’s counts'}\n${summary}`);
  process.exit(0);
}
if (!existing) { console.error(`${BASELINE_FILE} is missing; run node scripts/check-ui-library.mjs --update`); process.exit(1); }
const failures = evaluate(counts, existing);
const ref = process.env.UI_LIBRARY_BASE || 'origin/dev';
if (spawnSync('git', ['cat-file', '-e', `${ref}:${BASELINE_FILE}`], { cwd: REPO }).status === 0) {
  const base = JSON.parse(spawnSync('git', ['show', `${ref}:${BASELINE_FILE}`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout);
  failures.push(...compareWithBase(base, existing).map((e) => `${e} (against ${ref})`));
}
console.log(summary);
if (failures.length) { console.error(`check-ui-library: ${failures.length} problem(s)\n  ${failures.slice(0, 40).join('\n  ')}`); process.exit(1); }
