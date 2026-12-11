#!/usr/bin/env node
/**
 * Moves the imports of the figure parts from src/components/ui to src/components/blocks/figures.
 *
 * The script owns the names in OLD_FILES and no others. Other part moves run on the same files.
 * It rewrites:
 *   - a named import or re-export from the barrel, from an old file path, or from a relative path
 *     into src/components/ui. The other names stay on the original line. A statement that holds
 *     only owned names keeps its place and its formatting.
 *   - a default name, a namespace or a star from an old figure file, and a mock or a dynamic import
 *     of one. Each goes to the file of the same name in the new folder, so a mock covers what it
 *     covered before.
 *   - vi.mock('@/src/components/ui', factory) where the factory returns an object that overrides an
 *     owned name. A second mock uses the same factory at the new module path.
 * The pure tone file stays its own module. viewspec/registry.ts reads it, and a Deno edge function
 * reads registry.ts, so the path must reach no JSX file.
 *
 * A sign-in or permission file is never written. The run lists such files, a name the script does
 * not own on an old figure path, and a mock factory the script cannot read. A person rewrites those.
 *
 * Running it twice changes nothing the second time.
 *
 * Run: node scripts/part-moves/m11-figures.mjs [--root <repo root>] [--dry-run]
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rootArg = process.argv.indexOf('--root');
const root = rootArg < 0 ? defaultRoot : resolve(process.argv[rootArg + 1]);
const dryRun = process.argv.includes('--dry-run');
const app = join(root, 'pmo-portal');

const TARGET = '@/src/components/blocks/figures';
const UI = 'src/components/ui';
const BARREL = `${UI}/index.ts`;
/** Old file in src/components/ui (no extension) -> every name it exports. */
const OLD_FILES = new Map([
  ['KPITile', ['KPITile', 'KPIRow', 'KPITileError', 'KPITileProps', 'KPIRowProps', 'KPITone', 'KPIDelta']],
  ['KPITile.types', ['KPITone']],
  ['FigureContent', ['FigureContent', 'FigureContentProps', 'FIGURE_LINE_CLASS']],
  ['FigureScope', ['FigureScope', 'FigureHiddenLine', 'FigureHelpList']],
  ['useFigureScope', ['useFigureScope', 'useFigureReport', 'HiddenFigure', 'FigureHelpEntry', 'FigureScopeValue', 'FigureScopeContext']],
  ['StatTiles', ['StatTiles', 'StatTile', 'StatTilesProps']],
  ['ProgressBar', ['ProgressBar', 'ProgressBarProps', 'ProgressTone']],
  ['ProgressBar.types', ['ProgressTone']],
  ['TaxBasisLabel', ['TaxBasisLabel', 'TaxBasisLabelProps']],
  ['WithheldPrice', ['WithheldPrice']],
  ['chartTheme', ['chartTheme', 'tintStatusFill']],
]);
const OWNED = new Set([...OLD_FILES.values()].flat());
/** An old file that keeps a module path of its own: the pure tone file, which Deno reads. */
const OWN_MODULE = new Set(['ProgressBar.types', 'KPITile.types']);
const SKIP_DIRS = new Set(['node_modules', 'dist', 'dist-consent', 'coverage', 'playwright-report', 'test-results', '.git', '.tsbuild']);
const PROTECTED = /(?:^|\/)(?:auth|authentication|authorization)(?:\/|$)|(?:^|\/)[^/]*(?:login|logout|sign[\W_]?in|consent|permission|authz|rbac|accessdenied|accesscontrol|rolenames)[^/]*$/i;
const SOURCE = /\.[cm]?[jt]sx?$/;

/** Named imports and re-exports: `import { A, type B } from 'x'`, on one line or over several. */
const NAMED = /^[ \t]*(?:import|export)\s+(?:type\s+)?\{[^}]*\}\s*from\s*(['"])([^'"]*)\1[ \t]*;?/gm;
/** A default name, a namespace or a star: `import X from 'x'`, `export * from 'x'`. */
const OTHER = /^[ \t]*(?:import|export)\s+(?:\*\s+as\s+[\w$]+|\*|[\w$]+(?:\s*,\s*\{[^}]*\})?)\s*from\s*(['"])([^'"]*)\1/gm;
/** A module path in a dynamic import, a mock or a require. */
const CALL = /\b(?:import|vi\.(?:mock|doMock|unmock|importActual|importMock)|require)\(\s*(['"])([^'"]*)\1/g;
/** A barrel mock with a factory. */
const BARREL_MOCK = /\bvi\.(?:mock|doMock)\(\s*(['"])([^'"]*)\1\s*,/g;

/** The module an import specifier names, as a path from pmo-portal/ with no extension. '' is any other module. */
function modulePath(file, specifier) {
  const base = specifier.startsWith('@/') ? join(app, specifier.slice(2)) : specifier.startsWith('.') ? resolve(dirname(file), specifier) : '';
  if (!base) return '';
  const path = relative(app, base).split(sep).join('/').replace(/\.(?:tsx|ts|jsx|js|mjs|cjs)$/, '');
  return path.endsWith('/index') ? path.slice(0, -'/index'.length) : path;
}

/** The old figure module a specifier names: 'barrel', the key of its row in OLD_FILES, or ''. */
function oldModule(file, specifier) {
  const path = modulePath(file, specifier);
  if (path === UI) return 'barrel';
  return path.startsWith(`${UI}/`) && OLD_FILES.has(path.slice(UI.length + 1)) ? path.slice(UI.length + 1) : '';
}

const namesOf = (old) => (old === 'barrel' ? OWNED : new Set(OLD_FILES.get(old)));
const nameOf = (entry) => entry.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();

/** Where a specifier to an old figure module points now. `whole` is the import of every name of that module. */
function newSpecifier(old, whole) {
  if (old === 'barrel') return TARGET;
  return OWN_MODULE.has(old) ? `${TARGET}/${old}.ts` : whole ? TARGET : `${TARGET}/${old}`;
}

function endOfString(text, start, quote) {
  for (let i = start + 1; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === quote) return i;
  }
  return text.length - 1;
}

/** The index of the bracket that closes the one at `open`. -1 when the text does not close. */
function closeOf(text, open) {
  const closers = { '(': ')', '[': ']', '{': '}' };
  const stack = [closers[text[open]]];
  let i;
  for (i = open + 1; i < text.length && stack.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === '`') { i = endOfString(text, i, c); continue; }
    if (c === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && text[i + 1] === '*') { i = text.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    if (c in closers) stack.push(closers[c]);
    else if (c === stack[stack.length - 1]) stack.pop();
  }
  return stack.length ? -1 : i - 1;
}

/** The entries between the top-level commas of a list, each with the text from one comma to the next. */
function entriesOf(list) {
  const out = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c === '"' || c === "'" || c === '`') { i = endOfString(list, i, c); continue; }
    if (c === '/' && list[i + 1] === '/') { i = list.indexOf('\n', i); if (i < 0) break; continue; }
    if (c === '/' && list[i + 1] === '*') { i = list.indexOf('*/', i + 2); if (i < 0) break; i++; continue; }
    if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) { out.push({ text: list.slice(start, i), start, end: i }); start = i + 1; }
  }
  if (list.slice(start).trim()) out.push({ text: list.slice(start), start, end: list.length });
  return out;
}

/** The list without some entries. An entry leaves with its comma: its own, or the one before the last. */
function without(list, entries, cut) {
  const cuts = cut.map((entry) => {
    const i = entries.indexOf(entry);
    if (i === 0) return [entry.start, entries.length > 1 ? entries[1].start : entry.end];
    return [entries[i - 1].end, entry.end];
  });
  let kept = list;
  for (const [from, to] of cuts.sort((a, b) => b[0] - a[0])) kept = kept.slice(0, from) + kept.slice(to);
  return kept;
}

/** `Name` and its value for a shorthand property or a `Name: value` property. null for any other property. */
function overrideOf(entry) {
  const m = /^\s*(?:(['"])([^'"]+)\1|([A-Za-z_$][\w$]*))\s*(?::|(?=\s*$))/.exec(entry);
  if (!m) return null;
  const name = m[2] ?? m[3];
  const colon = entry.indexOf(':', m[0].length - 1);
  return { name, value: colon < 0 ? name : entry.slice(colon + 1).trim() };
}

/**
 * Takes the owned overrides out of the object literals a mock factory returns.
 * Returns the new factory text, the overrides, and whether an owned name is in the factory that the
 * script cannot read.
 */
function splitMock(factory) {
  const overrides = [];
  const objects = [];
  for (const m of factory.matchAll(/(?:=>|return)\s*\(*\{/g)) {
    const before = factory.slice(0, m.index);
    // Only an object at the top level of the factory: one inside a value belongs to that value.
    const open = (before.match(/[[({]/g) ?? []).length - (before.match(/[\])}]/g) ?? []).length;
    if (open === 0) objects.push(m.index + m[0].length - 1);
  }
  let text = factory;
  for (const at of objects.reverse()) {
    const open = at + (text.length - factory.length);
    const close = closeOf(text, open);
    if (close < 0) continue;
    const list = text.slice(open + 1, close);
    const entries = entriesOf(list);
    const owned = entries.filter((entry) => OWNED.has(overrideOf(entry.text)?.name));
    if (!owned.length) continue;
    const overridesHere = owned.map((entry) => overrideOf(entry.text));
    text = text.slice(0, open + 1) + without(list, entries, owned) + text.slice(close);
    overrides.push(...overridesHere);
  }
  const unreadable = !overrides.length && [...OWNED].some((name) => new RegExp(`\\b${name}\\b`).test(factory));
  return { text, overrides, unreadable };
}

/** The file text with every old figure import moved. `notes` collects what the run could not do. */
function rewrite(text, file, notes) {
  // 1. Named imports and re-exports.
  text = text.replace(NAMED, (whole, quote, specifier) => {
    const old = oldModule(file, specifier);
    if (!old) return whole;
    const names = namesOf(old);
    const braces = whole.match(/\{[^}]*\}/)[0];
    const entries = entriesOf(braces.slice(1, -1));
    const known = entries.filter((entry) => names.has(nameOf(entry.text)));
    if (!known.length) return whole;
    if (known.length === entries.length) return whole.replace(specifier, newSpecifier(old, true));
    const foreign = entries.filter((entry) => !known.includes(entry)).map((entry) => nameOf(entry.text));
    if (old !== 'barrel') notes.foreign.push(`${file}: ${foreign.join(', ')}`);
    const typeOnly = /^\s*(?:import|export)\s+type\s/.test(whole) ? 'type ' : '';
    const verb = /^\s*export\b/.test(whole) ? 'export' : 'import';
    const semi = whole.trimEnd().endsWith(';') ? ';' : '';
    const indent = whole.match(/^[ \t]*/)[0];
    const moved = known.map((entry) => entry.text.trim()).join(', ');
    const kept = whole.replace(braces, () => `{${without(braces.slice(1, -1), entries, known)}}`);
    return `${kept}\n${indent}${verb} ${typeOnly}{ ${moved} } from ${quote}${TARGET}${quote}${semi}`;
  });

  // 2. A default name, a namespace or a star from an old figure file.
  text = text.replace(OTHER, (whole, quote, specifier) => {
    const old = oldModule(file, specifier);
    return old === 'barrel' ? whole : old ? whole.replace(specifier, newSpecifier(old, true)) : whole;
  });

  // 3. A module path in a dynamic import, a mock or a require.
  text = text.replace(CALL, (whole, quote, specifier) => {
    const old = oldModule(file, specifier);
    return old === 'barrel' ? whole : old ? whole.replace(specifier, newSpecifier(old, false)) : whole;
  });

  // 4. A barrel mock that overrides a figure name. The calls are visited from the last, so the
  //    offsets of the calls before them stay right.
  const calls = [...text.matchAll(BARREL_MOCK)].filter((m) => oldModule(file, m[2]) === 'barrel').reverse();
  for (const m of calls) {
    const open = text.indexOf('(', m.index);
    const close = closeOf(text, open);
    if (close < 0) { notes.unreadable.push(file); continue; }
    const { overrides, unreadable } = splitMock(text.slice(m.index + m[0].length, close));
    if (unreadable) { notes.unreadable.push(file); continue; }
    if (!overrides.length) continue;
    if (text.includes(`vi.mock('${TARGET}'`) || text.includes(`vi.mock("${TARGET}"`)) { notes.mocked.push(file); continue; }
    const end = close + 1 + (text[close + 1] === ';' ? 1 : 0);
    const duplicate = text.slice(m.index, end).replace(m[2], TARGET);
    text = `${text.slice(0, end)}\n${duplicate}${text.slice(end)}`;
  }
  return text;
}

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(path);
    else if (SOURCE.test(entry.name)) yield path;
  }
}

if (!statSync(app, { throwIfNoEntry: false })) {
  console.error(`m11-figures: ${app} is not the pmo-portal folder. Pass the repo root with --root.`);
  process.exit(1);
}

const changed = [];
const notes = { protected: [], foreign: [], unreadable: [], mocked: [] };
const show = (file) => relative(app, file).split(sep).join('/');
for (const file of files(app)) {
  if (file === join(app, BARREL)) continue;
  const input = readFileSync(file, 'utf8');
  const output = rewrite(input, file, notes);
  if (output === input) continue;
  if (PROTECTED.test(show(file))) { notes.protected.push(file); continue; }
  changed.push(file);
  if (!dryRun) writeFileSync(file, output);
}

console.log(`m11-figures: ${dryRun ? 'would change' : 'changed'} ${changed.length} files.`);
for (const file of changed) console.log(`  ${show(file)}`);
const list = (title, files, detail = '') => {
  if (!files.length) return;
  console.log(`\n${title}`);
  for (const file of files) console.log(`  ${typeof file === 'string' ? file : show(file)}${detail}`);
};
list('Left for a person: a sign-in or permission file. The old path still works there.', notes.protected);
list('Left for a person: a name the script does not own stays on an old figure path.', notes.foreign);
list('Left for a person: a mock factory with a figure name that the script cannot read.', [...new Set(notes.unreadable)]);
list('Left for a person: the file already mocks the figure module, so the barrel override was not copied.', [...new Set(notes.mocked)]);
