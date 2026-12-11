#!/usr/bin/env node
/**
 * Part move m09-dialogs (#3478): idempotent import rewriter for ConfirmDialog,
 * ReasonDialog, UnsavedChangesDialog and their prop/helper types.
 *
 * Moves imports of owned names from the old hand-built barrel (`@/src/components/ui`
 * or relative equivalents) and direct old file paths (`@/src/components/ui/ConfirmDialog`,
 * `ReasonDialog`, `UnsavedChangesDialog`) to `@/src/components/blocks/dialogs`.
 *
 * Leaves every other imported name untouched, handles `import type` and inline
 * `type` specifiers, handles `vi.mock` factories, and skips `pmo-portal/src/auth/`
 * (sign-in and permission files) plus the temporary shims themselves.
 *
 * Usage:
 *   node scripts/part-moves/m09-dialogs.mjs             # rewrite files in place
 *   node scripts/part-moves/m09-dialogs.mjs --check     # print what would change, exit 1 if any
 *   node scripts/part-moves/m09-dialogs.mjs --self-test # run built-in unit tests
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, posix, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORTAL = join(REPO, 'pmo-portal');

export const TARGET = '@/src/components/blocks/dialogs';

export const OWNED_VALUES = new Set([
  'ConfirmDialog',
  'ReasonDialog',
  'UnsavedChangesDialog',
]);

export const OWNED_TYPES = new Set([
  'ConfirmDialogProps',
  'ConfirmTone',
  'ReasonDialogProps',
  'ReasonKind',
  'UnsavedChangesDialogProps',
]);

export const OWNED_ALL = new Set([...OWNED_VALUES, ...OWNED_TYPES]);

const OLD_SOURCES = new Set([
  'pmo-portal/src/components/ui',
  'pmo-portal/src/components/ui/index',
  'pmo-portal/src/components/ui/ConfirmDialog',
  'pmo-portal/src/components/ui/ReasonDialog',
  'pmo-portal/src/components/ui/UnsavedChangesDialog',
]);

const OLD_DIRECT_SOURCES = new Set([
  'pmo-portal/src/components/ui/ConfirmDialog',
  'pmo-portal/src/components/ui/ReasonDialog',
  'pmo-portal/src/components/ui/UnsavedChangesDialog',
]);

const SKIP_EXACT = new Set([
  'pmo-portal/src/components/ui/index.ts',
  'pmo-portal/src/components/ui/ConfirmDialog.tsx',
  'pmo-portal/src/components/ui/ReasonDialog.tsx',
  'pmo-portal/src/components/ui/UnsavedChangesDialog.tsx',
]);

export function shouldSkip(repoRelPath) {
  const p = repoRelPath.replace(/\\/g, '/');
  if (SKIP_EXACT.has(p)) return true;
  if (p.startsWith('pmo-portal/src/auth/')) return true;
  if (p.startsWith('pmo-portal/src/components/blocks/dialogs/')) return true;
  return false;
}

/** Resolve an import specifier from a repo-relative file path to a repo-relative module path without extension. */
export function resolveModulePath(spec, repoRelPath) {
  let resolved;
  if (spec.startsWith('@/')) {
    resolved = posix.normalize(`pmo-portal/${spec.slice(2)}`);
  } else if (spec.startsWith('.')) {
    const dir = posix.dirname(repoRelPath.replace(/\\/g, '/'));
    resolved = posix.normalize(posix.join(dir, spec));
  } else {
    return null;
  }
  return resolved.replace(/\.(tsx?|mts|cts)$/, '');
}

function isOldSource(spec, repoRelPath) {
  const resolved = resolveModulePath(spec, repoRelPath);
  return resolved !== null && OLD_SOURCES.has(resolved);
}

function isOldDirectSource(spec, repoRelPath) {
  const resolved = resolveModulePath(spec, repoRelPath);
  return resolved !== null && OLD_DIRECT_SOURCES.has(resolved);
}

function isTargetSource(spec, repoRelPath) {
  if (spec === TARGET) return true;
  const resolved = resolveModulePath(spec, repoRelPath);
  return (
    resolved === 'pmo-portal/src/components/blocks/dialogs' ||
    resolved === 'pmo-portal/src/components/blocks/dialogs/index'
  );
}

/** Parse `{ a, type b as c }` body into structured specifiers. */
function parseSpecifiers(body, statementIsType) {
  const out = [];
  for (const rawPart of body.split(',')) {
    const trimmed = rawPart.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^(type\s+)?([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/);
    if (!m) return null;
    const inlineType = Boolean(m[1]);
    const imported = m[2];
    const local = m[3] ?? imported;
    out.push({
      isType: statementIsType || inlineType,
      imported,
      local,
    });
  }
  return out;
}

function formatSpec(spec, statementIsType) {
  const alias = spec.local !== spec.imported ? `${spec.imported} as ${spec.local}` : spec.imported;
  return !statementIsType && spec.isType ? `type ${alias}` : alias;
}

function formatImportStatement(specs, source, quote, multiline, indent, hasSemicolon) {
  const allType = specs.every((s) => s.isType);
  const typeKw = allType ? 'type ' : '';
  const semi = hasSemicolon ? ';' : '';
  if (multiline) {
    const itemIndent = indent || '  ';
    const lines = specs.map((s) => `${itemIndent}${formatSpec(s, allType)},`);
    return `import ${typeKw}{\n${lines.join('\n')}\n} from ${quote}${source}${quote}${semi}`;
  }
  return `import ${typeKw}{ ${specs.map((s) => formatSpec(s, allType)).join(', ')} } from ${quote}${source}${quote}${semi}`;
}

function mergeSpecs(existing, added) {
  const byKey = new Map();
  for (const s of [...existing, ...added]) {
    const key = `${s.imported}::${s.local}`;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, { ...s });
    } else if (prev.isType && !s.isType) {
      prev.isType = false;
    }
  }
  return [...byKey.values()];
}

const IMPORT_RE = /^import\s+(?:(type)\s+)?\{([\s\S]*?)\}\s+from\s+(['"])([^'"]+)\3\s*(;)?[ \t]*$/gm;

/** Rewrite `vi.mock` calls referencing old dialog direct paths or overriding owned names in the ui barrel. */
function rewriteViMocks(text, repoRelPath) {
  let next = text;

  // 1. Direct path vi.mock / vi.doMock: rewrite module specifier to TARGET.
  next = next.replace(
    /\b(vi\.(?:mock|doMock)\(\s*)(['"])([^'"]+)\2/g,
    (full, prefix, quote, spec) => {
      if (isOldDirectSource(spec, repoRelPath)) {
        return `${prefix}${quote}${TARGET}${quote}`;
      }
      return full;
    },
  );

  // 2. Barrel vi.mock('@/src/components/ui', ...) that overrides any owned value export.
  if (!next.includes(`vi.mock('${TARGET}'`) && !next.includes(`vi.mock("${TARGET}"`)) {
    const barrelMockRe = /vi\.mock\(\s*(['"])([^'"]+)\1\s*,\s*(?:async\s*)?\([^)]*\)\s*=>\s*\{[\s\S]*?\n\}\);/g;
    next = next.replace(barrelMockRe, (block, quote, spec) => {
      const resolved = resolveModulePath(spec, repoRelPath);
      if (resolved !== 'pmo-portal/src/components/ui' && resolved !== 'pmo-portal/src/components/ui/index') {
        return block;
      }
      const overrides = [];
      for (const name of OWNED_VALUES) {
        const propRe = new RegExp(`(^|[{,\\s])${name}\\s*(?::|\\(|,|\\})`, 'm');
        if (propRe.test(block)) overrides.push(name);
      }
      if (overrides.length === 0) return block;
      const picked = overrides.map((n) => `    ${n}: ui.${n},`).join('\n');
      const companion = [
        `vi.mock(${quote}${TARGET}${quote}, async (importOriginal) => {`,
        `  const actual = await importOriginal<typeof import(${quote}${TARGET}${quote})>();`,
        `  const ui = await import(${quote}${spec}${quote});`,
        `  return {`,
        `    ...actual,`,
        picked,
        `  };`,
        `});`,
      ].join('\n');
      return `${block}\n${companion}`;
    });
  }

  return next;
}

/** Rewrite one file's source text. Returns `{ changed, text, moved }`. */
export function rewriteText(text, repoRelPath) {
  if (shouldSkip(repoRelPath)) return { changed: false, text, moved: [] };

  const matches = [...text.matchAll(IMPORT_RE)].map((m) => ({
    full: m[0],
    start: m.index,
    end: m.index + m[0].length,
    isType: Boolean(m[1]),
    body: m[2],
    quote: m[3],
    source: m[4],
    semi: Boolean(m[5]),
    multiline: m[2].includes('\n'),
    indent: m[2].match(/\n([ \t]+)\S/)?.[1] ?? '  ',
  }));

  const existingTarget = matches.find((m) => isTargetSource(m.source, repoRelPath)) ?? null;
  const collectedOwned = [];
  const edits = [];
  let firstInsertAnchor = null;

  for (const m of matches) {
    if (!isOldSource(m.source, repoRelPath)) continue;
    const parsed = parseSpecifiers(m.body, m.isType);
    if (!parsed) continue;
    const owned = parsed.filter((s) => OWNED_ALL.has(s.imported));
    if (owned.length === 0) continue;
    const kept = parsed.filter((s) => !OWNED_ALL.has(s.imported));

    collectedOwned.push(...owned);

    if (kept.length === 0) {
      if (!existingTarget && !firstInsertAnchor) {
        firstInsertAnchor = { kind: 'replace', match: m };
      } else {
        // Remove the now-empty import (including its trailing newline if present).
        const consumeEnd = text[m.end] === '\n' ? m.end + 1 : m.end;
        edits.push({ start: m.start, end: consumeEnd, replacement: '' });
      }
    } else {
      const rebuilt = formatImportStatement(kept, m.source, m.quote, m.multiline, m.indent, m.semi);
      if (!existingTarget && !firstInsertAnchor) {
        firstInsertAnchor = { kind: 'after', match: m, rebuilt };
      } else {
        edits.push({ start: m.start, end: m.end, replacement: rebuilt });
      }
    }
  }

  let next = text;

  if (collectedOwned.length > 0) {
    if (existingTarget) {
      const existingSpecs = parseSpecifiers(existingTarget.body, existingTarget.isType) ?? [];
      const merged = mergeSpecs(existingSpecs, collectedOwned);
      const rebuiltTarget = formatImportStatement(
        merged,
        existingTarget.source,
        existingTarget.quote,
        existingTarget.multiline,
        existingTarget.indent,
        existingTarget.semi,
      );
      edits.push({ start: existingTarget.start, end: existingTarget.end, replacement: rebuiltTarget });
    } else if (firstInsertAnchor) {
      const merged = mergeSpecs([], collectedOwned);
      const m = firstInsertAnchor.match;
      const newImport = formatImportStatement(merged, TARGET, m.quote, false, '  ', m.semi);
      if (firstInsertAnchor.kind === 'replace') {
        edits.push({ start: m.start, end: m.end, replacement: newImport });
      } else {
        edits.push({ start: m.start, end: m.end, replacement: `${firstInsertAnchor.rebuilt}\n${newImport}` });
      }
    }

    edits.sort((a, b) => b.start - a.start);
    for (const e of edits) {
      next = next.slice(0, e.start) + e.replacement + next.slice(e.end);
    }
  }

  next = rewriteViMocks(next, repoRelPath);

  return {
    changed: next !== text,
    text: next,
    moved: [...new Set(collectedOwned.map((s) => s.imported))],
  };
}

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(p);
  }
  return out;
}

if (process.argv.includes('--self-test')) {
  const eq = (actual, expected, label) => {
    if (actual !== expected) {
      console.error(`m09-dialogs self-test FAILED (${label}):\n--- actual ---\n${actual}\n--- expected ---\n${expected}`);
      process.exit(1);
    }
  };

  // 1. Mixed barrel import splits cleanly and is idempotent
  const s1 = `import { Button, ConfirmDialog, type ConfirmTone, useToast } from '@/src/components/ui';\n`;
  const r1 = rewriteText(s1, 'pmo-portal/pages/Demo.tsx');
  eq(
    r1.text,
    `import { Button, useToast } from '@/src/components/ui';\nimport { ConfirmDialog, type ConfirmTone } from '@/src/components/blocks/dialogs';\n`,
    'mixed barrel split',
  );
  eq(rewriteText(r1.text, 'pmo-portal/pages/Demo.tsx').changed, false, 'mixed barrel idempotent');

  // 2. Direct path imports collapse into one target import
  const s2 = [
    `import { ConfirmDialog } from '@/src/components/ui/ConfirmDialog';`,
    `import { UnsavedChangesDialog } from '@/src/components/ui/UnsavedChangesDialog';`,
    '',
  ].join('\n');
  const r2 = rewriteText(s2, 'pmo-portal/src/components/comments/CommentsSection.tsx');
  eq(
    r2.text,
    `import { ConfirmDialog, UnsavedChangesDialog } from '@/src/components/blocks/dialogs';\n`,
    'two direct imports merge',
  );
  eq(rewriteText(r2.text, 'pmo-portal/src/components/comments/CommentsSection.tsx').changed, false, 'direct merge idempotent');

  // 3. Type-only import stays `import type`
  const s3 = `import type { ConfirmDialogProps, ButtonProps } from '@/src/components/ui';\n`;
  const r3 = rewriteText(s3, 'pmo-portal/pages/Demo.tsx');
  eq(
    r3.text,
    `import type { ButtonProps } from '@/src/components/ui';\nimport type { ConfirmDialogProps } from '@/src/components/blocks/dialogs';\n`,
    'type-only import',
  );

  // 4. Relative direct and barrel imports
  const s4 = `import { ConfirmDialog, Drawer } from '../index';\n`;
  const r4 = rewriteText(s4, 'pmo-portal/src/components/ui/__tests__/ToastDialogGeometry.test.tsx');
  eq(
    r4.text,
    `import { Drawer } from '../index';\nimport { ConfirmDialog } from '@/src/components/blocks/dialogs';\n`,
    'relative barrel',
  );

  // 5. Skips src/auth/
  const s5 = `import { ConfirmDialog } from '@/src/components/ui';\n`;
  eq(rewriteText(s5, 'pmo-portal/src/auth/LoginPage.tsx').changed, false, 'skips src/auth');

  // 6. Direct vi.mock rewrite
  const s6 = `vi.mock('@/src/components/ui/ConfirmDialog', () => ({ ConfirmDialog: () => null }));\n`;
  const r6 = rewriteText(s6, 'pmo-portal/pages/Demo.test.tsx');
  eq(
    r6.text,
    `vi.mock('@/src/components/blocks/dialogs', () => ({ ConfirmDialog: () => null }));\n`,
    'direct vi.mock',
  );
  eq(rewriteText(r6.text, 'pmo-portal/pages/Demo.test.tsx').changed, false, 'direct vi.mock idempotent');

  // 7. Barrel vi.mock overriding ConfirmDialog adds companion mock idempotently
  const s7 = [
    `vi.mock('@/src/components/ui', async (importOriginal) => {`,
    `  const actual = await importOriginal<typeof import('@/src/components/ui')>();`,
    `  return { ...actual, ConfirmDialog: () => null };`,
    `});`,
    '',
  ].join('\n');
  const r7 = rewriteText(s7, 'pmo-portal/pages/Demo.test.tsx');
  if (!r7.text.includes(`vi.mock('@/src/components/blocks/dialogs'`)) {
    console.error('m09-dialogs self-test FAILED (barrel vi.mock companion)');
    process.exit(1);
  }
  eq(rewriteText(r7.text, 'pmo-portal/pages/Demo.test.tsx').changed, false, 'barrel vi.mock idempotent');

  console.log('m09-dialogs self-test: ok');
  process.exit(0);
}

const checkOnly = process.argv.includes('--check');
const changedFiles = [];
const skippedAuthFiles = [];

for (const absPath of walk(PORTAL)) {
  const relPath = normalize(relative(REPO, absPath)).replace(/\\/g, '/');
  const text = readFileSync(absPath, 'utf8');
  if (relPath.startsWith('pmo-portal/src/auth/')) {
    if ([...OWNED_ALL].some((n) => text.includes(n))) {
      skippedAuthFiles.push(relPath);
    }
    continue;
  }
  const res = rewriteText(text, relPath);
  if (res.changed) {
    changedFiles.push(relPath);
    if (!checkOnly) {
      writeFileSync(absPath, res.text);
    }
  }
}

console.log(
  `${checkOnly ? 'Would rewrite' : 'Rewrote'} ${changedFiles.length} file(s)` +
    (skippedAuthFiles.length ? `; skipped ${skippedAuthFiles.length} auth file(s): ${skippedAuthFiles.join(', ')}` : ''),
);
if (checkOnly && changedFiles.length > 0) process.exit(1);
