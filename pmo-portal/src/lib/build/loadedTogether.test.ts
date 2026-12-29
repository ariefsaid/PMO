import { describe, expect, it } from 'vitest';
import { loadedTogether } from './loadedTogether';

type Info = { importedIds?: string[]; dynamicallyImportedIds?: string[] };
/** Page and Other are lazy pages. The page opens Panel later. `owned` files already have a chunk. */
const run = (graph: Record<string, Info>, owned: string[] = []) => {
  const groups = loadedTogether({
    entries: ['/index.ts'],
    ids: Object.keys(graph),
    info: (id) => ({ importedIds: [], dynamicallyImportedIds: [], ...graph[id] }),
    owned: (id) => owned.includes(id),
  });
  const names = new Map<string, string[]>();
  for (const [id, name] of groups) names.set(name, [...(names.get(name) ?? []), id].sort());
  return [...names.values()];
};
const start = { '/index.ts': { dynamicallyImportedIds: ['/Page.ts', '/Other.ts'] }, '/Other.ts': {} };

describe('#3617 files a page always loads together', () => {
  it('joins two files of a page that different later panels of that page also use', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {},
    })).toEqual([['/a.ts', '/b.ts']]);
  });

  it('leaves a file that only one page uses inside that page, where it needs no import text', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/own.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {}, '/own.ts': {},
    })).toEqual([['/a.ts', '/b.ts']]);
  });

  it('keeps them apart when the panel also opens from a page that has loaded neither', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Other.ts': { dynamicallyImportedIds: ['/Panel.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {},
    })).toEqual([]);
  });

  it('leaves files alone when the bundler already keeps them in one chunk', () => {
    expect(run({ ...start, '/Page.ts': { importedIds: ['/a.ts', '/b.ts'] }, '/a.ts': {}, '/b.ts': {} })).toEqual([]);
  });

  it('leaves out a file whose own import other pages load, because the bundler would pull that import in', () => {
    const graph = {
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/c.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Other.ts': { importedIds: ['/wide.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts', '/c.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {}, '/c.ts': { importedIds: ['/wide.ts'] }, '/wide.ts': {},
    };
    expect(run(graph)).toEqual([['/a.ts', '/b.ts']]);
    // An import that already has a chunk stays in it, so it holds nothing back.
    expect(run(graph, ['/wide.ts'])).toEqual([['/a.ts', '/b.ts', '/c.ts']]);
  });

  it('never moves a lazy page or panel into a shared chunk', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/Panel.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {},
    })).toEqual([['/a.ts', '/b.ts']]);
  });
});
