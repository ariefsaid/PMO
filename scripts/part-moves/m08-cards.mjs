#!/usr/bin/env node
/**
 * Part move m08-cards (#3478). Rewrites every import of the names below from the hand-built barrel
 * (`@/src/components/ui`) or the old direct paths to their new home in `src/components/blocks/`.
 * Other names on the same import line stay where they are. Idempotent. Touches only these names.
 *
 *   Card, CardHead, CardPad, CardProps, CardHeadingLevel      -> blocks/Card
 *   RecordSection, RecordStack, RecordSectionProps            -> blocks/RecordSection
 *   SectionHeader, SectionHeaderProps                         -> blocks/SectionHeader
 *
 * Also moves an own-name entry of a `vi.mock('@/src/components/ui', () => ({ ... }))` factory into a
 * `vi.mock` of the new path. Skips sign-in and permission files (src/auth/): the old path keeps working.
 * No prop renames: the API is unchanged.
 *
 * Run from anywhere: node scripts/part-moves/m08-cards.mjs [--dry]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(REPO, 'pmo-portal');
const BARREL = '@/src/components/ui';
const NEW = '@/src/components/blocks/';
const HOME = {
  Card: 'Card', CardHead: 'Card', CardPad: 'Card', CardProps: 'Card', CardHeadingLevel: 'Card',
  RecordSection: 'RecordSection', RecordStack: 'RecordSection', RecordSectionProps: 'RecordSection',
  SectionHeader: 'SectionHeader', SectionHeaderProps: 'SectionHeader',
};
const MODULES = ['Card', 'RecordSection', 'SectionHeader'];
const SKIP_DIR = /(^|\/)(node_modules|dist|build|coverage|\.git|e2e-results|playwright-report)(\/|$)/;
// Sign-in and permission files keep the old path (it still works through the shim).
const SKIP_FILE = /(^|\/)src\/auth\/|(^|\/)src\/components\/ui\/(Card|RecordSection|SectionHeader|index)\.tsx?$|(^|\/)src\/components\/blocks\/(Card|RecordSection|SectionHeader)\.tsx$/;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const rel = relative(APP, full);
    if (SKIP_DIR.test(rel)) continue;
    if (statSync(full).isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/\.d\.ts$/.test(name)) out.push(full);
  }
  return out;
}

/** Rewrite named imports from the barrel. */
function rewriteBarrelImports(text) {
  const re = new RegExp(`import(\\s+type)?\\s*\\{([^}]*)\\}\\s*from\\s*(['"])${esc(BARREL)}\\3;?([ \\t]*\\n)?`, 'g');
  return text.replace(re, (whole, typeKw, body, quote, nl) => {
    const parts = body.split(',').map((p) => p.trim()).filter(Boolean);
    const baseName = (p) => p.replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();
    const owned = parts.filter((p) => HOME[baseName(p)]);
    if (owned.length === 0) return whole;
    const kept = parts.filter((p) => !HOME[baseName(p)]);
    const kw = typeKw ? 'import type' : 'import';
    const eol = nl ? '\n' : '';
    const out = [];
    if (kept.length) {
      const multiline = /\n/.test(body);
      out.push(multiline
        ? `${kw} {\n${kept.map((p) => `  ${p},`).join('\n')}\n} from ${quote}${BARREL}${quote};`
        : `${kw} { ${kept.join(', ')} } from ${quote}${BARREL}${quote};`);
    }
    for (const mod of MODULES) {
      const specs = owned.filter((p) => HOME[baseName(p)] === mod);
      if (specs.length) out.push(`${kw} { ${specs.join(', ')} } from ${quote}${NEW}${mod}${quote};`);
    }
    return out.join('\n') + (eol || '\n');
  });
}

/** Rewrite the old direct paths (imports, dynamic imports, vi.mock paths). */
function rewriteDirectPaths(text) {
  let out = text;
  for (const mod of MODULES) {
    out = out.replace(new RegExp(`(['"])${esc(BARREL)}/${mod}\\1`, 'g'), `$1${NEW}${mod}$1`);
  }
  return out;
}

/** Index of the bracket that closes the one at `open`, skipping strings, template text and comments. */
function matchClose(text, open) {
  const pairs = { '{': '}', '(': ')', '[': ']' };
  const stack = [];
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else if (pairs[c]) stack.push(pairs[c]);
    else if (c === ')' || c === '}' || c === ']') {
      if (stack.pop() !== c) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}

/** Split an object literal body on its top-level commas. Returns [{ text, start, end }]. */
function splitTopLevel(text, from, to) {
  const items = [];
  let depth = 0;
  let start = from;
  for (let i = from; i < to; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') {
      for (i++; i < to && text[i] !== c; i++) if (text[i] === '\\') i++;
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < to && text[i] !== '\n') i++;
    } else if (c === '/' && text[i + 1] === '*') {
      i = text.indexOf('*/', i + 2) + 1;
    } else if ('{(['.includes(c)) depth++;
    else if ('})]'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      items.push({ start, end: i + 1 });
      start = i + 1;
    }
  }
  if (text.slice(start, to).trim()) items.push({ start, end: to });
  return items;
}

/** Move an own-name entry of an expression-bodied `vi.mock('<barrel>', () => ({ ... }))` factory. */
function rewriteMockFactories(text) {
  const head = new RegExp(`vi\\.mock\\(\\s*(['"])${esc(BARREL)}\\1\\s*,\\s*\\(\\s*\\)\\s*=>\\s*\\(\\s*\\{`, 'g');
  let out = text;
  let m;
  head.lastIndex = 0;
  while ((m = head.exec(out))) {
    const objOpen = m.index + m[0].length - 1;
    const objClose = matchClose(out, objOpen);
    if (objClose < 0) continue;
    const callOpen = out.indexOf('(', m.index);
    const callClose = matchClose(out, callOpen);
    if (callClose < 0) continue;
    const items = splitTopLevel(out, objOpen + 1, objClose).map((it) => ({
      ...it, key: /^\s*(?:\/\/[^\n]*\n\s*)*([A-Za-z_$][\w$]*)\s*:/.exec(out.slice(it.start, it.end))?.[1],
    }));
    const mine = items.filter((it) => HOME[it.key]);
    if (mine.length === 0) continue;
    let end = callClose + 1;
    if (out[end] === ';') end++;
    const added = [];
    for (const mod of MODULES) {
      const group = mine.filter((it) => HOME[it.key] === mod);
      if (!group.length) continue;
      const body = group.map((it) => out.slice(it.start, it.end).trim().replace(/,$/, '')).join(',\n  ');
      added.push(`vi.mock('${NEW}${mod}', () => ({\n  ${body},\n}));`);
    }
    // Cut the entries out (last first, so earlier offsets stay valid), then add the new mocks after the call.
    let next = out;
    for (const it of [...mine].reverse()) next = next.slice(0, it.start) + next.slice(it.end);
    const shift = out.length - next.length;
    next = next.slice(0, end - shift) + '\n' + added.join('\n') + next.slice(end - shift);
    out = next.replace(/\{\s*\n(\s*\n)+/g, '{\n');
    head.lastIndex = 0;
  }
  return out;
}

const dry = process.argv.includes('--dry');
let changed = 0;
const changedFiles = [];
for (const file of walk(APP)) {
  const rel = relative(APP, file);
  if (SKIP_FILE.test(rel)) continue;
  const before = readFileSync(file, 'utf8');
  if (!before.includes('components/ui')) continue;
  let after = rewriteMockFactories(before);
  after = rewriteBarrelImports(after);
  after = rewriteDirectPaths(after);
  if (after !== before) {
    changed++;
    changedFiles.push(rel);
    if (!dry) writeFileSync(file, after);
  }
}
console.log(`m08-cards: ${changed} file(s) ${dry ? 'would change' : 'changed'}`);
if (process.argv.includes('--list')) console.log(changedFiles.join('\n'));
