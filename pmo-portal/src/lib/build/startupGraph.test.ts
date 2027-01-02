import { describe, expect, it } from 'vitest';
import { firstPaintDataModules, isRouteTableModule, isStartupModule, PAGE_GROUPS, pageGroup, routeTableModules, startupGraph, startupModules, togetherChunk } from './startupGraph';
import { codeSplittingGroups } from './vendorChunk';

type Info = { importedIds: string[]; dynamicallyImportedIds?: string[]; isEntry?: boolean };
const run = (graph: Record<string, Info>, keepLight: string[] = [], sharedReads: string[] = []) => {
  const hook = startupGraph({ keepLight, sharedReads: () => sharedReads }).buildEnd as unknown as (this: unknown) => void;
  hook.call({ getModuleIds: () => Object.keys(graph), getModuleInfo: (id: string) => graph[id] });
};

describe('#3428 startup graph', () => {
  it('collects startupApp and its static imports, never a dynamic one', () => {
    run({
      '/app/startupApp.tsx': { importedIds: ['/app/shell.tsx'] },
      '/app/shell.tsx': { importedIds: ['/app/shell.tsx', '/app/util.ts'] }, // a cycle must end
      '/app/util.ts': { importedIds: [] },
      '/app/pages/Lazy.tsx': { importedIds: ['/app/util.ts'] }, // reached only by import(): not listed as imported
    });
    expect([...startupModules].sort()).toEqual(['/app/shell.tsx', '/app/startupApp.tsx', '/app/util.ts']);
    expect(isStartupModule('/app/pages/Lazy.tsx')).toBe(false);
  });

  it('takes a small shared helper along, but not one that needs code outside the startup file', () => {
    run({
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/src/lib/personLabel.ts': { importedIds: [] },
      '/app/src/lib/ui/listCount.ts': { importedIds: ['/app/src/heavy.ts'] },
      '/app/src/heavy.ts': { importedIds: [] },
    });
    expect([...startupModules].sort()).toEqual(['/app/src/lib/personLabel.ts', '/app/startupApp.tsx']);
  });

  it('is empty when the build has no startupApp', () => {
    run({ '/app/other.ts': { importedIds: [] } });
    expect(startupModules.size).toBe(0);
  });

  it('puts vendors first, then the entry, then the startup graph (first match wins)', () => {
    const [vendor, entry, startup] = codeSplittingGroups();
    expect((vendor.name as (id: string) => string | null)('/x/node_modules/react/index.js')).toBe('vendor-react');
    expect(entry).toMatchObject({ name: 'app-entry', tags: ['$initial'] });
    expect(startup.name).toBe('app-startup');
    run({ '/app/startupApp.tsx': { importedIds: [] } });
    expect(startup.test?.('/app/startupApp.tsx')).toBe(true);
  });

  it('#3617 groups the route table graph apart from the startup graph and the packages', () => {
    run({
      '/app/startupApp.tsx': { importedIds: ['/app/App.tsx'] },
      '/app/App.tsx': { importedIds: [] }, // reaches appRoutes only by import()
      '/app/appRoutes.tsx': { importedIds: ['/app/App.tsx', '/app/routePreload.ts', '/x/node_modules/react/index.js'] },
      '/app/routePreload.ts': { importedIds: [] },
      '/x/node_modules/react/index.js': { importedIds: [] },
    });
    expect([...routeTableModules].sort()).toEqual(['/app/appRoutes.tsx', '/app/routePreload.ts']);
    expect(isRouteTableModule('/app/App.tsx')).toBe(false);
    const routes = codeSplittingGroups()[3];
    expect(routes.name).toBe('app-routes');
    expect(routes.test?.('/app/routePreload.ts')).toBe(true);
  });

  it('#3617 gives the leftover files a page always loads together one chunk, after every other group', () => {
    const graph: Record<string, Info> = {
      '/app/index.tsx': { importedIds: [], dynamicallyImportedIds: ['/app/startupApp.tsx', '/app/Page.tsx'], isEntry: true },
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/Page.tsx': { importedIds: ['/app/first.ts', '/app/other.ts', '/app/look.css'], dynamicallyImportedIds: ['/app/Panel.tsx', '/app/Second.tsx'] },
      '/app/Panel.tsx': { importedIds: ['/app/first.ts', '/app/look.css'] },
      '/app/Second.tsx': { importedIds: ['/app/other.ts'] },
      '/app/first.ts': { importedIds: ['/app/startupApp.tsx'] },
      '/app/other.ts': { importedIds: [] },
      '/app/look.css': { importedIds: [] },
    };
    run(Object.fromEntries(Object.entries(graph).map(([file, info]) => [file, { dynamicallyImportedIds: [], ...info }])));
    expect(Object.fromEntries(togetherChunk)).toEqual({ '/app/first.ts': 'first', '/app/other.ts': 'first' });
    const last = codeSplittingGroups().at(-1)!;
    expect((last.name as (file: string) => string | null)('/app/other.ts')).toBe('first');
    expect((last.name as (file: string) => string | null)('/app/look.css')).toBeNull();
    expect(last).toMatchObject({ includeDependenciesRecursively: false }); // or it would take in files that other pages load
  });

  /** Twenty pages; `uses` says how many of them import each module. */
  const pages = (uses: Record<string, number>, rest: Record<string, Info>): Record<string, Info> => {
    const ids = ['/app/pages/ExecutiveDashboard.tsx', ...Array.from({ length: 19 }, (_, n) => `/app/pages/P${n}.tsx`)];
    return {
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/appRoutes.tsx': { importedIds: ['/app/routePreload.ts'] },
      '/app/routePreload.ts': { importedIds: [], dynamicallyImportedIds: ids },
      // The last pages import first, so Home imports a module only when all 20 do.
      ...Object.fromEntries(ids.map((id, n) => [id, { importedIds: Object.keys(uses).filter((module) => n >= 20 - uses[module]) }])),
      ...rest,
    };
  };

  it('#3757 shares what several pages reach, by the heaviest kind it needs, and leaves a page its own parts', () => {
    const table = '/x/node_modules/@tanstack/react-table/build/lib/index.mjs';
    const files = {
      '/app/src/components/Everywhere.tsx': [], '/app/src/components/Part.tsx': ['/app/src/lib/words.ts'], '/app/src/components/Grid.tsx': [table],
      '/app/src/components/Rare.tsx': [], '/app/src/lib/words.ts': [], '/app/src/lib/rare.ts': [], '/app/src/lib/columns.ts': ['/app/src/components/Part.tsx'],
      '/app/src/components/Chart.tsx': ['/x/node_modules/recharts/es6/index.js'], '/x/node_modules/@base-ui/react/dialog.mjs': [],
    };
    const uses = {
      '/app/src/components/Everywhere.tsx': 20, '/app/src/components/Part.tsx': 5, '/app/src/components/Grid.tsx': 5, '/app/src/components/Rare.tsx': 1,
      '/app/src/lib/rare.ts': 1, '/app/src/lib/columns.ts': 5, '/app/src/components/Chart.tsx': 5, '/x/node_modules/@base-ui/react/dialog.mjs': 5,
    };
    run(pages(uses, {
      ...Object.fromEntries(Object.entries(files).map(([id, importedIds]) => [id, { importedIds }])),
      [table]: { importedIds: [] }, '/x/node_modules/recharts/es6/index.js': { importedIds: [] },
    }));
    expect(Object.fromEntries(pageGroup)).toEqual({
      '/app/src/components/Everywhere.tsx': 'app-ui-home',
      '/app/src/components/Part.tsx': 'app-ui',
      '/app/src/lib/words.ts': 'app-lib', // a helper stays loadable without the screen part that uses it
      '/app/src/lib/columns.ts': 'app-ui', // it needs a screen part, so app-lib would load every part with it
      '/app/src/components/Grid.tsx': 'app-table',
      [table]: 'app-table',
      '/x/node_modules/@base-ui/react/dialog.mjs': 'app-ui',
    });
  });

  it('#3757 puts the data files most pages can read through in one light chunk, and never one that needs a screen part', () => {
    const orders = '/app/src/lib/repositories/orders.ts', heavy = '/app/src/lib/repositories/heavy.ts', dates = '/app/src/lib/dates.ts';
    run(pages({}, {
      [orders]: { importedIds: [dates] }, [dates]: { importedIds: [] },
      [heavy]: { importedIds: ['/app/src/components/Part.tsx'] }, '/app/src/components/Part.tsx': { importedIds: [] },
    }), [], ['src/lib/repositories/orders.ts', 'src/lib/repositories/heavy.ts']);
    expect(Object.fromEntries(pageGroup)).toEqual({ [orders]: 'app-read', [dates]: 'app-read' });
  });

  it('#3617 keeps the first-paint hint modules and their imports out of the page groups', () => {
    const projects = '/app/src/lib/repositories/projects.ts';
    run(pages({ [projects]: 20, '/app/other.ts': 20 }, {
      [projects]: { importedIds: ['/app/searchWords.ts'] }, '/app/searchWords.ts': { importedIds: [] }, '/app/other.ts': { importedIds: [] },
    }), ['src/lib/repositories/projects.ts'], ['src/lib/repositories/projects.ts']);
    expect(Object.fromEntries(pageGroup)).toEqual({ '/app/other.ts': 'app-lib' });
    expect([...firstPaintDataModules]).toEqual(['/app/searchWords.ts']); // its own small chunk; the hint file stays apart
  });

  it('#3757 lists the lighter groups first, because a group also takes the imports no earlier group claimed', () => {
    // The last group names each chunk itself (#3617).
    expect(codeSplittingGroups().map((group) => group.name).slice(4)).toEqual([...PAGE_GROUPS, 'app-data', expect.any(Function)]);
    expect(PAGE_GROUPS).toEqual(['app-read', 'app-lib', 'app-ui-home', 'app-ui', 'app-table']);
  });
});
