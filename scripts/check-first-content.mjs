#!/usr/bin/env node
/**
 * Guard: a screen that holds a section waiting for first content marks that first content (#3541).
 *
 * `AfterFirstData` holds secondary reads until the screen's `data-first-content` marker says `ready`. Without a
 * marker it has to guess from loading texts and a quiet second, so the waiting section starts late.
 *
 * From each routed page (the `import()`s in ROUTE_FILES) the guard follows the app's own imports. It stops at a
 * file that can say `ready`: that file answers for everything it renders. A file that calls `useAfterFirstData()`
 * and is reached without passing such a file fails. A marker value outside pending, ready and error fails too:
 * the page timer reads any other word as content.
 *
 * It reads the source only. That a marker says `ready` at the right moment is for the page's own test.
 *
 * Run: node scripts/check-first-content.mjs [--self-test]
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '../pmo-portal');
const ROUTE_FILES = ['routePreload.ts', 'appRoutes.tsx', 'src/components/shell/lightPages.ts'];
/** The app frame around every page waits by design; it is not a section of a screen. */
const FRAME = /^src\/(components\/(shell|feedback)|lib\/agent)\//;
/** Waiting files that need no marker of their own above them. A stale entry fails. */
const EXEMPT = {
  'pages/project-detail/ProjectDetail.tsx': 'waits for its Activity drawer and code downloads; each tab marks its own first content',
  'pages/project-detail/ProjectSections.tsx': 'marks its own loading states; each tab marks its own first content',
  'pages/project-detail/ProjectStatementCatalogue.tsx': 'starts a read on the Overview, which OverviewContent marks',
  'pages/project-detail/ProjectPerformance.tsx': 'drawn inside OverviewContent, which marks the Overview',
  'pages/project-detail/tabs/MaterialsTab.tsx': 'ConsumptionReport, first on the tab, marks it',
  'pages/project-detail/tabs/ProcurementTab.tsx': 'ProcurementPage, first on the tab, marks it',
};

const code = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
/** A wait that only moves a code download draws nothing. */
const waits = (text) => /\buseAfterFirstData\(\)/.test(code(text).replace(/useDeferredRoutePreload\([^;]*;/g, ''));
const attribute = (text, name) => [...code(text).matchAll(new RegExp(`\\b${name}=(?:"([^"]*)"|\\{((?:[^{}]|\\{[^{}]*\\})*)\\})`, 'g'))]
  .map((m) => (m[1] === undefined ? m[2] : `'${m[1]}'`));
/** The attribute can say ready, or a component is told to mark its content. A literal "pending" alone is neither. */
const marks = (text) => attribute(text, 'data-first-content').some((value) => /'ready'|firstContentState\(/.test(value) || !/'/.test(value))
  || attribute(text, 'firstContent').some((value) => value !== "'pending'");
const markerValues = (text) => [...attribute(text, 'data-first-content'), ...attribute(text, 'firstContent')];

/** Marker words the gate and the page timer do not know. */
export const unknownWords = (text) => markerValues(text)
  .flatMap((value) => [...value.matchAll(/[?:]\s*'([^']*)'|^\s*'([^']*)'\s*$/g)].map((m) => m[1] ?? m[2]))
  .filter((word) => !['pending', 'ready', 'error'].includes(word));

/** Imports that run: `import type`, `typeof import()` and `import('./x').SomeType` do not. */
const imports = (text) => [
  ...[...code(text).matchAll(/(?:^|\n)\s*(?:import|export)\s+(?!type\b)[^;'"]*?from\s+['"]([^'"]+)['"]/g)].map((m) => m[1]),
  ...[...code(text).matchAll(/(?<!typeof )\bimport\(\s*['"]([^'"]+)['"]\s*\)(?!\s*\.\s*[A-Z])/g)].map((m) => m[1]),
];

function resolveImport(from, spec, files) {
  const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? join(dirname(from), spec) : null;
  if (base === null) return null;
  return [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`].find((path) => path in files) ?? null;
}

/** Unmarked chains from a routed page to a waiting file: [{ page, file, chain }], one per page and file. */
export function unmarkedWaits(files, routeFiles, exempt = {}) {
  const pages = new Set(routeFiles.flatMap((route) => imports(files[route] ?? '')
    .map((spec) => resolveImport(route, spec, files)).filter((path) => path?.startsWith('pages/'))));
  const found = [];
  for (const page of pages) {
    const seen = new Set([page]);
    const queue = [[page]];
    while (queue.length) {
      const chain = queue.shift();
      const file = chain.at(-1);
      if (FRAME.test(file) || marks(files[file])) continue;
      if (waits(files[file]) ) found.push({ page, file, chain });
      if (waits(files[file]) && !(file in exempt)) continue;
      for (const spec of imports(files[file])) {
        const next = resolveImport(file, spec, files);
        if (next && /\.tsx?$/.test(next) && !seen.has(next)) { seen.add(next); queue.push([...chain, next]); }
      }
    }
  }
  return found;
}

export function problems(files, routeFiles, exempt = {}) {
  const found = unmarkedWaits(files, routeFiles, exempt);
  const used = new Set(found.map(({ file }) => file));
  return [
    ...found.filter(({ file }) => !(file in exempt)).map(({ file, chain }) =>
      `${file} waits for first content, but no file on the way marks it: ${chain.join(' > ')}`),
    ...Object.keys(exempt).filter((file) => !used.has(file)).map((file) => `${file}: stale EXEMPT entry, remove it`),
    ...Object.entries(files).flatMap(([file, text]) => unknownWords(text).map((word) =>
      `${file}: data-first-content '${word}' is not pending, ready or error`)),
  ];
}

function load(root) {
  const files = {};
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (name === 'node_modules' || name === '__tests__') continue;
      if (statSync(path).isDirectory()) walk(path);
      else if (/\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name)) files[relative(root, path)] = readFileSync(path, 'utf8');
    }
  };
  for (const dir of ['pages', 'src']) walk(join(root, dir));
  for (const route of ROUTE_FILES) if (existsSync(join(root, route))) files[route] = readFileSync(join(root, route), 'utf8');
  return files;
}

function selfTest() {
  const route = { 'routes.ts': "const A = lazy(() => import('@/pages/A'));" };
  const section = "const ready = useAfterFirstData();";
  const run = (files, exempt) => problems({ ...route, ...files }, ['routes.ts'], exempt).length;
  const cases = [
    ['a new page with an unmarked waiting section', 1, run({ 'pages/A.tsx': "import { S } from './S';", 'pages/S.tsx': section })],
    ['a page that waits by itself', 1, run({ 'pages/A.tsx': section })],
    ['a waiting section behind a lazy import', 1, run({ 'pages/A.tsx': "lazy(() => import('./S'))", 'pages/S.tsx': section })],
    ['a page that marks its first content', 0, run({ 'pages/A.tsx': "import { S } from './S';\n<div data-first-content={q.isPending ? 'pending' : 'ready'}>", 'pages/S.tsx': section })],
    ['a page that passes its state to the list page', 0, run({ 'pages/A.tsx': `${section}\n<ListPage firstContent={firstContentState(q)}>` })],
    ['a marker that never says ready', 1, run({ 'pages/A.tsx': `${section}\n<div data-first-content="pending">` })],
    ['a component told to mark its content', 0, run({ 'pages/A.tsx': `${section}\n<Comments firstContent={open && tab === 'comments'} />` })],
    ['a list page that only says pending', 1, run({ 'pages/A.tsx': `${section}\n<ListPage firstContent="pending">` })],
    ['a marker in a comment', 1, run({ 'pages/A.tsx': `${section}\n// <div data-first-content="ready">` })],
    ['a wait for a code download', 0, run({ 'pages/A.tsx': 'const p = useDeferredRoutePreload(load, useAfterFirstData());' })],
    ['a type-only import', 0, run({ 'pages/A.tsx': "import type { S } from './S';", 'pages/S.tsx': section })],
    ['a type read through import()', 0, run({ 'pages/A.tsx': "let split: import('./S').Split;", 'pages/S.tsx': section })],
    ['the app frame', 0, run({ 'pages/A.tsx': "import { S } from '@/src/components/shell/S';", 'src/components/shell/S.tsx': section })],
    ['a file no route reaches', 0, run({ 'pages/A.tsx': '', 'pages/S.tsx': section })],
    ['an exempt file', 0, run({ 'pages/A.tsx': section }, { 'pages/A.tsx': 'reason' })],
    ['a stale exemption', 1, run({ 'pages/A.tsx': '' }, { 'pages/A.tsx': 'reason' })],
    ['a loading word the page timer reads as content', 1, run({ 'pages/A.tsx': "<div data-first-content={p ? 'loading' : 'ready'}>" })],
    ['a comparison inside a marker', 0, run({ 'pages/A.tsx': "<div data-first-content={(tab === 'x' ? a : b) ? 'pending' : 'ready'}>" })],
  ];
  const failed = cases.filter(([, want, got]) => want !== got);
  for (const [name, want, got] of failed) console.error(`check-first-content self-test: ${name}: expected ${want} problem(s), got ${got}`);
  if (failed.length) process.exit(1);
  console.log(`check-first-content: self-test OK (${cases.length} cases)`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) selfTest();
  else {
    const found = problems(load(APP), ROUTE_FILES, EXEMPT);
    if (found.length) {
      console.error(`check-first-content: ${found.length} problem(s)\n  ${found.join('\n  ')}\nMark the screen's first content: data-first-content or ListPage firstContent, with firstContentState(query).`);
      process.exit(1);
    }
    console.log('check-first-content: every screen with a waiting section marks its first content');
  }
}
