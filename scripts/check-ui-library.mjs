#!/usr/bin/env node
/**
 * Guard: screens are assembled from the library (src/components/shadcn, src/components/reui), and
 * what is written by hand only shrinks. Three per-file counts, held in scripts/ui-library-baseline.json:
 *   hand-built-import  an import of the hand-built set (src/components/ui) from outside it
 *   raw-table          a hand-written <table> (src/components/ui, the table template, print and the library folders exempt)
 *   raw-date-input     a browser date, time, month, week or datetime-local input outside the shared fields
 *                      (src/components/blocks/fields) and the library folders. It is at zero, so any new one fails.
 * A count above its baseline fails. A count below it fails as stale until the baseline is lowered
 * (--update), so a gain is kept. A file not in the baseline must be at zero for every rule,
 * so new work starts on the library. Against origin/dev no count may rise and no file may
 * be added. A library file that imports the hand-built set always fails.
 *
 * Spacing in page files is not counted. That count failed on every screen redesign, up or down.
 *
 * Run: node scripts/check-ui-library.mjs [--self-test] [--update]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE_FILE = 'scripts/ui-library-baseline.json';
const RULES = ['hand-built-import', 'raw-table', 'raw-date-input'];
const REMEDY = {
  'hand-built-import': 'build from src/components/shadcn and src/components/reui (scripts/ui-add.sh adds a part)',
  'raw-table': 'use the library data grid (src/components/reui/data-grid)',
  'raw-date-input': 'use DateField, TimeField or MonthField (src/components/blocks/fields)',
};
const SKIP = /node_modules|\.test\.|\/e2e\/|\/__tests__\//;
const LIBRARY = /^pmo-portal\/src\/components\/(shadcn|reui)\//;
const HAND_BUILT = /^pmo-portal\/src\/components\/ui\//;
// templates/table is the table template itself: its non-grid engine draws the one <table> every list shares.
const TABLE_EXEMPT = /^pmo-portal\/src\/components\/(ui|templates\/table|print|shadcn|reui)\//;
const IMPORT = /from\s+['"][^'"]*components\/ui(\/[^'"]*)?['"]/g;
// The rebuilt shared pieces still sitting in ui/ before their move (docs/ui-catalog.md): a screen
// that imports one by its own file builds on the higher tier; the barrel and every other ui/ file still count.
// Page templates now live in src/components/templates/ and no longer match IMPORT.
const TEMPLATE_FILES = /components\/ui\/(KPITile|StatTiles)['"]$/;
// ponytail: a text match, not a parse; a "<table" inside a comment or string counts too. Parse if that ever misfires.
const TABLE = /<table[\s>]/g;
const DATE_FIELDS = /^pmo-portal\/src\/components\/(blocks\/fields|shadcn|reui)\//;
// A literal type, and one chosen in braces (`type={x ? 'date' : 'text'}`).
const DATE_INPUT = /\btype\s*=\s*(?:\{[^}]*?)?["'`](?:date|time|month|week|datetime-local)["'`]/g;

/** { rule -> count } for one file. Paths are repo-relative. */
export function countFile(path, text) {
  const counts = {};
  if (SKIP.test(path) || !/\.tsx?$/.test(path)) return counts;
  const add = (rule, n) => { if (n > 0) counts[rule] = n; };
  if (!HAND_BUILT.test(path)) add('hand-built-import', (text.match(IMPORT) ?? []).filter((m) => !TEMPLATE_FILES.test(m)).length);
  if (/\.tsx$/.test(path) && !TABLE_EXEMPT.test(path)) add('raw-table', (text.match(TABLE) ?? []).length);
  if (/\.tsx$/.test(path) && !DATE_FIELDS.test(path)) add('raw-date-input', (text.match(DATE_INPUT) ?? []).length);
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
        failures.push(`${path}: ${rule} ${actual}, limit ${allowed}: ${REMEDY[rule]}.`);
      } else if (actual < allowed) failures.push(`${path}: ${rule} ${actual}, baseline ${allowed}: lower it with node scripts/check-ui-library.mjs --update.`);
    }
  }
  return failures;
}

/** Today's counts, never above an existing count; a new file never enters. */
export function nextBaseline(existing, counts) {
  if (existing === null) return counts;
  const next = {};
  for (const path of new Set([...Object.keys(existing), ...Object.keys(counts)])) {
    const merged = {};
    for (const rule of RULES) {
      const now = counts[path]?.[rule] ?? 0;
      const kept = existing[path] ? Math.min(Number(existing[path][rule] ?? 0), now) : 0;
      if (kept > 0) merged[rule] = kept;
    }
    if (Object.keys(merged).length) next[path] = merged;
  }
  return next;
}

/** Against the base branch: no count may rise or appear in a new file. */
export function compareWithBase(base, head) {
  const errors = [];
  for (const [path, rules] of Object.entries(head)) {
    for (const rule of RULES) {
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
  eq(countFile(page, "import { ListPage } from '@/src/components/templates/ListPage';\nimport { Drawer } from '../src/components/templates/Drawer';\nimport { KPITile } from '@/src/components/ui/KPITile';"), {}, 'a page template in templates/ or a rebuilt ui/ piece by its own path');
  eq(countFile(page, "import { ListPage } from '@/src/components/ui';\nimport { ListPageSummary } from '@/src/components/ui/ListPageSummary';"), { 'hand-built-import': 2 }, 'the barrel and a non-template file still count');
  eq(countFile('pmo-portal/src/components/ui/A.tsx', "import B from '@/src/components/ui/B'; const t = <table />;"), {}, 'inside the hand-built set');
  eq(countFile(page, 'const t = <table className="w-full"><tbody /></table>;'), { 'raw-table': 1 }, 'raw table');
  eq(countFile('pmo-portal/src/components/reui/T.tsx', '<table />'), {}, 'library table');
  eq(countFile(page, '<TextField type="time" />\n<input\n  type="month"\n/>\n<Input type={"date"} /><Input type="datetime-local" />'), { 'raw-date-input': 4 }, 'raw date, time and month inputs');
  eq(countFile(page, "<Input type={isDate ? 'date' : 'number'} />"), { 'raw-date-input': 1 }, 'a raw date input chosen in braces');
  eq(countFile(page, '<TimeField label="From" /><input type="file" /><input type="number" /><XAxis scale="time" />'), {}, 'the shared time field and other inputs');
  eq(countFile('pmo-portal/src/components/blocks/fields/PickerField.tsx', '<input type="time" />'), {}, 'inside the shared fields');
  eq(evaluate({ [page]: { 'raw-date-input': 1 } }, {}).length, 1, 'a new raw date input');
  eq(countFile('pmo-portal/pages/Demo.test.tsx', "import X from '@/src/components/ui'; <table />"), {}, 'tests');
  eq(evaluate({ [page]: { 'hand-built-import': 1 } }, {}).length, 1, 'new file importing the hand-built set');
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
