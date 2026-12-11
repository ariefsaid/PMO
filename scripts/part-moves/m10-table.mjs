#!/usr/bin/env node
/**
 * Part move m10-table (#3478): the table parts moved from src/components/ui to
 * src/components/templates/table. This script rewrites every import of the names it owns.
 * It is idempotent and touches only its own names. Run it from anywhere:
 *   node scripts/part-moves/m10-table.mjs [--dry]
 *
 * Owned names (barrel imports go to the new index):
 *   DataTable Column ColumnKind ColAlign SortState DataTableSelection DataTableProps
 *   RowMenuItem MenuButton Toolbar SearchMini sortTableRows cycleSort
 *   useColumnVisibility ColumnChooserItem ListColumnsConfig ColumnChooser ColumnChooserProps
 * Owned files (a direct path import goes to the same file name in the new folder):
 *   DataTable DataTableDesktop DataTableGrid DataTableMobile DataTableShared ColumnChooser
 *   PaginationFooter RowMenu TableControls useColumnVisibility dataTableColumns dataTableFeatures
 *   dataTableSort, and the test helper __tests__/helpers/countingDataTable.
 *
 * Skipped on purpose (the old path keeps working through a shim):
 *   src/auth/** and any sign-in or permission file; src/components/ui/*.ts(x), which other moves
 *   own; src/components/templates/table/**, the new home.
 */
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(REPO, 'pmo-portal');
const UI_DIR = join(APP, 'src/components/ui');
const NEW_DIR = join(APP, 'src/components/templates/table');
const NEW_ALIAS = '@/src/components/templates/table';
const DRY = process.argv.includes('--dry');

const BARREL_NAMES = new Set([
  'DataTable', 'Column', 'ColumnKind', 'ColAlign', 'SortState', 'DataTableSelection', 'DataTableProps',
  'RowMenuItem', 'MenuButton', 'Toolbar', 'SearchMini', 'sortTableRows', 'cycleSort',
  'useColumnVisibility', 'ColumnChooserItem', 'ListColumnsConfig', 'ColumnChooser', 'ColumnChooserProps',
]);
const FILES = new Set([
  'DataTable', 'DataTableDesktop', 'DataTableGrid', 'DataTableMobile', 'DataTableShared', 'ColumnChooser',
  'PaginationFooter', 'RowMenu', 'TableControls', 'useColumnVisibility', 'dataTableColumns',
  'dataTableFeatures', 'dataTableSort',
]);

// A sign-in or permission file keeps the old path (the shim serves it).
const SKIP_FILE = /(^|\/)src\/auth\/|(^|\/)(Login|SignIn|SignUp|ResetPassword|ForgotPassword|AcceptInvite|AccessDenied)[^/]*$|[Pp]ermission|[Rr]bac|[Rr]olePolicy/;

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (['node_modules', 'dist', 'coverage', '.git', 'test-results', 'playwright-report'].includes(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mts)$/.test(name) && !name.endsWith('.d.ts')) out.push(p);
  }
  return out;
}

const posix = (p) => p.split(sep).join('/');

/** The module a specifier means, as an absolute path without extension, or null for a package. */
function resolveSpec(file, spec) {
  if (spec.startsWith('@/')) return join(APP, spec.slice(2));
  if (spec.startsWith('.')) return resolve(dirname(file), spec);
  return null;
}

function isBarrel(file, spec) {
  const r = resolveSpec(file, spec);
  return r !== null && (r === UI_DIR || r === join(UI_DIR, 'index'));
}

/** The owned file a specifier names, or null. */
function ownedFile(file, spec) {
  const r = resolveSpec(file, spec);
  if (r === null) return null;
  if (dirname(r) === UI_DIR && FILES.has(r.slice(UI_DIR.length + 1))) return r.slice(UI_DIR.length + 1);
  if (r === join(UI_DIR, '__tests__/helpers/countingDataTable')) return 'helpers/countingDataTable';
  return null;
}

const specName = (s) => s.trim().replace(/^type\s+/, '').split(/\s+as\s+/)[0].trim();

function formatImport(isType, specs, from, multiline) {
  const kw = isType ? 'import type' : 'import';
  if (multiline && specs.length > 1) return `${kw} {\n${specs.map((s) => `  ${s},`).join('\n')}\n} from '${from}';`;
  return `${kw} { ${specs.join(', ')} } from '${from}';`;
}

const IMPORT_RE = /import\s+(type\s+)?\{([^}]*)\}\s*from\s*(['"])([^'"]+)\3;?/g;

/** Specs a factory-level `vi.mock('<barrel>', ...)` may carry without a split. */
function topLevelKeys(objText) {
  const keys = [];
  let depth = 0;
  let cur = '';
  for (const ch of objText) {
    if ('{[('.includes(ch)) depth++;
    if ('}])'.includes(ch)) depth--;
    if (ch === ',' && depth === 0) { keys.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) keys.push(cur.trim());
  return keys.filter(Boolean);
}

/** Index of the character that closes the bracket opened at `open`. */
function matching(text, open) {
  const pair = { '(': ')', '{': '}' }[text[open]];
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === text[open]) depth++;
    else if (text[i] === pair && --depth === 0) return i;
  }
  return -1;
}

// A mock factory that mixes a DataTable override with other overrides needs a hand-written split.
const SPECIAL = [
  {
    file: 'pages/procurement/__tests__/ErpOrphansSection.rerender.test.tsx',
    before: `  const CountingDataTable = ((props: Record<string, unknown>) => {
    probes.tableRenders += 1;
    const Real = actual.DataTable as unknown as React.FC<Record<string, unknown>>;
    return <Real {...props} />;
  }) as unknown as typeof actual.DataTable;
  return { ...actual, Checkbox: CountingCheckbox, DataTable: CountingDataTable };
});
`,
    after: `  return { ...actual, Checkbox: CountingCheckbox };
});

vi.mock('${NEW_ALIAS}/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('${NEW_ALIAS}/DataTable')>();
  const CountingDataTable = ((props: Record<string, unknown>) => {
    probes.tableRenders += 1;
    const Real = actual.DataTable as unknown as React.FC<Record<string, unknown>>;
    return <Real {...props} />;
  }) as unknown as typeof actual.DataTable;
  return { ...actual, DataTable: CountingDataTable };
});
`,
  },
];

function rewrite(file, text) {
  let out = text;
  const rel = posix(relative(APP, file));

  for (const sp of SPECIAL) if (rel === sp.file && out.includes(sp.before)) out = out.replace(sp.before, sp.after);

  // 1. A mock of the barrel whose factory only swaps DataTable now mocks the DataTable file.
  const MOCK_RE = /vi\.(mock|doMock)\(\s*(['"])([^'"]+)\2\s*,/g;
  let m;
  const edits = [];
  while ((m = MOCK_RE.exec(out))) {
    if (!isBarrel(file, m[3])) continue;
    const open = out.indexOf('(', m.index);
    const close = matching(out, open);
    if (close < 0) continue;
    const call = out.slice(open, close + 1);
    const spread = call.search(/\.\.\.\s*actual\s*,/);
    if (spread < 0 || !/\bDataTable\s*:/.test(call)) continue;
    const braceOpen = call.lastIndexOf('{', spread);
    const braceClose = matching(call, braceOpen);
    const keys = topLevelKeys(call.slice(braceOpen + 1, braceClose)).filter((k) => !k.startsWith('...'));
    if (keys.length === 1 && /^DataTable\s*:/.test(keys[0])) edits.push([open, close, call]);
  }
  for (const [open, close, call] of edits.reverse()) {
    const next = call.replace(/(['"])@\/src\/components\/ui\1/g, `'${NEW_ALIAS}/DataTable'`)
      .replace(/(['"])(?:\.\.?\/)+[\w./-]*components\/ui\1/g, `'${NEW_ALIAS}/DataTable'`);
    out = out.slice(0, open) + next + out.slice(close + 1);
  }

  // 2. Named imports from the barrel move their owned names to the new index.
  const barrelOwned = [];
  out = out.replace(IMPORT_RE, (all, typeKw, body, q, spec) => {
    if (!isBarrel(file, spec)) return all;
    const specs = body.split(',').map((s) => s.trim()).filter(Boolean);
    const mine = specs.filter((s) => BARREL_NAMES.has(specName(s)));
    if (!mine.length) return all;
    barrelOwned.push({ isType: Boolean(typeKw), specs: mine });
    const rest = specs.filter((s) => !BARREL_NAMES.has(specName(s)));
    if (!rest.length) return '\u0000DROP\u0000';
    return formatImport(Boolean(typeKw), rest, spec, body.includes('\n'));
  });
  // eslint-disable-next-line no-control-regex -- NUL marks a line to drop
  out = out.replace(/\u0000DROP\u0000\n?/g, '');
  for (const group of barrelOwned) {
    const existing = new RegExp(`import\\s+${group.isType ? 'type\\s+' : '(?!type\\s)'}\\{([^}]*)\\}\\s*from\\s*'${NEW_ALIAS}';`);
    const found = out.match(existing);
    if (found) {
      const have = found[1].split(',').map((s) => s.trim()).filter(Boolean);
      const merged = [...have, ...group.specs.filter((s) => !have.includes(s))];
      out = out.replace(found[0], formatImport(group.isType, merged, NEW_ALIAS, found[1].includes('\n')));
    } else {
      // Place the new import right after the last import statement that still stands.
      const all = [...out.matchAll(/^(?:import[\s\S]*?from\s*['"][^'"]+['"];?|import\s+['"][^'"]+['"];?)\s*$/gm)];
      const line = formatImport(group.isType, group.specs, NEW_ALIAS, group.specs.length > 4);
      if (all.length) {
        const last = all[all.length - 1];
        out = out.slice(0, last.index + last[0].length) + '\n' + line + out.slice(last.index + last[0].length);
      } else out = line + '\n' + out;
    }
  }

  // 3. A direct path (import, import(), vi.mock, typeof import) moves to the same file in the new folder.
  out = out.replace(/(['"])((?:@\/|\.{1,2}\/)[^'"]*)\1/g, (all, q, spec) => {
    const name = ownedFile(file, spec);
    if (!name) return all;
    return `'${NEW_ALIAS}/${name === 'helpers/countingDataTable' ? '__tests__/helpers/countingDataTable' : name}'`;
  });
  return out;
}

let changed = 0;
const skipped = [];
for (const file of walk(APP)) {
  const rel = posix(relative(APP, file));
  if (file.startsWith(NEW_DIR + sep)) continue;
  if (file.startsWith(UI_DIR + sep) && !file.includes(`${sep}__tests__${sep}`)) continue;
  const text = readFileSync(file, 'utf8');
  const next = rewrite(file, text);
  if (next === text) continue;
  if (SKIP_FILE.test(rel)) { skipped.push(rel); continue; }
  changed++;
  if (!DRY) writeFileSync(file, next);
  console.log(`${DRY ? 'would change' : 'changed'} ${rel}`);
}
console.log(`m10-table: ${changed} file(s) ${DRY ? 'would change' : 'changed'}.`);
for (const s of skipped) console.log(`skipped (sign-in or permission, shim serves it): ${s}`);
void existsSync;
