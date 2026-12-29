#!/usr/bin/env node
/**
 * Guard: a table inside a drawer names the width under which it becomes stacked cards (#2462).
 *
 * A drawer is narrower than the window, so a table that fits its page can be cut off in a drawer, one click deep where
 * the page-load screen checks do not look. A file that draws both a `<Drawer>` and a `<DataTable>` must set `cardBelow`
 * on at least one table, or have a line in EXEMPT that says why it needs none. A stale EXEMPT line fails.
 *
 * It reads one file at a time. A table that a drawer draws through a component in another file is not seen, and neither
 * is a second table in a file that already sets `cardBelow`.
 *
 * Run: node scripts/check-drawer-tables.mjs [--self-test]
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../pmo-portal');
const EXEMPT = {
  'pages/IncomingPayments.tsx': 'the table is the page list; the drawer holds one payment as a list of figures',
  'pages/TimesheetReview.tsx': 'the table is the page list; the drawer holds the week grid (WeekHoursTable)',
  'pages/crews/CrewList.tsx': 'three columns and the row menu fit the 560 px drawer (measured in Chromium: 525 of 525 px)',
  'pages/equipment/EquipmentAvailability.tsx': 'the table is a page section; the drawer holds settings fields',
  'pages/leave/LeaveRequestList.tsx': 'the table is the page list; the drawer holds one request as a list of figures',
  'pages/project-detail/WorkOrderPlanVsActual.tsx': 'four columns fit the 560 px drawer (measured in Chromium: 527 of 527 px); the other tables are page sections',
  'pages/project-detail/tabs/BillingTab.tsx': 'the contract lines panel gets its approved width and columns in #3887',
  'pages/stock/StockSetup.tsx': 'the table is the page list; the drawer holds a list of checkboxes',
  'src/components/procurement/ProcurementBlock.tsx': 'the table is the purchase list; the drawer holds one purchase as figures and lists',
};

const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** The file draws a drawer and a table, and no table says when it becomes cards. */
export function unmeasured(text) {
  const source = code(text);
  return /<Drawer\b/.test(source) && /<(?:AutoPaged)?DataTable\b/.test(source) && !/\bcardBelow=/.test(source);
}

export function problems(files, exempt) {
  const found = Object.keys(files).filter((path) => unmeasured(files[path]));
  return [
    ...found.filter((path) => !(path in exempt)).map((path) =>
      `${path}: draws a Drawer and a DataTable but no table sets cardBelow. Measure the table in the drawer and set cardBelow, or add the file to EXEMPT in scripts/check-drawer-tables.mjs with the reason.`),
    ...Object.keys(exempt).filter((path) => !found.includes(path)).map((path) => `${path}: stale EXEMPT line, remove it`),
  ];
}

function load(root) {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === 'node_modules' || name === '__tests__') continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) files[relative(root, path)] = readFileSync(path, 'utf8');
    }
  };
  for (const dir of ['pages', 'src']) walk(join(root, dir));
  return files;
}

if (process.argv.includes('--self-test')) {
  const drawer = '<Drawer open width="lg"><DataTable<Line> rows={rows} /></Drawer>';
  const cases = [
    ['a table in a drawer with no cardBelow', 1, problems({ 'a.tsx': drawer }, {})],
    ['a table that pages itself', 1, problems({ 'a.tsx': '<Drawer><AutoPagedDataTable rows={rows} /></Drawer>' }, {})],
    ['cardBelow only in a comment', 1, problems({ 'a.tsx': `// cardBelow={720}\n${drawer}` }, {})],
    ['the same table with cardBelow', 0, problems({ 'a.tsx': drawer.replace('rows=', 'cardBelow={720} rows=') }, {})],
    ['a drawer without a table', 0, problems({ 'a.tsx': '<Drawer><p /></Drawer><DrawerSection />' }, {})],
    ['a table without a drawer', 0, problems({ 'a.tsx': '<DataTable rows={rows} />' }, {})],
    ['an exempt file', 0, problems({ 'a.tsx': drawer }, { 'a.tsx': 'why' })],
    ['a stale exempt line', 1, problems({ 'a.tsx': '<p />' }, { 'a.tsx': 'why' })],
  ];
  for (const [what, want, got] of cases) {
    if (got.length !== want) { console.error(`check-drawer-tables self-test: ${what}: ${JSON.stringify(got)}`); process.exit(1); }
  }
  console.log(`check-drawer-tables self-test: ${cases.length} cases`);
  process.exit(0);
}

const failures = problems(load(APP), EXEMPT);
if (failures.length) { console.error(`check-drawer-tables: ${failures.length} problem(s)\n  ${failures.join('\n  ')}`); process.exit(1); }
console.log(`check-drawer-tables: every table beside a drawer sets cardBelow (${Object.keys(EXEMPT).length} exempt files)`);
