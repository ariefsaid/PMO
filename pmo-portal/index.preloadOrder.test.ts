import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** MP 1.6: the entry loads the route table at once but starts the page files only through preloadAfterShell. */
describe('entry route preload order', () => {
  const source = readFileSync(resolve(__dirname, 'index.tsx'), 'utf8');
  it('imports the route table without waiting', () => {
    expect(source).toMatch(/void import\('\.\/routePreload'\)/);
  });
  it('calls preloadForPath only inside preloadAfterShell', () => {
    const calls = [...source.matchAll(/preloadForPath\(/g)];
    expect(calls).toHaveLength(1);
    const inside = source.match(/preloadAfterShell\(\(\) => preloadForPath\(window\.location\.pathname\)\)/);
    expect(inside).not.toBeNull();
  });
});
