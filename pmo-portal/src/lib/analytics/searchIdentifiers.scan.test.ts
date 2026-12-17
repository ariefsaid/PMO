import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { resolveSearchIdentifiers } from './identifiers';

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (name === 'node_modules') return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx$/.test(name) && !/\.test\./.test(name) ? [path] : [];
  });
}

describe('declared search identities in source', () => {
  const found = ['src', 'pages', 'components'].flatMap(sources).flatMap((file) =>
    [...readFileSync(file, 'utf8').matchAll(/searchSurface="([^"]+)"\s+module="([^"]+)"/g)]
      .map((m) => ({ file, surface: m[1], module: m[2] })));

  it('finds the shared picker declarations', () => {
    expect(found.length).toBeGreaterThan(100);
  });

  it('every declared surface and module pair is in the finite registry', () => {
    const bad = found.filter((d) => !resolveSearchIdentifiers(d.surface, d.module));
    expect(bad).toEqual([]);
  });

  it('rejects a pair that is not declared, including a registered surface under a wrong module', () => {
    expect(resolveSearchIdentifiers('person-picker', 'finance')).toBeUndefined();
    expect(resolveSearchIdentifiers('catch-all', 'unknown')).toBeUndefined();
    expect(resolveSearchIdentifiers('person-picker', 'meetings')).toEqual({ searchSurface: 'person-picker', module: 'meetings' });
  });
});
