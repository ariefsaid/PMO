#!/usr/bin/env node
/**
 * Idempotent import rewriter for part move m14-oneoffs (#3478).
 *
 * Rewrites imports of the 33 moved blocks from the `@/src/components/ui` barrel,
 * from `@/src/components/ui/<Part>`, and `FileInput` / `FileInputProps` from
 * `@/src/components/ui/FormFields` to `@/src/components/blocks/<Part>`.
 *
 * Leaves all other imported names untouched, handles `type` imports and aliases,
 * handles `vi.mock` factories in tests, and skips `pmo-portal/src/auth/` (sign-in
 * and permission files stay on the temporary shims until their own move).
 *
 * Run:
 *   node scripts/part-moves/m14-oneoffs.mjs [--dry-run] [--self-test]
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const APP = join(REPO, 'pmo-portal');

/** Exact owned exports mapped to their new block filename under src/components/blocks/. */
export const OWNED_PARTS = {
  Tooltip: ['Tooltip', 'TOOLTIP_OPEN_DELAY_MS', 'TooltipProps'],
  Avatar: ['Avatar', 'AvatarProps', 'AvatarSize'],
  ViewToggle: ['ViewToggle', 'ViewOption', 'ViewToggleProps'],
  Tabs: ['Tabs', 'TabItem', 'TabsProps'],
  Switch: ['Switch', 'SwitchProps'],
  Checkbox: ['Checkbox', 'CheckboxProps'],
  FileInput: ['FileInput', 'FileInputProps'],
  GateNotice: ['GateNotice', 'GateNoticeProps'],
  AccessDenied: ['AccessDenied', 'AccessDeniedProps'],
  HelpPopover: ['HelpPopover', 'HelpPopoverProps'],
  ErrBanner: ['ErrBanner', 'ErrBannerProps'],
  ReturnedBanner: ['ReturnedBanner', 'ReturnedBannerProps'],
  LateText: ['LateText', 'LateTextProps'],
  LifecycleStepper: ['LifecycleStepper', 'LifecycleStep', 'StepState', 'LifecycleStepperProps'],
  Funnel: ['Funnel', 'FUNNEL_STAGE_MIN_REM', 'FUNNEL_BAR_TRACK_REM', 'FunnelStage', 'FunnelProps'],
  Kanban: ['Kanban', 'KanbanColumn', 'KanbanCard', 'KanbanColumnProps', 'KanbanCardProps', 'DropState'],
  KanbanStageIndicator: ['KanbanStageIndicator', 'KanbanStageItem', 'KanbanStageIndicatorProps'],
  ProjectNameLink: ['ProjectNameLink', 'ProjectNameLinkProps'],
  CompanyNameLink: ['CompanyNameLink', 'CompanyNameLinkProps'],
  ContactNameLink: ['ContactNameLink', 'ContactNameLinkProps'],
  EntityNameLink: ['EntityNameLink', 'EntityNameLinkProps'],
  RecordReference: ['RecordReference', 'RecordReferenceProps'],
  ReadState: ['ReadState', 'ReadStateProps', 'ReadStateLoadingOptions'],
  ApprovalRow: ['ApprovalRow', 'ApprovalRowProps'],
  DecisionContextSummary: ['DecisionContextSummary', 'DecisionContextSummaryProps'],
  Crossfade: ['Crossfade'],
  WhenNearViewport: ['WhenNearViewport', 'WhenNearViewportProps'],
  RowOpenControl: ['RowOpenControl'],
  OverlaySurface: [
    'overlayBackdropClassName',
    'overlayBackdropStyle',
    'overlayDesktopContainerClassName',
    'overlayDefaultDesktopWidthClassName',
    'overlayMobileContainerClassName',
    'overlayHeaderClassName',
    'overlayBodyClassName',
    'overlayFooterClassName',
  ],
  FilterBar: ['FilterBar', 'FilterBarProps', 'FilterBarFilter'],
  MobileToolbarDisclosure: ['MobileToolbarDisclosure', 'MobileToolbarDisclosureProps'],
  TimesheetGrid: ['TimesheetGrid', 'TimesheetDay', 'TimesheetGridRow', 'TimesheetGridProps'],
  TaxRateFields: ['TaxRateFields'],
};

const SYMBOL_TO_PART = new Map();
for (const [part, symbols] of Object.entries(OWNED_PARTS)) {
  for (const sym of symbols) SYMBOL_TO_PART.set(sym, part);
}

const DIRECT_PARTS = new Set(Object.keys(OWNED_PARTS).filter((p) => p !== 'FileInput'));

const SKIP_DIRS = new Set(['node_modules', 'dist', 'e2e', 'playwright-report', 'test-results', 'public', 'evals']);

/** Sign-in and permission files must stay untouched per coordinator ruling. */
export function isProtectedAuthFile(relPath) {
  return /^pmo-portal\/src\/auth\//.test(relPath);
}

function isSkippedComponentDir(relPath) {
  return /^pmo-portal\/src\/components\/(ui|blocks|shadcn|reui)\//.test(relPath);
}

function parseSpecifiers(rawBody, stmtIsType) {
  // Strip line/block comments inside the braces while preserving specifiers.
  const cleaned = rawBody.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  const parts = cleaned
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return parts.map((raw) => {
    const m = raw.match(/^(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if (!m) return { raw, isType: stmtIsType, imported: null, local: null };
    return {
      raw,
      isType: stmtIsType || Boolean(m[1]),
      imported: m[2],
      local: m[3] ?? m[2],
    };
  });
}

function formatSpec(spec, stmtIsType) {
  const prefix = !stmtIsType && spec.isType ? 'type ' : '';
  return spec.local && spec.local !== spec.imported
    ? `${prefix}${spec.imported} as ${spec.local}`
    : `${prefix}${spec.imported}`;
}

function buildImportStatement(part, specs, quote) {
  const allType = specs.every((s) => s.isType);
  const items = specs.map((s) => formatSpec(s, allType));
  const prefix = allType ? 'import type' : 'import';
  const target = `${quote}@/src/components/blocks/${part}${quote}`;
  const single = `${prefix} { ${items.join(', ')} } from ${target};`;
  if (single.length <= 120) return single;
  return `${prefix} {\n  ${items.join(',\n  ')},\n} from ${target};`;
}

function formatRemainingImport(stmtIsType, remaining, rawSpec, quote, hadNewlines) {
  const prefix = stmtIsType ? 'import type' : 'import';
  const items = remaining.map((s) => (s.imported ? formatSpec(s, stmtIsType) : s.raw));
  const single = `${prefix} { ${items.join(', ')} } from ${quote}${rawSpec}${quote};`;
  if (!hadNewlines && single.length <= 120) return single;
  if (single.length <= 110) return single;
  return `${prefix} {\n  ${items.join(',\n  ')},\n} from ${quote}${rawSpec}${quote};`;
}

/** Merge duplicate `import ... from '@/src/components/blocks/<Part>'` statements in a file. */
function mergeBlockImports(text, touchedParts) {
  let out = text;
  for (const part of touchedParts) {
    const re = new RegExp(
      `^[ \\t]*import(\\s+type)?\\s*\\{([^}]*)\\}\\s*from\\s*(['"])@/src/components/blocks/${part}\\3\\s*;?[ \\t]*$`,
      'gm',
    );
    const matches = [...out.matchAll(re)];
    if (matches.length <= 1) continue;
    const allSpecs = [];
    const seen = new Set();
    const quote = matches[0][3];
    for (const m of matches) {
      const stmtIsType = Boolean(m[1]);
      for (const spec of parseSpecifiers(m[2], stmtIsType)) {
        const key = `${spec.imported}:${spec.local}:${spec.isType ? 't' : 'v'}`;
        if (!seen.has(key)) {
          seen.add(key);
          allSpecs.push(spec);
        }
      }
    }
    const merged = buildImportStatement(part, allSpecs, quote);
    let idx = 0;
    out = out.replace(re, () => {
      idx += 1;
      return idx === 1 ? merged : '__M14_DROP_LINE__';
    });
    out = out.replace(/__M14_DROP_LINE__\r?\n?/g, '');
  }
  return out;
}

/** Find matching closing delimiter index starting at `openIdx`. */
function findMatching(src, openIdx, openChar, closeChar) {
  let depth = 0;
  let inStr = null;
  let escaped = false;
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i];
    if (inStr) {
      if (escaped) { escaped = false; continue; }
      if (ch === '\\') { escaped = true; continue; }
      if (ch === inStr) inStr = null;
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
    if (ch === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      i = nl === -1 ? src.length : nl;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      i = end === -1 ? src.length : end + 1;
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Extract a top-level property snippet `Key: <expr>` from an object literal body. */
function extractObjectProperty(objBody, propName) {
  const re = new RegExp(`(^|[,{\\s])(${propName}\\s*:\\s*)`, 'g');
  let m;
  while ((m = re.exec(objBody)) !== null) {
    const start = m.index + m[1].length;
    const valueStart = start + m[2].length;
    let depthParen = 0;
    let depthBrace = 0;
    let depthBracket = 0;
    let inStr = null;
    let escaped = false;
    let end = objBody.length;
    for (let i = valueStart; i < objBody.length; i++) {
      const ch = objBody[i];
      if (inStr) {
        if (escaped) { escaped = false; continue; }
        if (ch === '\\') { escaped = true; continue; }
        if (ch === inStr) inStr = null;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
      if (ch === '(') depthParen++;
      else if (ch === ')') depthParen--;
      else if (ch === '{') depthBrace++;
      else if (ch === '}') {
        if (depthBrace === 0) { end = i; break; }
        depthBrace--;
      } else if (ch === '[') depthBracket++;
      else if (ch === ']') depthBracket--;
      else if (ch === ',' && depthParen === 0 && depthBrace === 0 && depthBracket === 0) {
        end = i;
        break;
      }
    }
    return objBody.slice(start, end).trim();
  }
  return null;
}

/** Rewrite direct and barrel `vi.mock` calls that mock any owned block. */
function rewriteViMocks(source) {
  let out = source;

  // 1. Direct vi.mock('@/src/components/ui/<Part>', ...) -> '@/src/components/blocks/<Part>'
  out = out.replace(
    /(vi\.mock\s*\(\s*['"])([^'"]*components\/ui\/([A-Za-z0-9_]+))(['"])/g,
    (full, prefix, _spec, part, quote) => {
      if (!DIRECT_PARTS.has(part)) return full;
      return `${prefix}@/src/components/blocks/${part}${quote}`;
    },
  );

  // 2. Barrel vi.mock('@/src/components/ui', ...) that overrides an owned symbol
  const barrelMockRe = /vi\.mock\s*\(\s*(['"])@\/src\/components\/ui\1\s*,/g;
  const insertions = [];
  for (const m of out.matchAll(barrelMockRe)) {
    const callOpen = out.indexOf('(', m.index);
    const callClose = findMatching(out, callOpen, '(', ')');
    if (callClose === -1) continue;
    const stmtEnd = out[callClose + 1] === ';' ? callClose + 2 : callClose + 1;
    const block = out.slice(m.index, stmtEnd);
    const quote = m[1];

    // Case A: async (importOriginal) => { ... return { ...actual, Sym: Impl, ... }; }
    const returnMatch = block.match(/return\s*\{([\s\S]*?)\}\s*;/);
    if (returnMatch && block.includes('importOriginal')) {
      const returnBody = returnMatch[1];
      const byPart = new Map();
      for (const propMatch of returnBody.matchAll(/\b([A-Za-z_$][\w$]*)\s*:\s*([A-Za-z_$][\w$]*)/g)) {
        const [, key, refName] = propMatch;
        const part = SYMBOL_TO_PART.get(key);
        if (!part) continue;
        if (!byPart.has(part)) byPart.set(part, []);
        byPart.get(part).push({ key, refName });
      }
      const addMocks = [];
      for (const [part, entries] of byPart) {
        if (out.includes(`@/src/components/blocks/${part}`)) continue;
        // Extract local `const <refName> ...;` declarations from the factory body
        const decls = [];
        for (const { refName } of entries) {
          const declRe = new RegExp(`^[ \\t]*const\\s+${refName}\\b`, 'm');
          const dm = declRe.exec(block);
          if (!dm) continue;
          // Walk from declaration start to statement-ending `;` at brace/paren depth 0
          let depthBrace = 0;
          let depthParen = 0;
          let inStr = null;
          let escaped = false;
          let endIdx = -1;
          for (let i = dm.index; i < block.length; i++) {
            const ch = block[i];
            if (inStr) {
              if (escaped) { escaped = false; continue; }
              if (ch === '\\') { escaped = true; continue; }
              if (ch === inStr) inStr = null;
              continue;
            }
            if (ch === "'" || ch === '"' || ch === '`') { inStr = ch; continue; }
            if (ch === '{') depthBrace++;
            else if (ch === '}') depthBrace--;
            else if (ch === '(') depthParen++;
            else if (ch === ')') depthParen--;
            else if (ch === ';' && depthBrace === 0 && depthParen === 0) {
              endIdx = i + 1;
              break;
            }
          }
          if (endIdx !== -1) decls.push(block.slice(dm.index, endIdx));
        }
        const pairs = entries.map(({ key, refName }) => `${key}: ${refName}`).join(', ');
        addMocks.push(
          `vi.mock(${quote}@/src/components/blocks/${part}${quote}, async (importOriginal) => {\n` +
          `  const actual = await importOriginal<typeof import(${quote}@/src/components/blocks/${part}${quote})>();\n` +
          `${decls.join('\n')}\n` +
          `  return { ...actual, ${pairs} };\n` +
          `});`,
        );
      }
      if (addMocks.length) insertions.push({ pos: stmtEnd, text: '\n' + addMocks.join('\n') });
      continue;
    }

    // Case B: () => ({ Sym: ..., Other: ... })
    const arrowObjMatch = block.match(/=>\s*\(\s*\{/);
    if (arrowObjMatch) {
      const objOpen = block.indexOf('{', arrowObjMatch.index);
      const objClose = findMatching(block, objOpen, '{', '}');
      if (objClose === -1) continue;
      const objBody = block.slice(objOpen + 1, objClose);
      const byPart = new Map();
      for (const [sym, part] of SYMBOL_TO_PART) {
        const prop = extractObjectProperty(objBody, sym);
        if (!prop) continue;
        if (!byPart.has(part)) byPart.set(part, []);
        byPart.get(part).push(prop);
      }
      const addMocks = [];
      for (const [part, props] of byPart) {
        if (out.includes(`@/src/components/blocks/${part}`)) continue;
        addMocks.push(
          `vi.mock(${quote}@/src/components/blocks/${part}${quote}, () => ({\n` +
          `  ${props.join(',\n  ')},\n` +
          `}));`,
        );
      }
      if (addMocks.length) insertions.push({ pos: stmtEnd, text: '\n' + addMocks.join('\n') });
    }
  }

  for (let i = insertions.length - 1; i >= 0; i--) {
    const { pos, text } = insertions[i];
    out = out.slice(0, pos) + text + out.slice(pos);
  }
  return out;
}

/** Rewrite one file's source text. Returns `{ code, changed, rewrittenParts }`. */
export function rewriteSource(source) {
  let out = source;
  const touchedParts = new Set();

  // Match static named imports from `@/src/components/ui` or `@/src/components/ui/<File>`
  const importRe = /^([ \t]*)import(\s+type)?\s*\{([^}]*)\}\s*from\s*(['"])([^'"]*components\/ui(?:\/[^'"]*)?)\4\s*;?[ \t]*$/gm;

  out = out.replace(importRe, (full, indent, typeKw, body, quote, spec) => {
    const stmtIsType = Boolean(typeKw);
    const isBarrel = /components\/ui$/.test(spec);
    const directMatch = spec.match(/components\/ui\/([^/]+)$/);
    const directFile = directMatch ? directMatch[1].replace(/\.tsx?$/, '') : null;

    if (!isBarrel && !DIRECT_PARTS.has(directFile) && directFile !== 'FormFields') {
      return full;
    }

    const specs = parseSpecifiers(body, stmtIsType);
    const keep = [];
    const movedByPart = new Map();

    for (const s of specs) {
      const ownedPart = s.imported ? SYMBOL_TO_PART.get(s.imported) : null;
      const matchesHere =
        ownedPart &&
        (isBarrel ||
          (DIRECT_PARTS.has(directFile) && ownedPart === directFile) ||
          (directFile === 'FormFields' && ownedPart === 'FileInput'));

      if (matchesHere) {
        if (!movedByPart.has(ownedPart)) movedByPart.set(ownedPart, []);
        movedByPart.get(ownedPart).push(s);
        touchedParts.add(ownedPart);
      } else {
        keep.push(s);
      }
    }

    if (movedByPart.size === 0) return full;

    const lines = [];
    if (keep.length > 0) {
      lines.push(indent + formatRemainingImport(stmtIsType, keep, spec, quote, body.includes('\n')));
    }
    for (const [part, partSpecs] of movedByPart) {
      lines.push(indent + buildImportStatement(part, partSpecs, quote));
    }
    return lines.join('\n');
  });

  if (touchedParts.size > 0) {
    out = mergeBlockImports(out, touchedParts);
  }

  out = rewriteViMocks(out);

  return {
    code: out,
    changed: out !== source,
    rewrittenParts: [...touchedParts],
  };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(name)) out.push(p);
  }
  return out;
}

function selfTest() {
  const eq = (a, b, label) => {
    if (a !== b) {
      console.error(`m14-oneoffs self-test FAILED (${label}):\nGOT:\n${a}\nWANT:\n${b}`);
      process.exit(1);
    }
  };

  // 1. Mixed barrel import with inline type + unowned siblings
  const mixed = "import { Button, Tooltip, type TooltipProps, DataTable } from '@/src/components/ui';\n";
  const mixedWant =
    "import { Button, DataTable } from '@/src/components/ui';\n" +
    "import { Tooltip, type TooltipProps } from '@/src/components/blocks/Tooltip';\n";
  eq(rewriteSource(mixed).code, mixedWant, 'mixed barrel');
  eq(rewriteSource(mixedWant).code, mixedWant, 'mixed barrel idempotent');

  // 2. Statement-level import type
  const stmtType = "import type { TooltipProps, ButtonProps, CheckboxProps } from '@/src/components/ui';\n";
  const stmtTypeWant =
    "import type { ButtonProps } from '@/src/components/ui';\n" +
    "import type { TooltipProps } from '@/src/components/blocks/Tooltip';\n" +
    "import type { CheckboxProps } from '@/src/components/blocks/Checkbox';\n";
  eq(rewriteSource(stmtType).code, stmtTypeWant, 'statement import type');
  eq(rewriteSource(stmtTypeWant).code, stmtTypeWant, 'statement import type idempotent');

  // 3. Direct import + barrel import of same block merge cleanly
  const dup =
    "import { Tooltip } from '@/src/components/ui';\n" +
    "import { TOOLTIP_OPEN_DELAY_MS } from '@/src/components/ui/Tooltip';\n";
  const dupWant = "import { Tooltip, TOOLTIP_OPEN_DELAY_MS } from '@/src/components/blocks/Tooltip';\n";
  eq(rewriteSource(dup).code, dupWant, 'merge duplicate block imports');
  eq(rewriteSource(dupWant).code, dupWant, 'merge duplicate idempotent');

  // 4. FileInput from FormFields keeps sibling FormFields imports untouched
  const fi = "import { FileInput, FormErrorStrip } from '@/src/components/ui/FormFields';\n";
  const fiWant =
    "import { FormErrorStrip } from '@/src/components/ui/FormFields';\n" +
    "import { FileInput } from '@/src/components/blocks/FileInput';\n";
  eq(rewriteSource(fi).code, fiWant, 'FileInput split from FormFields');
  eq(rewriteSource(fiWant).code, fiWant, 'FileInput split idempotent');

  // 5. Direct vi.mock
  const vmDirect = "vi.mock('@/src/components/ui/Avatar', () => ({ Avatar: () => null }));\n";
  const vmDirectWant = "vi.mock('@/src/components/blocks/Avatar', () => ({ Avatar: () => null }));\n";
  eq(rewriteSource(vmDirect).code, vmDirectWant, 'direct vi.mock');
  eq(rewriteSource(vmDirectWant).code, vmDirectWant, 'direct vi.mock idempotent');

  // 6. Barrel vi.mock plain object
  const vmBarrel =
    "vi.mock('@/src/components/ui', () => ({\n" +
    "  Tooltip: ({ children }: { children: React.ReactNode }) => <>{children}</>,\n" +
    "  Drawer: () => null,\n" +
    '}));\n';
  const vmBarrelRes = rewriteSource(vmBarrel);
  if (!vmBarrelRes.code.includes("vi.mock('@/src/components/blocks/Tooltip'")) {
    console.error('m14-oneoffs self-test FAILED (barrel vi.mock plain)');
    process.exit(1);
  }
  eq(rewriteSource(vmBarrelRes.code).code, vmBarrelRes.code, 'barrel vi.mock plain idempotent');

  // 7. Unowned names stay untouched
  const unowned = "import { Button, Card, DataTable, NumberField, useMoneyInputMask } from '@/src/components/ui';\n";
  eq(rewriteSource(unowned).changed, false, 'unowned names untouched');

  // 8. Protected auth paths
  eq(isProtectedAuthFile('pmo-portal/src/auth/LoginPage.tsx'), true, 'auth path skipped');
  eq(isProtectedAuthFile('pmo-portal/pages/Procurement.tsx'), false, 'page path rewritten');

  console.log('m14-oneoffs self-test: ok');
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) {
    selfTest();
    process.exit(0);
  }

  const dryRun = process.argv.includes('--dry-run');
  const changedFiles = [];
  const skippedAuthFiles = [];

  for (const file of walk(APP)) {
    const rel = relative(REPO, file).replace(/\\/g, '/');
    if (isSkippedComponentDir(rel)) continue;
    const src = readFileSync(file, 'utf8');
    if (!src.includes('components/ui')) continue;

    const res = rewriteSource(src);
    if (!res.changed) continue;

    if (isProtectedAuthFile(rel)) {
      skippedAuthFiles.push(rel);
      continue;
    }

    changedFiles.push(rel);
    if (!dryRun) writeFileSync(file, res.code);
  }

  console.log(
    `m14-oneoffs${dryRun ? ' (dry-run)' : ''}: ${changedFiles.length} file(s) changed, ${skippedAuthFiles.length} auth file(s) skipped`,
  );
  if (skippedAuthFiles.length) {
    console.log('Skipped auth files:\n  ' + skippedAuthFiles.join('\n  '));
  }
}
