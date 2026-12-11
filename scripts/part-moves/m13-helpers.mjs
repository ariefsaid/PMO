#!/usr/bin/env node
/**
 * Part move m13-helpers (#3478): the helper files of the hand-built set move to their tier.
 *   hooks            src/components/ui/use*.ts  ->  src/hooks/
 *   pure functions   every other file below    ->  src/lib/ui/
 * This script points every import at the new home. It renames nothing.
 *
 * In pmo-portal/ (.ts, .tsx, .mts, .js, .jsx, .mjs, .cjs) it rewrites:
 *   - the path of a moved file wherever code quotes it: an import, a dynamic import, vi.mock,
 *     vi.importActual:
 *       import { useIsDesktop } from '@/src/components/ui/useIsDesktop';
 *     becomes
 *       import { useIsDesktop } from '@/src/hooks/useIsDesktop';
 *   - an import from the barrel that names a moved helper among other names. The other names stay
 *     on their line, and each moved helper gets an import of its own:
 *       import { Button, useUrlFilters, type Column } from '@/src/components/ui';
 *     becomes
 *       import { Button, type Column } from '@/src/components/ui';
 *       import { useUrlFilters } from '@/src/hooks/useUrlFilters';
 *   - a vi.mock factory of the barrel that replaces a moved helper. The helper gets a mock of its
 *     own module after the barrel mock, and it leaves the barrel factory.
 *
 * It does not touch a name it does not own. It skips src/auth/. It leaves src/components/ui/ alone: those files are
 * other parts, and they reach the moved files through the one-line re-export files at the old
 * paths. `--inside-ui` rewrites them too, for the day those re-export files go.
 *
 * Needs nothing beyond Node. A second run changes no file: each rewritten file is rewritten once
 * more in memory and has to come out the same. A file that needs a hand rewrite is left as it is,
 * named in the report, and makes the exit code 1. Every other file is rewritten all the same.
 *
 * Run from any folder:
 *   node scripts/part-moves/m13-helpers.mjs              rewrite
 *   node scripts/part-moves/m13-helpers.mjs --check      list what would change, write nothing
 *   node scripts/part-moves/m13-helpers.mjs --self-test  the rewrite on planted inputs
 */
import { lstatSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = 'pmo-portal';
const OLD_DIR = `${APP}/src/components/ui`;
const BARREL = `${OLD_DIR}/index`;
const HOOKS = 'src/hooks';
const LIB = 'src/lib/ui';
const SOURCE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-consent', 'coverage', 'playwright-report', 'test-results', '.tsbuild', '.git', '.vite']);

/** The move: [file in src/components/ui, its new folder inside pmo-portal, every name it exports]. */
export const MOVES = [
  ['cn', LIB, ['cn']],
  ['useIsDesktop', HOOKS, ['useIsDesktop']],
  ['useIsNarrow', HOOKS, ['useIsNarrow']],
  ['useUrlFilters', HOOKS, ['useUrlFilters', 'useUpdateQuery']],
  ['usePageParam', HOOKS, ['parsePageParam', 'useClampPage']],
  ['useLiveRowProps', HOOKS, ['useLiveRowProps', 'rowContentKey']],
  ['useExitPresence', HOOKS, ['useExitPresence']],
  ['useOverlayPortalContainer', HOOKS, ['useOverlayPortalContainer']],
  ['useTableColumnSizing', HOOKS, ['useTableColumnSizing', 'columnMinSize', 'columnMaxSize', 'columnDefaultSize', 'readColumnSizing', 'ColumnSizeConfig']],
  ['backgroundInert', LIB, ['acquireBackgroundInert']],
  ['menuStyles', LIB, ['menuPopupClass', 'menuPopupOrigin', 'menuItemClass', 'menuSeparatorClass', 'menuItemDanger']],
  ['pageWindow', LIB, ['pageWindow']],
  ['tabIds', LIB, ['tabId', 'tabPanelId']],
  ['lateTextRows', LIB, ['isMostUrgentLateRow']],
  ['readStateModel', LIB, ['resolveReadState', 'ReadQueryLike', 'ReadStatePhase', 'ResolveReadStateOptions']],
].map(([file, folder, names]) => ({ file, names, oldKey: `${OLD_DIR}/${file}`, target: `@/${folder}/${file}` }));

/** name -> the import path of its new home. Only these names are touched. */
const HOME = new Map(MOVES.flatMap((m) => m.names.map((n) => [n, m.target])));
/** key of an old file (see moduleKey) -> its move. */
const OLD_FILE = new Map(MOVES.map((m) => [m.oldKey, m]));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ── Reading the code ────────────────────────────────────────────────────────
// A mask of the same length as the file: comments, string contents, template literals and regex
// literals are blanks, so a search never matches inside them. The quotes of a plain string stay,
// and `strings` lists where each plain string is.

const isSpace = (c) => c === ' ' || c === '\n' || c === '\t' || c === '\r';
const isIdentStart = (c) => /[A-Za-z_$]/.test(c);
const skipSpace = (mask, i) => { while (i < mask.length && isSpace(mask[i])) i++; return i; };
const wordAt = (mask, i) => /^[A-Za-z_$][\w$]*/.exec(mask.slice(i, i + 200))?.[0] ?? '';
const KEYWORDS_BEFORE_REGEX = new Set(['return', 'typeof', 'case', 'in', 'of', 'new', 'delete', 'void', 'instanceof', 'do', 'else', 'yield', 'await', 'throw']);

function skipComment(text, i) {
  if (text[i + 1] === '/') { const e = text.indexOf('\n', i); return e < 0 ? text.length : e; }
  const e = text.indexOf('*/', i + 2);
  return e < 0 ? text.length : e + 2;
}

/** Index after a string or template literal that starts at i. A plain string ends at its line. */
function skipLiteral(text, i) {
  const quote = text[i];
  for (let j = i + 1; j < text.length;) {
    const c = text[j];
    if (c === '\\') { j += 2; continue; }
    if (c === quote) return j + 1;
    if (quote === '`' && c === '$' && text[j + 1] === '{') { j = skipExpression(text, j + 2); continue; }
    if (quote !== '`' && c === '\n') return j;
    j++;
  }
  return text.length;
}

/** Index after the `}` that closes a `${` whose body starts at i. */
function skipExpression(text, i) {
  for (let depth = 1, j = i; j < text.length;) {
    const c = text[j];
    if (c === "'" || c === '"' || c === '`') { j = skipLiteral(text, j); continue; }
    if (c === '/' && (text[j + 1] === '/' || text[j + 1] === '*')) { j = skipComment(text, j); continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return j + 1;
    j++;
  }
  return text.length;
}

/** Can a regex literal start at i? After `(`, `=`, `return` and the like yes; after a name, `)` or `]` it is a division. */
function regexCanStart(code, i) {
  for (let j = i - 1; j >= 0; j--) {
    const c = code[j];
    if (isSpace(c)) continue;
    if (c === '>') return code[j - 1] === '=';
    if (!/[A-Za-z_$]/.test(c)) return '([{,;=:!?&|+-*%~^'.includes(c);
    let k = j;
    while (k >= 0 && /[\w$]/.test(code[k])) k--;
    return KEYWORDS_BEFORE_REGEX.has(code.slice(k + 1, j + 1).join(''));
  }
  return true;
}

/** `{ mask, strings }` for one source text. */
export function maskCode(text) {
  const out = text.split('');
  const strings = [];
  const blank = (from, to) => { for (let k = from; k < to; k++) if (out[k] !== '\n') out[k] = ' '; };
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (c === '/' && (text[i + 1] === '/' || text[i + 1] === '*')) { const e = skipComment(text, i); blank(i, e); i = e; continue; }
    if (c === "'" || c === '"') {
      const e = skipLiteral(text, i);
      const closed = text[e - 1] === c;
      if (closed) strings.push({ start: i, end: e });
      blank(i + 1, closed ? e - 1 : e);
      i = e;
      continue;
    }
    if (c === '`') { const e = skipLiteral(text, i); blank(i + 1, e - 1); i = e; continue; }
    if (c === '/' && text[i - 1] !== '<' && regexCanStart(out, i)) {
      // A regex literal: to the next `/` outside a character class, on the same line.
      let close = -1;
      for (let cls = false, j = i + 1; j < text.length && text[j] !== '\n'; j++) {
        if (text[j] === '\\') { j++; continue; }
        if (text[j] === '[') cls = true;
        else if (text[j] === ']') cls = false;
        else if (text[j] === '/' && !cls) { close = j; break; }
      }
      if (close > i + 1) {
        let e = close + 1;
        while (/[a-z]/.test(text[e] ?? '')) e++;
        blank(i + 1, close);
        i = e;
        continue;
      }
    }
    i++;
  }
  return { mask: out.join(''), strings };
}

// ── Module keys ─────────────────────────────────────────────────────────────
// A specifier becomes a repo-relative path without extension, so `./cn`, `../ui/cn`,
// `@/src/components/ui/cn` and `@/src/components/ui/cn.ts` all give one key.

/** The key of a specifier used in `file` (a repo-relative path), or null for a package. */
export function moduleKey(spec, file) {
  if (spec.startsWith('@/')) spec = `${APP}/${spec.slice(2)}`;
  else if (spec.startsWith('.')) spec = posix.normalize(posix.join(posix.dirname(file), spec));
  else return null;
  return spec.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, '');
}

const isBarrel = (key) => key === BARREL || key === OLD_DIR;
const oldFileOf = (key) => OLD_FILE.get(key) ?? null;

// ── Lists: the items between two brackets ───────────────────────────────────

/** The items between the bracket at `open` and its pair at `close`: `{ start, end, text, typeOnly, name }`. */
export function parseList(mask, text, open, close) {
  const items = [];
  let start = -1;
  let depth = 0;
  for (let i = open + 1; i <= close; i++) {
    const c = mask[i];
    if (i === close || (c === ',' && depth === 0)) {
      const body = text.slice(start < 0 ? i : start, i);
      if (body.trim()) {
        const m = /^(type\s+)?([A-Za-z_$][\w$]*|'[^']*'|"[^"]*")(?:\s+as\s+[A-Za-z_$][\w$]*)?$/.exec(body.trim());
        items.push({
          start: start + (body.length - body.trimStart().length),
          end: start + body.trimEnd().length,
          text: body.trim(),
          typeOnly: Boolean(m?.[1]),
          name: m ? m[2].replace(/^['"]|['"]$/g, '') : null,
        });
      }
      start = -1;
      continue;
    }
    if (c === '{' || c === '(' || c === '[') depth++;
    else if (c === '}' || c === ')' || c === ']') depth--;
    if (start < 0 && !isSpace(c)) start = i;
  }
  return { open, close, items, mask: mask.slice(open + 1, close) };
}

/** The text between the brackets with the cut items gone. A kept item keeps its line, its indent and its comment. */
export function cutItems(text, list, cut) {
  const base = list.open + 1;
  const body = text.slice(base, list.close);
  const items = list.items.map((it) => ({ ...it, start: it.start - base, end: it.end - base, cut: cut(it) }));
  const kept = items.map((it, k) => (it.cut ? -1 : k)).filter((k) => k >= 0);
  if (!kept.length) return '';
  const pre = (k) => body.slice(k ? items[k - 1].end : 0, items[k].start);
  const post = (k) => body.slice(items[k].end, k + 1 < items.length ? items[k + 1].start : body.length);
  const comment = (s) => /^[\s,]*(\/\*[\s\S]*?\*\/|\/\/[^\n]*)/.exec(s)?.[1] ?? '';
  const blank = (s) => s.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*|,/g, '');
  const indent = (k) => /^\s*/.exec(body.slice(body.lastIndexOf('\n', items[k].start - 1) + 1))[0]; // of its line, up to the item
  const note = (k) => (comment(post(k)) ? ` ${comment(post(k))}` : '');
  let out = '';
  kept.forEach((k, p) => {
    if (p === 0) out += k === 0 ? pre(k) : blank(pre(k)); // what stood before it, without the cut item and its comma
    else {
      const q = kept[p - 1];
      // Nothing cut between the two: the text stays. Otherwise one comma, the kept comment, and a line break where there was one.
      out += q === k - 1 ? pre(k) : `,${note(q)}${body.slice(items[q].end, items[k].start).includes('\n') ? `\n${indent(k)}` : ' '}`;
    }
    out += items[k].text;
  });
  const last = kept[kept.length - 1];
  if (last === items.length - 1) return out + post(last);
  // The list kept its trailing comma: it keeps it.
  return `${out}${list.mask.slice(items[items.length - 1].end).includes(',') ? ',' : ''}${note(last)}${blank(post(items.length - 1))}`;
}

/** Index of the bracket that closes the one at `open`, on the mask. -1 when there is none. */
export function matchBracket(mask, open) {
  const close = { '{': '}', '(': ')', '[': ']', '<': '>' }[mask[open]];
  if (!close) return -1;
  for (let depth = 0, i = open; i < mask.length; i++) {
    if (close === '>' && mask[i] === '>' && mask[i - 1] === '=') continue; // `=>` inside type arguments
    if (mask[i] === mask[open]) depth++;
    else if (mask[i] === close && --depth === 0) return i;
  }
  return -1;
}

// ── The parts of the code this rewrite reads ────────────────────────────────

/** One import or export declaration that has a `from '...'`, or null. */
function parseDeclaration(mask, text, strings, start, keyword) {
  let i = skipSpace(mask, start + keyword.length);
  if (keyword === 'import' && (mask[i] === '(' || mask[i] === '.')) return null; // import() or import.meta
  let typeOnly = false;
  if (wordAt(mask, i) === 'type' && wordAt(mask, skipSpace(mask, i + 4)) !== 'from') {
    typeOnly = true;
    i = skipSpace(mask, i + 4);
  }
  let hasOther = false; // a default import or `* as name`
  let named = null;
  for (;;) {
    const c = mask[i];
    if (c === '{') {
      const close = matchBracket(mask, i);
      if (close < 0) return null;
      named = parseList(mask, text, i, close);
      i = close + 1;
      break;
    }
    if (c === '*' || isIdentStart(c)) {
      hasOther = true;
      i = isIdentStart(c) ? i + wordAt(mask, i).length : matchBracket(mask, i) + 1;
      i = skipSpace(mask, i);
      if (wordAt(mask, i) === 'as') i += 2;
      i = skipSpace(mask, i);
      if (mask[i] !== ',') break;
      i = skipSpace(mask, i + 1);
      continue;
    }
    return null;
  }
  i = skipSpace(mask, i);
  const str = strings.find((s) => s.start === skipSpace(mask, i + 4));
  if (wordAt(mask, i) !== 'from' || !str) return null;
  return {
    start, keyword, typeOnly, hasOther, named,
    quote: text[str.start],
    spec: text.slice(str.start + 1, str.end - 1),
    specStart: str.start,
    end: mask[str.end] === ';' ? str.end + 1 : str.end,
  };
}

/** A vi.mock or vi.doMock call whose path is a string, or null. */
function parseMockCall(mask, text, strings, start, calleeLength) {
  let i = skipSpace(mask, start + calleeLength);
  if (mask[i] === '<') i = matchBracket(mask, i) + 1; // type arguments
  i = skipSpace(mask, i);
  const close = matchBracket(mask, i);
  const str = strings.find((s) => s.start === skipSpace(mask, i + 1));
  if (mask[i] !== '(' || close < 0 || !str) return null;
  let comma = -1; // the comma after the path, at the top level of the arguments
  for (let depth = 0, j = i + 1; j < close && comma < 0; j++) {
    if ('([{'.includes(mask[j])) depth++;
    else if (')]}'.includes(mask[j])) depth--;
    else if (mask[j] === ',' && depth === 0) comma = j;
  }
  return {
    start, quote: text[str.start],
    spec: text.slice(str.start + 1, str.end - 1),
    specStart: str.start,
    factoryAt: comma < 0 ? close : skipSpace(mask, comma + 1),
    factory: comma < 0 ? null : text.slice(skipSpace(mask, comma + 1), close),
    end: mask[close + 1] === ';' ? close + 2 : close + 1,
  };
}

/**
 * The object a mock factory returns, or null for a shape this script does not read.
 *   spreadsActual  the object starts from the real module (`...actual`, `...await importOriginal()`, `...await vi.importActual('…')`)
 *   members        `{ key, value, start }` of its top-level properties; a spread has the key null
 */
export function parseFactory(factory) {
  const { mask } = maskCode(factory);
  let i = skipSpace(mask, 0);
  const isAsync = wordAt(mask, i) === 'async';
  if (isAsync) i = skipSpace(mask, i + 5);
  let param = null; // the name the factory gives `importOriginal`
  if (mask[i] === '(') {
    param = wordAt(mask, skipSpace(mask, i + 1)) || null;
    i = matchBracket(mask, i) + 1;
  } else if (isIdentStart(mask[i])) {
    param = wordAt(mask, i);
    i += param.length;
  }
  i = skipSpace(mask, i);
  if (mask[i] !== '=' || mask[i + 1] !== '>') return null;
  i = skipSpace(mask, i + 2);
  let objectOpen = -1;
  if (mask[i] === '(' && mask[skipSpace(mask, i + 1)] === '{') objectOpen = skipSpace(mask, i + 1);
  if (mask[i] === '{') {
    // A statement body: the first `return {` at its top level.
    const bodyClose = matchBracket(mask, i);
    for (let depth = 0, j = i; j < bodyClose && objectOpen < 0; j++) {
      if (mask[j] === '{' && j > i) depth++;
      else if (mask[j] === '}') depth--;
      else if (depth === 0 && wordAt(mask, j) === 'return' && mask[skipSpace(mask, j + 6)] === '{') objectOpen = skipSpace(mask, j + 6);
    }
  }
  if (objectOpen < 0) return null;
  const list = parseList(mask, factory, objectOpen, matchBracket(mask, objectOpen));
  if (list.items.some((it) => !/^(\.\.\.|[A-Za-z_$][\w$]*\s*(:[\s\S]*)?$)/.test(it.text))) return null; // a computed key or a method
  return {
    isAsync,
    list,
    spreadsActual: list.items.some((it) => {
      // `...actual`, `...await importOriginal()`, `...await vi.importActual('…')`, or a local that holds one of them.
      const expr = it.text.startsWith('...') ? it.text.slice(3) : '';
      const sources = [param, 'vi.importActual'].filter(Boolean).map(escapeRe).join('|');
      const holds = /^([A-Za-z_$][\w$]*)$/.exec(expr)?.[1];
      return new RegExp(`^[\\s(]*(?:await\\s+)?(?:${sources})\\b`).test(expr)
        || (param !== null && holds !== undefined && new RegExp(`\\b${escapeRe(holds)}\\s*=\\s*(?:await\\s+)?[\\s(]*(?:await\\s+)?${escapeRe(param)}\\b`).test(mask));
    }),
    members: list.items.map((it) => {
      const m = /^([A-Za-z_$][\w$]*)\s*(?::[\s\S]*)?$/.exec(it.text);
      return { start: it.start, key: m ? m[1] : null, value: it.text.startsWith('...') ? null : it.text.slice(it.text.indexOf(':') + 1).trim() || m[1] };
    }),
  };
}

// ── The rewrite of one file ─────────────────────────────────────────────────

/**
 * The new text of one file.
 *   text    the file with the edits applied
 *   edits   `{ start, end, text }`, in file coordinates, none overlapping
 *   notes   one entry per rewritten import or mock: 'old path', 'barrel' or 'barrel mock'
 *   errors  why a person has to rewrite this file
 *   inside  imports of an old path or barrel name that were left alone (inside src/components/ui)
 *   stable  a second rewrite of the result changes nothing
 */
export function rewriteSource(text, file, { insideUi = false, deep = true } = {}) {
  const edits = [];
  const notes = [];
  const errors = [];
  const inside = [];
  const { mask, strings } = maskCode(text);
  const quote = (spec, q) => `${q}${spec}${q}`;
  const covered = []; // where a declaration or a mock call was read, so step 4 looks only at the rest
  const leave = file.startsWith(`${OLD_DIR}/`) && file !== `${BARREL}.ts` && !insideUi;
  const lineEnd = (at) => {
    const nl = mask.indexOf('\n', at);
    return nl < 0 ? mask.length : nl;
  };

  // 1. The quoted path of a moved file, wherever it stands.
  for (const s of strings) {
    const spec = text.slice(s.start + 1, s.end - 1);
    const move = oldFileOf(moduleKey(spec, file) ?? '');
    if (!move) continue;
    const extension = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.exec(spec)?.[0] ?? ''; // an explicit extension stays
    if (leave) inside.push(move.file);
    else add({ start: s.start + 1, end: s.end - 1, text: move.target + extension }, 'old path');
  }

  // 2. Imports and exports.
  for (const m of mask.matchAll(/(?<![\w$.])(import|export)(?![\w$])/g)) {
    const decl = parseDeclaration(mask, text, strings, m.index, m[1]);
    if (!decl) continue;
    const key = moduleKey(decl.spec, file);
    const move = oldFileOf(key ?? '');
    if (move) {
      // Its path is rewritten in step 1. A name this move does not know stops the file.
      for (const it of decl.named?.items ?? []) {
        if (it.name !== null && !move.names.includes(it.name)) errors.push(`${it.name} is not a name this move knows in '${decl.spec}'`);
      }
      continue;
    }
    if (!key || !isBarrel(key)) continue;
    covered.push([decl.start, decl.end]);
    const mine = (decl.named?.items ?? []).filter((it) => HOME.has(it.name));
    if (!mine.length) continue;
    if (leave) { inside.push('barrel'); continue; }
    const groups = new Map();
    for (const it of mine) {
      const target = HOME.get(it.name);
      if (!groups.has(target)) groups.set(target, []);
      groups.get(target).push(it.text);
    }
    const semi = decl.end > decl.named.close && mask[decl.end - 1] === ';' ? ';' : '';
    const head = `${decl.keyword} ${decl.typeOnly ? 'type ' : ''}`;
    const news = [...groups].map(([target, names]) => `${head}{ ${names.join(', ')} } from ${quote(target, decl.quote)}${semi}`);
    const kept = decl.named.items.length - mine.length;
    if (kept === 0 && !decl.hasOther) {
      add({ start: decl.start, end: decl.end, text: news.join('\n') }, 'barrel');
      continue;
    }
    if (kept === 0) {
      const comma = mask.lastIndexOf(',', decl.named.open); // `import x, { }`: the braces go with their comma
      add({ start: comma, end: decl.named.close + 1, text: '' }, 'barrel');
    } else {
      add({ start: decl.named.open + 1, end: decl.named.close, text: cutItems(text, decl.named, (it) => HOME.has(it.name)) }, 'barrel');
    }
    // The new imports follow the old statement: on their own lines under it, or after it when it shares its line.
    const indent = mask.slice(mask.lastIndexOf('\n', decl.start) + 1, decl.start);
    add({ start: decl.end, end: decl.end, text: /^\s*$/.test(indent) && /^\s*$/.test(mask.slice(decl.end, lineEnd(decl.end))) ? news.map((n) => `\n${indent}${n}`).join('') : ` ${news.join(' ')}` });
  }

  // 3. Mocks of the barrel.
  for (const m of mask.matchAll(/(?<![\w$.])vi\.(mock|doMock)(?![\w$])/g)) {
    const call = parseMockCall(mask, text, strings, m.index, m[0].length);
    if (!call || !isBarrel(moduleKey(call.spec, file) ?? '')) continue;
    covered.push([call.specStart, call.end]);
    if (call.factory === null) continue;
    const parsed = parseFactory(call.factory);
    if (!parsed) {
      const mentioned = [...HOME.keys()].filter((n) => new RegExp(`(?<![\\w$.])${n}(?![\\w$])`).test(maskCode(call.factory).mask));
      if (mentioned.length) errors.push(`the barrel mock in this file replaces ${mentioned.join(', ')} in a shape the script does not read`);
      continue;
    }
    const overrides = parsed.members.filter((it) => HOME.has(it.key));
    if (!overrides.length) continue;
    const groups = new Map();
    for (const it of overrides) {
      const target = HOME.get(it.key);
      if (!groups.has(target)) groups.set(target, []);
      groups.get(target).push(`${it.key}: ${it.value}`);
    }
    const lineStart = mask.lastIndexOf('\n', call.start) + 1;
    const indent = mask.slice(lineStart, call.start);
    const ownLine = /^\s*$/.test(indent) && /^\s*$/.test(mask.slice(call.end, lineEnd(call.end)));
    const async = parsed.isAsync ? 'async ' : '';
    // Each moved helper gets a mock of its own module, with the real module under it where the barrel had it.
    const mocks = [...groups].map(([target, own]) => (parsed.spreadsActual
      ? [
        `${m[0]}(${quote(target, call.quote)}, ${async}(importOriginal) => {`,
        `${indent}  const actual = await (importOriginal() as Promise<Record<string, unknown>>);`,
        `${indent}  return { ...actual, ${own.join(', ')} };`,
        `${indent}});`,
      ].join('\n')
      : `${m[0]}(${quote(target, call.quote)}, ${async}() => ({ ${own.join(', ')} }));`));
    const left = parsed.members.filter((it) => !HOME.has(it.key)).length;
    if (!left && !parsed.spreadsActual) {
      // The barrel mock replaced only moved helpers and spread nothing: it has nothing left to say.
      if (!ownLine) { errors.push('the barrel mock in this file replaces only moved helpers and shares its line with other code'); continue; }
      add({ start: lineStart, end: Math.min(lineEnd(call.end) + 1, mask.length), text: `${mocks.map((n) => `${indent}${n}`).join('\n')}\n` }, 'barrel mock');
      continue;
    }
    add({ start: call.end, end: call.end, text: ownLine ? mocks.map((n) => `\n${indent}${n}`).join('') : ` ${mocks.join(' ')}` }, 'barrel mock');
    // The moved helpers leave the barrel's object.
    const list = { ...parsed.list, open: parsed.list.open + call.factoryAt, close: parsed.list.close + call.factoryAt };
    const moved = (it) => parsed.members.some((member) => member.start === it.start && HOME.has(member.key));
    add({ start: list.open + 1, end: list.close, text: left ? cutItems(call.factory, parsed.list, moved) : ' ...actual ' });
  }

  // 4. A barrel path in a place this script does not read, with a moved name next to it, stops the file.
  for (const s of strings) {
    if (covered.some(([from, to]) => s.start >= from && s.start <= to) || !isBarrel(moduleKey(text.slice(s.start + 1, s.end - 1), file) ?? '')) continue;
    const around = `${mask.slice(Math.max(0, s.start - 160), s.start)} ${mask.slice(s.end, s.end + 160)}`;
    const named = [...HOME.keys()].filter((n) => new RegExp(`(?<![\\w$.])${n}(?![\\w$])`).test(around));
    if (named.length) errors.push(`the barrel path on this line is not an import the script reads, and ${named.join(', ')} stands next to it`);
  }

  /** Add an edit; `note` is counted once per import or mock, on its first edit. */
  function add(edit, note) {
    edits.push(edit);
    if (note) notes.push(note);
  }

  // Apply from the end. Two edits never cover the same text.
  edits.sort((a, b) => b.start - a.start || b.end - a.end);
  let out = text;
  for (let k = 0; k < edits.length; k++) {
    if (k && edits[k].end > edits[k - 1].start) throw new Error(`${file}: two edits overlap at ${edits[k].start}`);
    out = out.slice(0, edits[k].start) + edits[k].text + out.slice(edits[k].end);
  }
  // Stable: a second rewrite of the result changes nothing. It is checked once, not on that second rewrite.
  const stable = out === text || !deep || rewriteSource(out, file, { insideUi, deep: false }).edits.length === 0;
  return { text: out, edits, notes, errors, inside, stable };
}

// ── The tree ────────────────────────────────────────────────────────────────

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const path = `${dir}/${name}`;
    const stat = lstatSync(path);
    if (stat.isDirectory() && !stat.isSymbolicLink()) walk(path, out);
    else if (SOURCE.test(name)) out.push(path);
  }
  return out;
}

/** Every file under pmo-portal/ that can hold an import, repo-relative and sorted. */
export function sourceFiles(root = REPO) {
  return walk(join(root, APP)).map((f) => f.slice(root.length + 1))
    .filter((f) => !f.startsWith(`${APP}/src/auth/`)).sort();
}

// ── Self-test ───────────────────────────────────────────────────────────────

const SELF_TEST = () => {
  const page = `${APP}/pages/Demo.tsx`;
  const test = `${APP}/pages/Demo.test.tsx`;
  let failed = 0;
  /** `input` becomes `want` in `file`, with no error, and a second run changes nothing. */
  const eq = (what, input, want, file = page) => {
    const first = rewriteSource(input, file);
    const second = rewriteSource(first.text, file);
    const problems = [];
    if (first.errors.length) problems.push(`errors: ${first.errors.join('; ')}`);
    if (first.text !== want) problems.push(`got:\n${first.text}`);
    if (second.edits.length) problems.push(`a second run still edits:\n${second.text}`);
    if (!first.stable) problems.push('not stable');
    if (problems.length) { failed++; console.error(`part-move m13-helpers self-test: ${what}\n  ${problems.join('\n  ')}`); }
  };
  const same = (what, input, file = page) => eq(what, input, input, file);
  const expect = (what, ok) => { if (!ok) { failed++; console.error(`part-move m13-helpers self-test: ${what}`); } };

  eq('an import by old path',
    "import { useIsDesktop } from '@/src/components/ui/useIsDesktop';\nexport const a = useIsDesktop();\n",
    "import { useIsDesktop } from '@/src/hooks/useIsDesktop';\nexport const a = useIsDesktop();\n");
  eq('an old path by relative specifier, read from the file that quotes it',
    "import { cn } from '../ui/cn';\nimport { cn as cx } from './cn';\nimport { tabId } from '../ui/tabIds.ts';\n",
    "import { cn } from '@/src/lib/ui/cn';\nimport { cn as cx } from './cn';\nimport { tabId } from '@/src/lib/ui/tabIds.ts';\n",
    `${APP}/src/components/demo/X.tsx`);
  eq('a barrel import that holds only moved names splits into one statement per home',
    "import { cn, tabId, tabPanelId, useIsNarrow } from '@/src/components/ui';\n",
    "import { cn } from '@/src/lib/ui/cn';\nimport { tabId, tabPanelId } from '@/src/lib/ui/tabIds';\nimport { useIsNarrow } from '@/src/hooks/useIsNarrow';\n");
  eq('the other names stay on the line',
    "import { Button, useUrlFilters, type Column } from '@/src/components/ui';\n",
    "import { Button, type Column } from '@/src/components/ui';\nimport { useUrlFilters } from '@/src/hooks/useUrlFilters';\n");
  eq('a moved name keeps its type marker and its alias',
    "import { type Column, resolveReadState, type ReadQueryLike, cn as cx } from '@/src/components/ui'\n",
    "import { type Column } from '@/src/components/ui'\nimport { resolveReadState, type ReadQueryLike } from '@/src/lib/ui/readStateModel'\nimport { cn as cx } from '@/src/lib/ui/cn'\n");
  eq('a type-only barrel import',
    "import type { Column, ReadStatePhase, ButtonProps } from '@/src/components/ui';\n",
    "import type { Column, ButtonProps } from '@/src/components/ui';\nimport type { ReadStatePhase } from '@/src/lib/ui/readStateModel';\n");
  eq('a barrel import beside a default import',
    "import ui, { cn } from '@/src/components/ui';\n",
    "import ui from '@/src/components/ui';\nimport { cn } from '@/src/lib/ui/cn';\n");
  eq('a multi-line barrel import, one name per line',
    "import {\n  Button,\n  parsePageParam,\n  useClampPage,\n  type Column,\n} from '@/src/components/ui';\n",
    "import {\n  Button,\n  type Column,\n} from '@/src/components/ui';\nimport { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';\n");
  eq('a multi-line barrel import, many names per line',
    "import {\n  Button, DataTable, parsePageParam, useClampPage, type Column,\n  useToast,\n} from '@/src/components/ui';\n",
    "import {\n  Button, DataTable, type Column,\n  useToast,\n} from '@/src/components/ui';\nimport { parsePageParam, useClampPage } from '@/src/hooks/usePageParam';\n");
  eq('a multi-line barrel import whose last line holds only moved names',
    "import {\n  Button,\n  tabId, tabPanelId,\n} from '@/src/components/ui';\nexport const x = tabId('a', 'b');\n",
    "import {\n  Button,\n} from '@/src/components/ui';\nimport { tabId, tabPanelId } from '@/src/lib/ui/tabIds';\nexport const x = tabId('a', 'b');\n");
  eq('a multi-line barrel import without a trailing comma',
    "import {\n  Button,\n  cn\n} from '@/src/components/ui';\n",
    "import {\n  Button\n} from '@/src/components/ui';\nimport { cn } from '@/src/lib/ui/cn';\n");
  eq('a kept name keeps its comment',
    "import {\n  Button, // the button\n  cn,\n  useToast,\n} from '@/src/components/ui';\n",
    "import {\n  Button, // the button\n  useToast,\n} from '@/src/components/ui';\nimport { cn } from '@/src/lib/ui/cn';\n");
  eq('the barrel keeps its relative specifier',
    "import { Button, useIsNarrow } from '../ui';\n",
    "import { Button } from '../ui';\nimport { useIsNarrow } from '@/src/hooks/useIsNarrow';\n",
    `${APP}/src/components/demo/X.tsx`);
  eq('double quotes and no semicolon are kept',
    'import { cn, Icon } from "@/src/components/ui"\n',
    'import { Icon } from "@/src/components/ui"\nimport { cn } from "@/src/lib/ui/cn"\n');
  eq('a statement that shares its line gets the new import after it',
    "before(); import { cn, Icon } from '@/src/components/ui'; after();\n",
    "before(); import { Icon } from '@/src/components/ui'; import { cn } from '@/src/lib/ui/cn'; after();\n");
  eq('a vi.mock of an old path',
    "vi.mock('@/src/components/ui/useIsDesktop', () => ({ useIsDesktop: () => true }));\n",
    "vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));\n", test);
  eq('a barrel mock factory that replaces a moved helper among others',
    "vi.mock('@/src/components/ui', async (orig) => {\n  const actual = await (orig() as Promise<Record<string, unknown>>);\n  return { ...actual, useToast: () => ({ toast }), useIsNarrow: () => mockIsNarrow };\n});\nlet mockIsNarrow = false;\n",
    "vi.mock('@/src/components/ui', async (orig) => {\n  const actual = await (orig() as Promise<Record<string, unknown>>);\n  return { ...actual, useToast: () => ({ toast }) };\n});\nvi.mock('@/src/hooks/useIsNarrow', async (importOriginal) => {\n  const actual = await (importOriginal() as Promise<Record<string, unknown>>);\n  return { ...actual, useIsNarrow: () => mockIsNarrow };\n});\nlet mockIsNarrow = false;\n", test);
  eq('a barrel mock factory with an expression body and a type argument on importOriginal',
    "vi.mock('@/src/components/ui', async (orig) => ({ ...(await orig<typeof import('@/src/components/ui')>()), useToast: () => ({ toast: vi.fn() }), parsePageParam: () => 1 }));\n",
    "vi.mock('@/src/components/ui', async (orig) => ({ ...(await orig<typeof import('@/src/components/ui')>()), useToast: () => ({ toast: vi.fn() }) }));\nvi.mock('@/src/hooks/usePageParam', async (importOriginal) => {\n  const actual = await (importOriginal() as Promise<Record<string, unknown>>);\n  return { ...actual, parsePageParam: () => 1 };\n});\n", test);
  eq('a barrel mock factory that spreads nothing gives a plain object',
    "vi.mock('@/src/components/ui', () => ({ DataTable: counting, useIsDesktop: () => true }));\n",
    "vi.mock('@/src/components/ui', () => ({ DataTable: counting }));\nvi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => true }));\n", test);
  eq('a barrel mock that replaces only moved helpers gives way to the mock of the new home',
    "before();\nvi.mock('@/src/components/ui', () => ({ useIsNarrow }));\nafter();\n",
    "before();\nvi.mock('@/src/hooks/useIsNarrow', () => ({ useIsNarrow: useIsNarrow }));\nafter();\n", test);
  eq('a barrel mock whose object keeps only its spread',
    "vi.mock('@/src/components/ui', async () => ({ ...(await vi.importActual<object>('@/src/components/ui')), useIsNarrow: narrow }));\n",
    "vi.mock('@/src/components/ui', async () => ({ ...(await vi.importActual<object>('@/src/components/ui')) }));\nvi.mock('@/src/hooks/useIsNarrow', async (importOriginal) => {\n  const actual = await (importOriginal() as Promise<Record<string, unknown>>);\n  return { ...actual, useIsNarrow: narrow };\n});\n", test);
  eq('an apostrophe in JSX text and quotes in a regex do not hide the next import',
    "const view = () => <p>Don't</p>;\nconst re = /['\"]/g;\nimport { useIsDesktop } from '@/src/components/ui/useIsDesktop';\n",
    "const view = () => <p>Don't</p>;\nconst re = /['\"]/g;\nimport { useIsDesktop } from '@/src/hooks/useIsDesktop';\n");

  eq('a whole line of a many-per-line import goes',
    "import {\n  Button,\n  cn, useIsNarrow,\n  useToast,\n} from '@/src/components/ui';\n",
    "import {\n  Button,\n  useToast,\n} from '@/src/components/ui';\nimport { cn } from '@/src/lib/ui/cn';\nimport { useIsNarrow } from '@/src/hooks/useIsNarrow';\n");
  eq('a moved name at the start of a line that keeps other names',
    "import {\n  Button, TextField, tabId, tabPanelId, useToast,\n  useUrlFilters, type Column, type SubmitError,\n} from '@/src/components/ui';\n",
    "import {\n  Button, TextField, useToast,\n  type Column, type SubmitError,\n} from '@/src/components/ui';\nimport { tabId, tabPanelId } from '@/src/lib/ui/tabIds';\nimport { useUrlFilters } from '@/src/hooks/useUrlFilters';\n");
  eq('an alias on a kept name and on a moved one',
    "import { Button as B, cn as cx } from '@/src/components/ui';\n",
    "import { Button as B } from '@/src/components/ui';\nimport { cn as cx } from '@/src/lib/ui/cn';\n");
  eq('a re-export from the barrel',
    "export { Button, tabId } from '@/src/components/ui';\n",
    "export { Button } from '@/src/components/ui';\nexport { tabId } from '@/src/lib/ui/tabIds';\n");
  eq('the barrel by its index path',
    "import { cn } from '@/src/components/ui/index';\n",
    "import { cn } from '@/src/lib/ui/cn';\n");
  eq('a dynamic import and a require of an old path',
    "const { cn } = await import('@/src/components/ui/cn.js');\nconst cn2 = require('../src/components/ui/cn');\n",
    "const { cn } = await import('@/src/lib/ui/cn.js');\nconst cn2 = require('@/src/lib/ui/cn');\n",
    `${APP}/e2e/demo.spec.ts`);
  eq('a vi.doMock of the barrel',
    "vi.doMock('@/src/components/ui', () => ({ useIsDesktop: () => false }));\n",
    "vi.doMock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => false }));\n", test);

  same('a barrel import without a moved name', "import { Button, useToast, type Column } from '@/src/components/ui';\n");
  same('a barrel import of a name that only starts like a moved one', "import { cnx, tabIds, useIsDesktopX } from '@/src/components/ui';\n");
  same('a path that only looks like a moved file', "import { cn } from '@/src/components/shadcn/cn';\nimport { cn } from '@/src/components/ui/cnx';\nimport { cn } from '@/src/components/ui/nested/cn';\n");
  same('a moved name used as a variable', "const tabId = track(tabId);\nimport { useIsDesktop } from '@/src/hooks/useIsDesktop';\n");
  same('a moved path inside a string, a comment and a template', "const s = \"import { cn } from '@/src/components/ui/cn'\";\n// import { cn } from './cn'\nconst t = `import { cn } from './cn'`;\n");
  same('a barrel mock that replaces no moved helper', "vi.mock('@/src/components/ui', async (original) => ({ ...(await original<typeof import('@/src/components/ui')>()), useToast: () => ({ toast: vi.fn() }) }));\n", test);
  same('a vi.mock of another file', "vi.mock('@/src/components/ui/DataTable', () => ({ DataTable: () => null }));\n", test);
  same('a side-effect import and a namespace import of the barrel', "import '@/src/components/ui';\nimport * as ui from '@/src/components/ui';\n");

  {
    // Inside src/components/ui nothing moves unless --inside-ui asks for it.
    const internal = `${OLD_DIR}/Card.tsx`;
    const input = "import { cn } from './cn';\nimport { Button, tabId } from '.';\n";
    const left = rewriteSource(input, internal);
    expect('inside src/components/ui is left alone', left.text === input && left.inside.length === 2 && left.stable);
    const done = rewriteSource(input, internal, { insideUi: true });
    expect('--inside-ui rewrites the hand-built set', done.text === "import { cn } from '@/src/lib/ui/cn';\nimport { Button } from '.';\nimport { tabId } from '@/src/lib/ui/tabIds';\n" && done.inside.length === 0 && done.stable);
  }
  {
    // A barrel path that is not read, with a moved name beside it, is reported.
    const { errors } = rewriteSource("const { cn } = await import('@/src/components/ui');\n", test);
    expect('a dynamic import of the barrel is reported', errors.length === 1);
    const ok = rewriteSource("const all = await import('@/src/components/ui');\n", test);
    expect('a dynamic import of the barrel without a moved name beside it passes', ok.errors.length === 0 && ok.stable);
  }
  {
    // A name this move does not know, imported from a moved file, is reported.
    const { errors, notes } = rewriteSource("import { mystery } from '@/src/components/ui/cn';\nimport { cn } from '@/src/components/ui/useIsDesktop';\n", page);
    expect('an unknown name is reported, twice for two files', errors.length === 2 && errors[0].startsWith('mystery') && errors[1].startsWith('cn') && notes.length === 2);
  }
  {
    // A barrel mock in a shape the script does not read is reported, and the file keeps its line.
    const { text, errors } = rewriteSource("vi.mock('@/src/components/ui', mockBarrel(useIsNarrow));\n", test);
    expect('an unreadable barrel mock is reported', text === "vi.mock('@/src/components/ui', mockBarrel(useIsNarrow));\n" && errors.length === 1);
  }
  {
    const { notes } = rewriteSource("import { cn, Button } from '@/src/components/ui';\nimport { useIsDesktop } from '@/src/components/ui/useIsDesktop';\nvi.mock('@/src/components/ui', () => ({ useIsNarrow }));\n", test);
    expect('each import and mock is counted once', JSON.stringify(notes) === JSON.stringify(['old path', 'barrel', 'barrel mock']));
  }

  if (failed) { console.error(`part-move m13-helpers self-test: ${failed} case(s) failed`); process.exit(1); }
  console.log(`part-move m13-helpers self-test: ok (${MOVES.length} files, ${HOME.size} names)`);
};

// ── Main ────────────────────────────────────────────────────────────────────

if (process.argv.includes('--self-test')) {
  SELF_TEST();
} else if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  const insideUi = process.argv.includes('--inside-ui');
  const changes = [];
  const problems = [];
  const leftInside = new Map();
  for (const file of sourceFiles()) {
    // The barrel and the one-line re-export files are the old paths themselves: they stay.
    if (file === `${BARREL}.ts` || (insideUi && OLD_FILE.has(file.replace(/\.(ts|tsx)$/, '')))) continue;
    let result;
    try {
      result = rewriteSource(readFileSync(join(REPO, file), 'utf8'), file, { insideUi });
    } catch (error) {
      problems.push(error.message);
      continue;
    }
    for (const name of result.inside) leftInside.set(name, (leftInside.get(name) ?? 0) + 1);
    if (result.errors.length) problems.push(...result.errors.map((e) => `${file}: ${e}`));
    else if (!result.stable) problems.push(`${file}: a second run would still change it`);
    if (result.edits.length) {
      changes.push({ file, notes: result.notes });
      if (!check && !result.errors.length && result.stable) writeFileSync(join(REPO, file), result.text);
    }
  }
  for (const { file, notes } of changes) {
    const count = (note) => notes.filter((n) => n === note).length;
    console.log(`${file}: ${['old path', 'barrel', 'barrel mock'].filter((n) => count(n)).map((n) => `${count(n)} ${n}`).join(', ')}`);
  }
  const left = [...leftInside].sort().map(([name, n]) => `${name} ${n}`).join(', ');
  console.log(`\nm13-helpers: ${changes.length} file(s) ${check ? 'to change' : 'changed'}; ${problems.length} need a hand rewrite.`);
  if (left) console.log(`Left inside src/components/ui (other parts, reached through the re-export files): ${[...leftInside.values()].reduce((a, b) => a + b, 0)} import(s): ${left}. --inside-ui rewrites them.`);
  if (problems.length) { console.error(`\nRewrite these by hand:\n  ${problems.join('\n  ')}`); process.exit(1); }
  if (check && changes.length) process.exit(1);
}
