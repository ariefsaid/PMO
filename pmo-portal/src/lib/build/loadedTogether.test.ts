import { describe, expect, it } from 'vitest';
import { LATER_EXTRA, loadedTogether } from './loadedTogether';

type Info = { importedIds?: string[]; dynamicallyImportedIds?: string[]; size?: number };
/** Page and Other are lazy pages. The page opens Panel later. `owned` files already have a chunk. A file without a size is a large one. */
const run = (graph: Record<string, Info>, owned: string[] = []) => {
  const groups = loadedTogether({
    entries: ['/index.ts'],
    ids: Object.keys(graph),
    info: (id) => ({ importedIds: [], dynamicallyImportedIds: [], ...graph[id] }),
    owned: (id) => owned.includes(id),
    started: (id) => id === '/index.ts',
    screen: (id) => !id.startsWith('/data/'),
    size: (id) => graph[id].size ?? LATER_EXTRA + 1,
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

  it('joins a file whose own import other pages load, and leaves that import where it is', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/c.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Other.ts': { importedIds: ['/wide.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts', '/c.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': {}, '/b.ts': {}, '/c.ts': { importedIds: ['/wide.ts'] }, '/wide.ts': {},
    })).toEqual([['/a.ts', '/b.ts', '/c.ts']]);
  });

  it('leaves out a file that imports a style sheet', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/a.ts': { importedIds: ['/look.css'] }, '/b.ts': {}, '/look.css': {},
    })).toEqual([]);
  });

  it('never moves a lazy page or panel into a shared chunk, nor a helper out of its chunk', () => {
    // The bundler keeps `/a.ts` with the panel, because the same files load both.
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/c.ts', '/Panel.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts', '/Third.ts'] },
      '/Panel.ts': { importedIds: ['/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/Third.ts': { importedIds: ['/c.ts'] },
      '/a.ts': {}, '/b.ts': {}, '/c.ts': {},
    })).toEqual([['/b.ts', '/c.ts']]);
  });

  it('joins a data file that a page imports and another file opens lazily', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/data/a.ts', '/b.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
      '/Panel.ts': { dynamicallyImportedIds: ['/data/a.ts'] },
      '/Second.ts': { importedIds: ['/b.ts'] },
      '/data/a.ts': {}, '/b.ts': {},
    })).toEqual([['/b.ts', '/data/a.ts']]);
  });
});

describe('files the same pages open with', () => {
  /** Page opens with both files. The panel opens from Other too, which has neither, and uses only `/a.ts`. */
  const graph = (size: number): Record<string, Info> => ({
    ...start,
    '/Page.ts': { importedIds: ['/a.ts', '/b.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts'] },
    '/Other.ts': { dynamicallyImportedIds: ['/Panel.ts'] },
    '/Panel.ts': { importedIds: ['/a.ts'] },
    '/Second.ts': { importedIds: ['/b.ts'] },
    '/a.ts': { size: 100 }, '/b.ts': { size },
  });

  it('joins them when a panel elsewhere takes on only a little more code', () => {
    expect(run(graph(LATER_EXTRA))).toEqual([['/a.ts', '/b.ts']]);
  });

  it('keeps them apart when that panel would take on more than the limit', () => {
    expect(run(graph(LATER_EXTRA + 1))).toEqual([]);
  });

  it('counts what the other file imports as well, when that panel has not loaded it', () => {
    const wide = { ...graph(100), '/b.ts': { importedIds: ['/wide.ts'], size: 100 }, '/wide.ts': { size: LATER_EXTRA } };
    expect(run(wide)).toEqual([]);
    // Every way to open the panel has loaded the import by then, so it costs nothing.
    expect(run({ ...wide, '/Other.ts': { importedIds: ['/wide.ts'], dynamicallyImportedIds: ['/Panel.ts'] } })).toEqual([['/a.ts', '/b.ts']]);
  });

  it('counts the extra code over every file joined, not file by file', () => {
    const half = LATER_EXTRA / 2 + 1;
    expect(run({
      ...graph(half),
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts', '/c.ts'], dynamicallyImportedIds: ['/Panel.ts', '/Second.ts', '/Third.ts'] },
      '/Third.ts': { importedIds: ['/c.ts'] }, '/c.ts': { size: half },
    })).toEqual([['/b.ts', '/c.ts']]);
  });

  it('never makes two chunks that import each other', () => {
    // The two small files would join first, with the large file that one needs and the other serves left between them.
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts'], dynamicallyImportedIds: ['/Second.ts'] },
      '/Second.ts': { importedIds: ['/a.ts'] },
      '/Other.ts': { dynamicallyImportedIds: ['/Panel.ts', '/Third.ts'] },
      '/Panel.ts': { importedIds: ['/b.ts'] },
      '/Third.ts': { importedIds: ['/between.ts'] },
      '/a.ts': { importedIds: ['/between.ts'], size: 100 }, '/between.ts': { importedIds: ['/b.ts'], size: LATER_EXTRA + 1 }, '/b.ts': { size: 100 },
    })).toEqual([['/a.ts', '/between.ts']]);
  });

  it('never joins files when one page would open with a file it does not use', () => {
    expect(run({
      ...start,
      '/Page.ts': { importedIds: ['/a.ts', '/b.ts'] },
      '/Other.ts': { importedIds: ['/a.ts'], dynamicallyImportedIds: ['/Panel.ts'] },
      '/Panel.ts': { importedIds: ['/b.ts'] },
      '/a.ts': { size: 1 }, '/b.ts': { size: 1 },
    })).toEqual([]);
  });
});
