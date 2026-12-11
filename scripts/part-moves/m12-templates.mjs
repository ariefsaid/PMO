#!/usr/bin/env node
/**
 * Idempotent import rewrite for part move m12-templates (#3478).
 *
 * Rewrites imports (and vi.mock factories) of the 14 page-template files moved from
 * pmo-portal/src/components/ui/ into pmo-portal/src/components/templates/.
 *
 * Skips sign-in and permission files (pmo-portal/src/auth/**, pmo-portal/src/lib/auth/**,
 * and pmo-portal/src/components/__tests__/authDialogRefresh.test.tsx) so they stay on the
 * temporary shims until their own dedicated change.
 *
 * Run:
 *   node scripts/part-moves/m12-templates.mjs             # apply in place
 *   node scripts/part-moves/m12-templates.mjs --dry-run   # report without writing
 *   node scripts/part-moves/m12-templates.mjs --self-test # verify transformation rules
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const APP_ROOT = join(REPO, 'pmo-portal');
const UI_PREFIX = 'src/components/ui';
const TARGET_PREFIX = '@/src/components/templates';

/** Map of every exported value/type owned by m12-templates -> its file basename in templates/. */
export const OWNED = Object.freeze({
  // ListPage
  ListPage: 'ListPage',
  ListPageProps: 'ListPage',
  ListLayoutConfig: 'ListPage',
  ListSearchConfig: 'ListPage',
  ListViewPreset: 'ListPage',
  ListViewsConfig: 'ListPage',
  ListGroupConfig: 'ListPage',
  ListExportImportConfig: 'ListPage',
  ListShowingConfig: 'ListPage',
  ListSummaryConfig: 'ListPage',
  ListSummaryFigure: 'ListPage',
  // ListPageSummary
  ListPageSummary: 'ListPageSummary',
  // ListBody
  ListBody: 'ListBody',
  CardGrid: 'ListBody',
  // RecordShell
  RecordShell: 'RecordShell',
  RecordShellProps: 'RecordShell',
  RecordTrailPart: 'RecordShell',
  RecordPanelOptions: 'RecordShell',
  // RecordHeader
  RecordHeader: 'RecordHeader',
  RecordHeaderProps: 'RecordHeader',
  PageStat: 'RecordHeader',
  // RecordMenu
  RecordMenu: 'RecordMenu',
  RecordMenuItem: 'RecordMenu',
  RecordMenuProps: 'RecordMenu',
  // RecordActionZone
  RecordActionZone: 'RecordActionZone',
  RecordActionZoneProps: 'RecordActionZone',
  // Drawer
  Drawer: 'Drawer',
  DrawerSection: 'Drawer',
  DrawerTotals: 'Drawer',
  DrawerProps: 'Drawer',
  DrawerTotalRow: 'Drawer',
  // EntityFormModal
  EntityFormModal: 'EntityFormModal',
  EntityFormModalProps: 'EntityFormModal',
  DiscardCopy: 'EntityFormModal',
  ErrorSummaryItem: 'EntityFormModal',
  SubmitError: 'EntityFormModal',
  // PageHeader
  PageHeader: 'PageHeader',
  PageHeaderProps: 'PageHeader',
  // FormLines
  FormLines: 'FormLines',
  FormLine: 'FormLines',
  FormLineFigure: 'FormLines',
  FormLinesProps: 'FormLines',
  FormLinesHead: 'FormLines',
  // MobileActionBar
  MobileActionBar: 'MobileActionBar',
  // MobileActionStrip
  MobileActionStrip: 'MobileActionStrip',
  MobileActionStripProps: 'MobileActionStrip',
  // MobileDecisionBar
  MobileDecisionBar: 'MobileDecisionBar',
  MobileDecisionAction: 'MobileDecisionBar',
  MobileDecisionBarProps: 'MobileDecisionBar',
});

export const OWNED_FILES = new Set(Object.values(OWNED));

const SKIP_AUTH = [
  /^pmo-portal\/src\/auth\//,
  /^pmo-portal\/src\/lib\/auth\//,
  /^pmo-portal\/src\/components\/__tests__\/authDialogRefresh\.test\.tsx$/,
];

const SKIP_INFRA = [
  /^pmo-portal\/src\/components\/templates\//,
  /^pmo-portal\/src\/components\/ui\/index\.ts$/,
];

/** Returns 'auth' | 'infra' | null describing whether a repo-relative path is skipped. */
export function skipReason(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (SKIP_AUTH.some((re) => re.test(norm))) return 'auth';
  if (SKIP_INFRA.some((re) => re.test(norm))) return 'infra';
  const shimMatch = norm.match(/^pmo-portal\/src\/components\/ui\/([^/]+)\.tsx?$/);
  if (shimMatch && OWNED_FILES.has(shimMatch[1])) return 'infra';
  return null;
}

/**
 * Resolve an import specifier from a repo-relative file path to either:
 *   { kind: 'barrel' }
 *   { kind: 'direct', file: '<OwnedBasename>' }
 *   null (not owned by m12-templates)
 */
function classifySpecifier(relPath, spec) {
  let appRel;
  if (spec === `@/${UI_PREFIX}` || spec === `@/${UI_PREFIX}/` || spec === `@/${UI_PREFIX}/index` || spec === `@/${UI_PREFIX}/index.ts`) {
    return { kind: 'barrel' };
  }
  if (spec.startsWith(`@/${UI_PREFIX}/`)) {
    appRel = spec.slice(2);
  } else if (spec.startsWith('.')) {
    const fileDir = dirname(join(REPO, relPath));
    const resolved = resolve(fileDir, spec);
    appRel = relative(APP_ROOT, resolved).replace(/\\/g, '/');
  } else {
    return null;
  }

  if (appRel === UI_PREFIX || appRel === `${UI_PREFIX}/index` || appRel === `${UI_PREFIX}/index.ts`) {
    return { kind: 'barrel' };
  }
  const m = appRel.match(/^src\/components\/ui\/([^/]+?)(?:\.tsx?)?$/);
  if (m && OWNED_FILES.has(m[1])) {
    return { kind: 'direct', file: m[1] };
  }
  return null;
}

/** Parse `{ a, type b as c, ... }` into structured specifiers, or null if unsupported syntax. */
function parseNamedSpecifiers(body) {
  if (/\/\/|\/\*/.test(body)) return null;
  const rawParts = body.split(',');
  const out = [];
  for (const raw of rawParts) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if (!m) return null;
    out.push({
      isType: Boolean(m[1]),
      imported: m[2],
      local: m[3] ?? null,
    });
  }
  return out;
}

function formatSpec(spec, stripType) {
  const prefix = !stripType && spec.isType ? 'type ' : '';
  return spec.local ? `${prefix}${spec.imported} as ${spec.local}` : `${prefix}${spec.imported}`;
}

function formatImportLine({ indent, statementIsType, specs, quote, target, semi, multiline }) {
  const allType = statementIsType || specs.every((s) => s.isType);
  const keyword = allType ? 'import type' : 'import';
  const formatted = specs.map((s) => formatSpec(s, allType));
  if (multiline && formatted.length > 1) {
    const inner = formatted.map((f) => `${indent}  ${f},`).join('\n');
    return `${indent}${keyword} {\n${inner}\n${indent}} from ${quote}${target}${quote}${semi}`;
  }
  return `${indent}${keyword} { ${formatted.join(', ')} } from ${quote}${target}${quote}${semi}`;
}

/** Find matching closing delimiter index, respecting strings and comments. */
function findMatching(text, openIndex, openChar, closeChar) {
  let depth = 0;
  let i = openIndex;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(text, i);
      continue;
    }
    if (ch === '/' && text[i + 1] === '/') {
      const nl = text.indexOf('\n', i + 2);
      i = nl === -1 ? text.length : nl + 1;
      continue;
    }
    if (ch === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end === -1 ? text.length : end + 2;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
    i++;
  }
  return -1;
}

function skipString(text, start) {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (quote === '`' && ch === '$' && text[i + 1] === '{') {
      const end = findMatching(text, i + 1, '{', '}');
      if (end === -1) return text.length;
      i = end + 1;
      continue;
    }
    if (ch === quote) return i + 1;
    i++;
  }
  return text.length;
}

/** Split top-level entries of an object literal `{ ... }` preserving raw spans. */
function splitObjectEntries(objBody) {
  const entries = [];
  let depthParen = 0;
  let depthBrace = 0;
  let depthBracket = 0;
  let start = 0;
  let i = 0;

  while (i < objBody.length) {
    const ch = objBody[i];
    if (ch === "'" || ch === '"' || ch === '`') {
      i = skipString(objBody, i);
      continue;
    }
    if (ch === '/' && objBody[i + 1] === '/') {
      const nl = objBody.indexOf('\n', i + 2);
      i = nl === -1 ? objBody.length : nl + 1;
      continue;
    }
    if (ch === '/' && objBody[i + 1] === '*') {
      const end = objBody.indexOf('*/', i + 2);
      i = end === -1 ? objBody.length : end + 2;
      continue;
    }
    if (ch === '(') depthParen++;
    else if (ch === ')') depthParen--;
    else if (ch === '{') depthBrace++;
    else if (ch === '}') depthBrace--;
    else if (ch === '[') depthBracket++;
    else if (ch === ']') depthBracket--;
    else if (ch === ',' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
      entries.push(objBody.slice(start, i));
      start = i + 1;
    }
    i++;
  }
  const tail = objBody.slice(start);
  if (tail.trim()) entries.push(tail);
  return entries;
}

/** Rewrite vi.mock(...) calls referencing components/ui or components/ui/<OwnedFile>. */
function rewriteViMocks(relPath, source) {
  let out = '';
  let cursor = 0;
  const mockHeadRe = /([ \t]*)vi\.mock\(\s*(['"])([^'"]+)\2\s*,/g;
  let m;

  while ((m = mockHeadRe.exec(source))) {
    const callStart = m.index;
    const indent = m[1];
    const quote = m[2];
    const spec = m[3];
    const classified = classifySpecifier(relPath, spec);
    if (!classified) continue;

    const openParen = source.indexOf('(', callStart);
    const closeParen = findMatching(source, openParen, '(', ')');
    if (closeParen === -1) continue;
    let callEnd = closeParen + 1;
    let semi = '';
    if (source[callEnd] === ';') {
      semi = ';';
      callEnd++;
    }

    if (classified.kind === 'direct') {
      const target = `${TARGET_PREFIX}/${classified.file}`;
      const origCall = source.slice(callStart, callEnd);
      const replaced = origCall.replace(`${quote}${spec}${quote}`, `${quote}${target}${quote}`);
      out += source.slice(cursor, callStart) + replaced;
      cursor = callEnd;
      mockHeadRe.lastIndex = callEnd;
      continue;
    }

    // Barrel vi.mock('@/src/components/ui', factory)
    const factoryStart = m.index + m[0].length;
    const factoryText = source.slice(factoryStart, closeParen);
    const arrowIdx = factoryText.indexOf('=>');
    if (arrowIdx === -1) continue;

    // Look for `=> ({ ... })` object literal return
    const afterArrow = factoryText.slice(arrowIdx + 2);
    const objOpenRel = afterArrow.search(/^\s*\(\s*\{/);
    if (objOpenRel === -1) continue;
    const braceRel = afterArrow.indexOf('{', objOpenRel);
    const braceAbs = factoryStart + arrowIdx + 2 + braceRel;
    const braceCloseAbs = findMatching(source, braceAbs, '{', '}');
    if (braceCloseAbs === -1) continue;

    const objBody = source.slice(braceAbs + 1, braceCloseAbs);
    const entries = splitObjectEntries(objBody);

    const keptEntries = [];
    const movedByTarget = new Map();
    let hasSpread = false;

    for (const rawEntry of entries) {
      const trimmed = rawEntry.trim();
      if (!trimmed) continue;
      if (trimmed.startsWith('...')) {
        hasSpread = true;
        keptEntries.push(trimmed);
        continue;
      }
      const keyMatch = trimmed.match(/^([A-Za-z_$][\w$]*)\s*(?::|\(|,|$)/);
      const key = keyMatch ? keyMatch[1] : null;
      if (key && OWNED[key]) {
        const target = `${TARGET_PREFIX}/${OWNED[key]}`;
        if (!movedByTarget.has(target)) movedByTarget.set(target, []);
        movedByTarget.get(target).push(trimmed);
      } else {
        keptEntries.push(trimmed);
      }
    }

    if (movedByTarget.size === 0) continue;

    const blocks = [];
    if (keptEntries.length > 0) {
      const multiline = objBody.includes('\n');
      const rebuiltObj = multiline
        ? `{\n${keptEntries.map((e) => `${indent}  ${e},`).join('\n')}\n${indent}}`
        : `{ ${keptEntries.join(', ')} }`;
      const rebuiltCall = source.slice(callStart, braceAbs) + rebuiltObj + source.slice(braceCloseAbs + 1, callEnd);
      blocks.push(rebuiltCall);
    }

    for (const [target, props] of movedByTarget) {
      if (hasSpread) {
        const inner = props.join(', ');
        blocks.push(
          `${indent}vi.mock(${quote}${target}${quote}, async (importOriginal) => ({\n`
            + `${indent}  ...(await importOriginal<object>()),\n`
            + `${indent}  ${inner},\n`
            + `${indent}}))${semi}`,
        );
      } else {
        const inner = props.join(', ');
        blocks.push(`${indent}vi.mock(${quote}${target}${quote}, () => ({ ${inner} }))${semi}`);
      }
    }

    out += source.slice(cursor, callStart) + blocks.join('\n');
    cursor = callEnd;
    mockHeadRe.lastIndex = callEnd;
  }

  out += source.slice(cursor);
  return out;
}

/**
 * Transform one file's source text.
 * Returns { text, changed, unrewritable: string[] }.
 */
export function rewriteSource(relPath, source) {
  const unrewritable = [];

  // 1. Direct imports of an owned file path (named, type, default, or namespace)
  const directImportRe = /^([ \t]*import\s+(?:type\s+)?(?:[\s\S]*?)\s+from\s+)(['"])([^'"]+)\2([ \t]*;?)/gm;
  let text = source.replace(directImportRe, (full, prefix, quote, spec, semi) => {
    // Reject accidental cross-statement matches (e.g. a newline with another import)
    if (/\bfrom\s+['"]/.test(prefix)) return full;
    const classified = classifySpecifier(relPath, spec);
    if (!classified || classified.kind !== 'direct') return full;
    const target = `${TARGET_PREFIX}/${classified.file}`;
    if (spec === target) return full;
    return `${prefix}${quote}${target}${quote}${semi}`;
  });

  // 2. Barrel named imports from components/ui
  const barrelImportRe = /^([ \t]*)import(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"]+)\4([ \t]*;?)/gm;
  text = text.replace(barrelImportRe, (full, indent, typeKw, body, quote, spec, semi) => {
    const classified = classifySpecifier(relPath, spec);
    if (!classified || classified.kind !== 'barrel') return full;

    const specs = parseNamedSpecifiers(body);
    if (!specs) {
      // Only report as unrewritable if an owned name appears in this import
      const mentionsOwned = Object.keys(OWNED).some((n) => new RegExp(`\\b${n}\\b`).test(body));
      if (mentionsOwned) unrewritable.push(`${relPath}: could not parse barrel import with comments/complex syntax`);
      return full;
    }

    const statementIsType = Boolean(typeKw);
    const kept = [];
    const movedByTarget = new Map();

    for (const s of specs) {
      const targetFile = OWNED[s.imported];
      if (targetFile) {
        const target = `${TARGET_PREFIX}/${targetFile}`;
        if (!movedByTarget.has(target)) movedByTarget.set(target, []);
        movedByTarget.get(target).push(s);
      } else {
        kept.push(s);
      }
    }

    if (movedByTarget.size === 0) return full;

    const multiline = body.includes('\n');
    const lines = [];
    if (kept.length > 0) {
      lines.push(
        formatImportLine({
          indent,
          statementIsType,
          specs: kept,
          quote,
          target: spec,
          semi,
          multiline,
        }),
      );
    }
    for (const [target, movedSpecs] of movedByTarget) {
      lines.push(
        formatImportLine({
          indent,
          statementIsType,
          specs: movedSpecs,
          quote,
          target,
          semi,
          multiline: false,
        }),
      );
    }
    return lines.join('\n');
  });

  // 3. vi.mock factories
  text = rewriteViMocks(relPath, text);

  return { text, changed: text !== source, unrewritable };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name === 'e2e') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const eq = (a, b, what) => {
    if (a !== b) {
      console.error(`m12-templates self-test FAILED: ${what}\n--- got ---\n${a}\n--- want ---\n${b}`);
      process.exit(1);
    }
  };

  // Mixed barrel import leaves non-owned names in place and extracts owned names
  const mixed = "import { Button, ListPage, type ListSummaryConfig, Drawer, Card } from '@/src/components/ui';\n";
  const mixedRes = rewriteSource('pmo-portal/pages/Demo.tsx', mixed);
  eq(
    mixedRes.text,
    "import { Button, Card } from '@/src/components/ui';\n"
      + "import { ListPage, type ListSummaryConfig } from '@/src/components/templates/ListPage';\n"
      + "import { Drawer } from '@/src/components/templates/Drawer';\n",
    'mixed barrel import',
  );
  // Idempotent on second run
  eq(rewriteSource('pmo-portal/pages/Demo.tsx', mixedRes.text).changed, false, 'mixed barrel idempotent');

  // Barrel import with only owned names removes barrel import completely
  const onlyOwned = "import { PageHeader, type PageHeaderProps } from '@/src/components/ui';\n";
  eq(
    rewriteSource('pmo-portal/pages/Demo.tsx', onlyOwned).text,
    "import { PageHeader, type PageHeaderProps } from '@/src/components/templates/PageHeader';\n",
    'only owned barrel import',
  );

  // Type-only barrel import preserves import type
  const typeOnly = "import type { ButtonProps, SubmitError, DrawerTotalRow } from '@/src/components/ui';\n";
  eq(
    rewriteSource('pmo-portal/pages/Demo.tsx', typeOnly).text,
    "import type { ButtonProps } from '@/src/components/ui';\n"
      + "import type { SubmitError } from '@/src/components/templates/EntityFormModal';\n"
      + "import type { DrawerTotalRow } from '@/src/components/templates/Drawer';\n",
    'type-only barrel import',
  );

  // Inline type-only moved specifiers promote to import type
  const inlineType = "import { Button, type SubmitError } from '@/src/components/ui';\n";
  eq(
    rewriteSource('pmo-portal/pages/Demo.tsx', inlineType).text,
    "import { Button } from '@/src/components/ui';\n"
      + "import type { SubmitError } from '@/src/components/templates/EntityFormModal';\n",
    'inline type-only promotion',
  );

  // Direct path and relative path imports
  const direct = "import { ListPage } from '@/src/components/ui/ListPage';\nimport type { ListSummaryConfig } from '@/src/components/ui/ListPageSummary';\n";
  eq(
    rewriteSource('pmo-portal/pages/Demo.tsx', direct).text,
    "import { ListPage } from '@/src/components/templates/ListPage';\nimport type { ListSummaryConfig } from '@/src/components/templates/ListPageSummary';\n",
    'direct ui path import',
  );
  const relDirect = "import { Drawer } from './Drawer';\n";
  eq(
    rewriteSource('pmo-portal/src/components/ui/FilterBar.tsx', relDirect).text,
    "import { Drawer } from '@/src/components/templates/Drawer';\n",
    'relative direct import from ui/',
  );

  // Non-owned names untouched
  const nonOwned = "import { Button, Card, StatTiles, KPITile, RecordSection } from '@/src/components/ui';\n";
  eq(rewriteSource('pmo-portal/pages/Demo.tsx', nonOwned).changed, false, 'non-owned untouched');

  // vi.mock splitting
  const mockSrc = [
    "vi.mock('@/src/components/ui', () => ({",
    '  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,',
    '  Drawer: () => null,',
    '  RecordSection: () => null,',
    '}));',
    '',
  ].join('\n');
  const mockRes = rewriteSource('pmo-portal/pages/Demo.test.tsx', mockSrc);
  eq(
    mockRes.text,
    [
      "vi.mock('@/src/components/ui', () => ({",
      '  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,',
      '  RecordSection: () => null,',
      '}));',
      "vi.mock('@/src/components/templates/Drawer', () => ({ Drawer: () => null }));",
      '',
    ].join('\n'),
    'vi.mock barrel splitting',
  );
  eq(rewriteSource('pmo-portal/pages/Demo.test.tsx', mockRes.text).changed, false, 'vi.mock idempotent');

  // Auth files skipped
  eq(skipReason('pmo-portal/src/auth/LoginPage.tsx'), 'auth', 'skip src/auth');
  eq(skipReason('pmo-portal/src/components/__tests__/authDialogRefresh.test.tsx'), 'auth', 'skip authDialogRefresh.test.tsx');
  eq(skipReason('pmo-portal/src/components/ui/index.ts'), 'infra', 'skip ui/index.ts');
  eq(skipReason('pmo-portal/src/components/ui/Drawer.tsx'), 'infra', 'skip ui shim');
  eq(skipReason('pmo-portal/pages/Companies.tsx'), null, 'do not skip screen');

  console.log('m12-templates self-test: ok');
  process.exit(0);
}

const dryRun = process.argv.includes('--dry-run');
const changedFiles = [];
const skippedAuthWithOwned = [];
const unrewritableAll = [];

for (const absPath of walk(APP_ROOT)) {
  const relPath = relative(REPO, absPath).replace(/\\/g, '/');
  const reason = skipReason(relPath);
  const src = readFileSync(absPath, 'utf8');

  if (reason === 'auth') {
    const check = rewriteSource(relPath, src);
    if (check.changed) skippedAuthWithOwned.push(relPath);
    continue;
  }
  if (reason === 'infra') continue;

  const { text, changed, unrewritable } = rewriteSource(relPath, src);
  unrewritableAll.push(...unrewritable);
  if (changed) {
    changedFiles.push(relPath);
    if (!dryRun) writeFileSync(absPath, text);
  }
}

console.log(`m12-templates${dryRun ? ' (dry-run)' : ''}: ${changedFiles.length} file(s) changed, ${skippedAuthWithOwned.length} auth file(s) skipped, ${unrewritableAll.length} unrewritable`);
if (skippedAuthWithOwned.length) {
  console.log('Skipped auth/permission files:\n  ' + skippedAuthWithOwned.join('\n  '));
}
if (unrewritableAll.length) {
  console.log('Unrewritable:\n  ' + unrewritableAll.join('\n  '));
}
