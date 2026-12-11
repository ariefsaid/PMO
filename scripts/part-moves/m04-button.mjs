import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const rootArg = process.argv.indexOf('--root');
const root = rootArg < 0 ? defaultRoot : resolve(process.argv[rootArg + 1]);
const app = join(root, 'pmo-portal');
const ui = join(app, 'src/components/ui');
const destinations = {
  Button: '@/src/components/blocks/ActionButton',
  ButtonProps: '@/src/components/blocks/ActionButton',
  ButtonVariant: '@/src/components/blocks/ActionButton',
  ButtonSize: '@/src/components/blocks/ActionButton',
  buttonClasses: '@/src/components/blocks/ActionButton/buttonClasses',
  buttonExtraClasses: '@/src/components/blocks/ActionButton/buttonClasses',
  libraryButtonProps: '@/src/components/blocks/ActionButton/buttonClasses',
  Icon: '@/src/components/blocks/Icon',
  IconProps: '@/src/components/blocks/Icon',
  IconName: '@/src/components/blocks/Icon',
  ICON_NAMES: '@/src/components/blocks/Icon',
  ICON_PATHS: '@/src/components/blocks/Icon/iconPaths',
};
const direct = {
  Button: '@/src/components/blocks/ActionButton',
  buttonClasses: '@/src/components/blocks/ActionButton/buttonClasses',
  icons: '@/src/components/blocks/Icon',
  iconPaths: '@/src/components/blocks/Icon/iconPaths',
};
const protectedPath = /(?:^|\/)(?:auth|authentication|authorization)(?:\/|$)|(?:^|\/)[^/]*(?:login|logout|sign[\W_]?in|consent|permission|authz|rbac|accessdenied|accesscontrol|rolenames)[^/]*$/i;
const otherWorker = /\/src\/components\/ui\/(?:__tests__\/)?(?:ListState|StatusPill)(?:\.[^/]*)?\.(?:tsx?|jsx?)$/;
const isSource = /\.[cm]?[jt]sx?$/;

function sourcePath(file, specifier) {
  if (specifier.startsWith('@/')) return resolve(app, specifier.slice(2));
  if (specifier.startsWith('.')) return resolve(dirname(file), specifier);
  return '';
}

function* files(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name.startsWith('.')) continue;
    const file = join(dir, entry.name);
    if (entry.isDirectory()) yield* files(file);
    else if (isSource.test(file)) yield file;
  }
}

function rewrite(file, input) {
  const moneyFile = /(?:money|budget|invoice|payment|imprest|billing|timeandmaterials|expense)/i.test(file);
  const mayRewriteMocks = !moneyFile || /\.test\.[cm]?[jt]sx?$/.test(file);
  const namedImport = /\bimport\s+(type\s+)?\{([^}]*)\}\s+from\s+(['"])([^'"]+)\3\s*;?/g;
  let text = input.replace(namedImport, (original, typeOnly, names, quote, specifier) => {
    const resolved = sourcePath(file, specifier);
    const base = resolved.startsWith(`${ui}${sep}`) ? relative(ui, resolved) : '';
    if (resolved !== ui && !Object.hasOwn(direct, base)) return original;
    const remaining = [];
    const moved = new Map();
    for (const part of names.split(',')) {
      const entry = part.trim();
      if (!entry) continue;
      const name = entry.replace(/^type\s+/, '').split(/\s+as\s+/)[0];
      const dest = destinations[name];
      if (!dest || (base && !direct[base])) remaining.push(entry);
      else moved.set(dest, [...(moved.get(dest) ?? []), entry]);
    }
    if (!moved.size) return original;
    const prefix = typeOnly ? 'import type' : 'import';
    const statements = remaining.length ? [`${prefix} { ${remaining.join(', ')} } from ${quote}${specifier}${quote};`] : [];
    for (const [dest, entries] of moved) statements.push(`${prefix} { ${entries.join(', ')} } from ${quote}${dest}${quote};`);
    return statements.join('\n');
  });

  // Direct module mocks and their type queries must refer to the same module as the caller.
  if (mayRewriteMocks) {
    text = text.replace(/(\b(?:vi\.mock|import)\s*\(\s*)(['"])([^'"]+)\2/g, (literal, prefix, quote, specifier) => {
      const resolved = sourcePath(file, specifier);
      const base = resolved.startsWith(`${ui}${sep}`) ? relative(ui, resolved) : '';
      return Object.hasOwn(direct, base) ? `${prefix}${quote}${direct[base]}${quote}` : literal;
    });
  }
  // A barrel mock that wraps Button also needs the new module mocked. Keep the
  // original factory for other exports, and copy only its Button override.
  if (mayRewriteMocks) {
    text = text.replace(/vi\.mock\((['"])@\/src\/components\/ui\1, async \(importOriginal\) => \{[\s\S]*?\n\}\);/g, (mock) => {
      if (!/return \{ \.\.\.actual, Button: ButtonWithVariant(?:, [^\n]*)? \};/.test(mock)) return mock;
      const copy = mock
        .replaceAll('@/src/components/ui', '@/src/components/blocks/ActionButton')
        .replace(/return \{ \.\.\.actual, Button: ButtonWithVariant(?:, [^\n]*)? \};/, 'return { ...actual, Button: ButtonWithVariant };');
      if (text.includes("vi.mock('@/src/components/blocks/ActionButton'")) return mock;
      return `${mock}\n${copy}`;
    });
  }
  return text;
}

let changed = 0;
const skipped = [];
for (const file of files(app)) {
  const rel = relative(root, file).split(sep).join('/');
  if (rel.startsWith('pmo-portal/src/components/blocks/ActionButton/') || rel.startsWith('pmo-portal/src/components/blocks/Icon/') || rel === 'pmo-portal/src/components/ui/index.ts' || /\/src\/components\/ui\/(?:Button|buttonClasses|icons|iconPaths)\.[jt]sx?$/.test(rel)) continue;
  const input = readFileSync(file, 'utf8');
  const output = rewrite(file, input);
  if (input === output) continue;
  if (protectedPath.test(rel) || otherWorker.test(rel)) {
    skipped.push(rel);
    continue;
  }
  writeFileSync(file, output);
  changed++;
}
console.log(`Changed ${changed} files.`);
if (skipped.length) console.log(`Skipped protected or independently owned files:\n${skipped.join('\n')}`);
