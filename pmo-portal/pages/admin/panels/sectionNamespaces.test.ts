import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { expect, it } from 'vitest';
import { namespacesForPath } from '@/routePreload';
import { SECTION_NAMESPACES, SECTION_PANELS } from '.';

const resolveImport = (from: string, spec: string): string | undefined => {
  const base = spec.startsWith('@/') ? spec.slice(2) : spec.startsWith('.') ? join(dirname(from), spec) : undefined;
  return base && ['.tsx', '.ts', '/index.ts', '/index.tsx'].map((end) => base + end).find((file) => existsSync(file));
};

/** The text files named by a component and by the components it imports. */
function textFilesOf(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return new Set();
  seen.add(file);
  const source = readFileSync(file, 'utf8');
  const found = new Set([
    ...[...source.matchAll(/useTranslation\(\s*\[?([^)\]]*)/g)].flatMap((m) => [...m[1].matchAll(/'(\w+)'/g)].map((n) => n[1])),
    ...[...source.matchAll(/\bt\('(\w+):/g)].map((m) => m[1]),
  ]);
  for (const [, spec] of source.matchAll(/^import (?!type\b)[^;]*?from '([^']+)'/gm)) {
    const target = resolveImport(file, spec);
    if (target && (target.includes('components/') || target.startsWith('pages/'))) textFilesOf(target, seen).forEach((n) => found.add(n));
  }
  return found;
}

// Text that the section does not show when it opens.
const SHOWN_LATER: Record<string, string> = {
  dashboard: 'only the opened help popover',
  'integrations:finance': 'only an organisation connected to Odoo',
};

it('every Administration section starts its own text files with its code, so no late file draws it again (#3785)', () => {
  const panels = [...readFileSync('pages/admin/panels/index.ts', 'utf8').matchAll(/^\s+'?([a-z-]+)'?: lazyWithPreload\(\(\) => import\('\.\/(\w+)'\)/gm)];
  expect(panels.map((m) => m[1]).sort()).toEqual(Object.keys(SECTION_PANELS).sort());
  const late = panels.flatMap(([, section, file]) => {
    const early = new Set<string>(['common', ...namespacesForPath(`/administration/${section}`), ...(SECTION_NAMESPACES[section as keyof typeof SECTION_PANELS] ?? [])]);
    return [...textFilesOf(`pages/admin/panels/${file}.tsx`)]
      .filter((name) => !early.has(name) && !SHOWN_LATER[name] && !SHOWN_LATER[`${section}:${name}`])
      .map((name) => `${section}: ${name}`);
  });
  expect(late).toEqual([]);
});
