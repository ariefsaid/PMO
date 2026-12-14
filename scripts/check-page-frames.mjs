#!/usr/bin/env node
/** Page-level frame styling is grandfathered by exact source line, and the baseline only shrinks. */
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ts = createRequire(join(root, 'pmo-portal/package.json'))('typescript');

export function frames(text) {
  const source = ts.createSourceFile('page.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found = {};
  function visit(node) {
    if (ts.isJsxAttribute(node) && node.name.getText(source) === 'className' && node.initializer) {
      const literals = [];
      function collect(child) {
        if (ts.isStringLiteral(child) || ts.isNoSubstitutionTemplateLiteral(child) || ts.isTemplateHead(child) || ts.isTemplateMiddle(child) || ts.isTemplateTail(child)) literals.push(child.text);
        else ts.forEachChild(child, collect);
      }
      collect(node.initializer);
      const tokens = literals.join(' ').split(/\s+/);
      const has = (pattern) => tokens.some((token) => pattern.test(token));
      const framed = has(/(?:^|:)rounded-(?:md|lg|xl)$/) && has(/(?:^|:)border(?:-.+)?$/);
      if (framed || has(/(?:^|:)bg-card(?:\/.+)?$/) || has(/(?:^|:)shadow-(?!none$).+$/)) {
        const start = source.text.lastIndexOf('\n', node.getStart(source) - 1) + 1;
        const nextNewline = source.text.indexOf('\n', node.end);
        const key = source.text.slice(start, nextNewline < 0 ? undefined : nextNewline).trim();
        found[key] = (found[key] ?? 0) + 1;
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

/** The `panel-card` CSS class bundles border, rounding and background, so frames() cannot see it (14 Dec 2026). */
export function panelCards(text) {
  const found = {};
  for (const line of text.split('\n')) if (/(?:^|[\s"'`:])panel-card(?:[\s"'`]|$)/.test(line)) found[line.trim()] = (found[line.trim()] ?? 0) + 1;
  return found;
}

export function compare(actual, allowed) {
  const failures = [];
  for (const path of new Set([...Object.keys(actual), ...Object.keys(allowed)])) {
    for (const key of new Set([...Object.keys(actual[path] ?? {}), ...Object.keys(allowed[path] ?? {})])) {
      const now = actual[path]?.[key] ?? 0;
      const was = allowed[path]?.[key] ?? 0;
      if (now !== was) failures.push(`${path}: ${now > was ? 'new frame styling' : 'stale baseline entry'}: ${key}`);
    }
  }
  return failures;
}

export function shrink(allowed, actual) {
  const result = {};
  for (const [path, entries] of Object.entries(allowed)) {
    for (const [key, count] of Object.entries(entries)) {
      const keep = Math.min(count, actual[path]?.[key] ?? 0);
      if (keep) (result[path] ??= {})[key] = keep;
    }
  }
  return result;
}

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : /\.tsx$/.test(path) && !/\.test\.tsx$|\/__tests__\//.test(path) ? [path] : [];
  });
}

if (process.argv.includes('--self-test')) {
  const eq = (actual, expected, name) => { if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${name}: ${JSON.stringify(actual)}`); };
  eq(Object.keys(frames('<div className="rounded-md border p-3"/>')).length, 1, 'rounded border');
  eq(Object.keys(frames('<div className={cn("rounded-lg", active && "border-border")}/>')).length, 1, 'conditional frame');
  eq(Object.keys(frames('<div className="bg-card"/>\n<div className="shadow-md"/>')).length, 2, 'card and shadow');
  eq(Object.keys(frames('<div className="[&amp;>*]:bg-card hover:shadow-[0_2px_8px_black]"/>')).length, 1, 'arbitrary variants and shadows');
  eq(Object.keys(frames('<div className="bg-card/50"/>')).length, 1, 'translucent card');
  eq(frames('<div className="rounded-md p-3 shadow-none"/>'), {}, 'non-frame styling');
  eq(compare({ p: { a: 1, b: 1 } }, { p: { a: 2 } }).length, 2, 'new and stale classes');
  eq(compare({ p: frames('<section className="bg-card"/>') }, { p: frames('<div className="bg-card"/>') }).length, 2, 'changed line with same styling');
  eq(shrink({ p: { a: 2 } }, { p: { a: 1, b: 1 }, q: { c: 1 } }), { p: { a: 1 } }, 'baseline cannot grow');
  eq(Object.keys(panelCards('<div className="panel-card mb-4"/>')).length, 1, 'bundled frame class');
  eq(panelCards('<div className="panel-card-seam"/>'), {}, 'seam modifier alone');
  console.log('check-page-frames self-test passed');
  process.exit(0);
}

// Library and template folders own their frames; everything else is checked.
const LIBRARY = /pmo-portal\/src\/components\/(shadcn|reui|templates|blocks)\//;
const CHECKS = [
  { baselineFile: 'scripts/page-frames-baseline.json', find: frames, dirs: ['pmo-portal/pages'] },
  { baselineFile: 'scripts/panel-card-baseline.json', find: panelCards, dirs: ['pmo-portal/pages', 'pmo-portal/src'] },
];
let failed = false;
for (const { baselineFile, find, dirs } of CHECKS) {
const actual = {};
for (const file of dirs.flatMap((dir) => walk(join(root, dir)))) {
  if (LIBRARY.test(relative(root, file))) continue;
  const entries = find(readFileSync(file, 'utf8'));
  if (Object.keys(entries).length) actual[relative(root, file)] = entries;
}
const path = join(root, baselineFile);
const allowed = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
if (process.argv.includes('--update')) {
  writeFileSync(path, JSON.stringify(allowed ? shrink(allowed, actual) : actual, null, 2) + '\n');
  console.log(`${baselineFile} ${allowed ? 'lowered' : 'created'}`);
  continue;
}
if (!allowed) throw new Error(`${baselineFile} is missing`);
const failures = compare(actual, allowed);
const ref = process.env.UI_LIBRARY_BASE || 'origin/dev';
let base = spawnSync('git', ['show', `${ref}:${baselineFile}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
// Before the first merge to the base branch, protect a baseline already committed on this branch too.
let comparison = ref;
if (base.status !== 0) {
  comparison = 'HEAD';
  base = spawnSync('git', ['show', `HEAD:${baselineFile}`], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
}
if (base.status === 0) {
  const baseline = JSON.parse(base.stdout);
  for (const [file, entries] of Object.entries(allowed)) for (const [key, count] of Object.entries(entries)) {
    if (count > (baseline[file]?.[key] ?? 0)) failures.push(`${file}: baseline increased against ${comparison}: ${key}`);
  }
}
if (failures.length) { console.error(`check-page-frames (${baselineFile}): ${failures.length} problem(s)\n  ${failures.slice(0, 40).join('\n  ')}`); failed = true; }
}
if (failed) process.exit(1);
console.log('check-page-frames passed');
