#!/usr/bin/env node
/**
 * Guard: every block and page template has a row on docs/ui-catalog.md.
 * A block is a file in pmo-portal/src/components/blocks/, a page template a file in
 * pmo-portal/src/components/templates/ (one .tsx per piece, or a folder holding its index.tsx).
 * The pieces that predate those folders sit in src/components/ui/ and are listed in LEGACY.
 * A piece has a row when the first cell of a table row on the page is its name in backticks.
 *
 * Run: node scripts/check-catalog.mjs [--self-test]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PAGE = 'docs/ui-catalog.md';
const COMP = 'pmo-portal/src/components';
const FOLDERS = ['blocks', 'templates'];
const LEGACY = ['KPITile', 'StatTiles'].map((n) => `${COMP}/ui/${n}.tsx`);

/** Piece name for a repo-relative path, or null when the file is not a piece. */
export function pieceName(path) {
  if (/\.(test|stories)\.tsx?$/.test(path) || !/\.tsx$/.test(path)) return null;
  if (LEGACY.includes(path)) return path.split('/').pop().replace(/\.tsx$/, '');
  for (const f of FOLDERS) {
    const m = path.match(new RegExp(`^${COMP}/${f}/(?:([^/]+)\\.tsx|([^/]+)/index\\.tsx)$`));
    if (m) return m[1] ?? m[2];
  }
  return null;
}

/** Names with a row: a table row whose first cell is `Name`. */
export function rowNames(md) {
  return new Set([...md.matchAll(/^\|\s*`([A-Za-z0-9_]+)`\s*\|/gm)].map((m) => m[1]));
}

export function missing(paths, md) {
  const rows = rowNames(md);
  return paths
    .map((p) => [p, pieceName(p)])
    .filter(([, n]) => n && !rows.has(n))
    .map(([p, n]) => `${p}: no row for ${n} on ${PAGE}. Add one (name, tier, what it does, use when, example screen).`);
}

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) { console.error(`check-catalog self-test: ${what}: ${JSON.stringify(a)}`); process.exit(1); } };
  const planted = `${COMP}/blocks/FilterChips.tsx`;
  const md = '| Name | Tier |\n|---|---|\n| `ListPage` | template |\n| `KPITile` | block |\n';
  eq(missing([planted], md).length, 1, 'planted block with no row fails');
  eq(missing([planted], `${md}| \`FilterChips\` | block |\n`), [], 'passes once the row is added');
  eq(missing([`${COMP}/templates/FormDialog/index.tsx`], md).length, 1, 'template folder fails');
  eq(missing([`${COMP}/templates/ListPage.tsx`], md), [], 'template piece with a row');
  eq(missing([`${COMP}/ui/KPITile.tsx`], md), [], 'legacy piece with a row');
  eq(missing([`${COMP}/ui/StatTiles.tsx`], md).length, 1, 'legacy piece with no row');
  eq(missing([`${COMP}/blocks/FilterChips.test.tsx`, `${COMP}/ui/Button.tsx`, `${COMP}/blocks/helpers.ts`], md), [], 'tests, other files and non-tsx ignored');
  process.exit(0);
}

const md = readFileSync(join(REPO, PAGE), 'utf8');
const paths = walk(join(REPO, COMP)).map((f) => f.slice(REPO.length + 1));
const failures = missing(paths, md);
if (failures.length) { console.error(`check-catalog: ${failures.length} problem(s)\n  ${failures.join('\n  ')}`); process.exit(1); }
console.log(`check-catalog: ${paths.filter(pieceName).length} pieces, all have a row`);
