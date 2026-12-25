import { describe, expect, it } from 'vitest';
import { firstPaintDataModules, isPageCommonModule, isPageLibModule, isRouteTableModule, isStartupModule, PAGE_COMMON_MAX_MODULE_BYTES, PAGE_COMMON_SHARE, pageCommonModules, routeTableModules, startupGraph, startupModules } from './startupGraph';
import { codeSplittingGroups } from './vendorChunk';

type Info = { importedIds: string[]; dynamicallyImportedIds?: string[]; code?: string };
const run = (graph: Record<string, Info>, keepLight: string[] = []) => {
  const hook = startupGraph({ keepLight }).buildEnd as unknown as (this: unknown) => void;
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

  it('#3617 groups small modules that half of the pages reach, and only when their imports are already loaded', () => {
    const small = 'x'.repeat(100);
    const table = '/app/src/components/templates/table/DataTable.tsx'; // the app-shared-table group
    run({
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/appRoutes.tsx': { importedIds: ['/app/routePreload.ts'] },
      '/app/routePreload.ts': { importedIds: [], dynamicallyImportedIds: ['/app/pages/A.tsx', '/app/pages/B.tsx', '/app/pages/C.tsx', '/app/pages/D.tsx', '/app/pages/E.tsx'] },
      '/app/pages/A.tsx': { importedIds: ['/app/tiny.ts', '/app/big.ts', '/app/needsBig.ts', '/app/nearTable.ts', '/app/rare.ts', '/app/twoOfFive.ts'] },
      '/app/pages/B.tsx': { importedIds: ['/app/tiny.ts', '/app/big.ts', '/app/needsBig.ts', '/app/nearTable.ts', '/app/twoOfFive.ts'] },
      '/app/pages/C.tsx': { importedIds: ['/app/tiny.ts'] },
      '/app/pages/D.tsx': { importedIds: [] },
      '/app/pages/E.tsx': { importedIds: [] },
      '/app/tiny.ts': { importedIds: ['/x/node_modules/react/index.js'], code: small }, // 3 of 5 pages, imports a vendor: grouped
      '/app/big.ts': { importedIds: [], code: 'x'.repeat(PAGE_COMMON_MAX_MODULE_BYTES + 1) }, // too large
      '/app/needsBig.ts': { importedIds: ['/app/big.ts'], code: small }, // would drag big.ts along
      '/app/nearTable.ts': { importedIds: [table], code: small }, // would drag the table chunk to every page
      [table]: { importedIds: [], code: small },
      '/app/rare.ts': { importedIds: [], code: small }, // 1 of 5 pages
      '/app/twoOfFive.ts': { importedIds: [], code: small }, // 40%: over the quarter share, grouped (0.5 left it in a file of its own)
      '/x/node_modules/react/index.js': { importedIds: [] },
    });
    expect([...pageCommonModules].sort()).toEqual(['/app/tiny.ts', '/app/twoOfFive.ts']);
    expect(isPageCommonModule('/app/rare.ts')).toBe(false);
    expect(PAGE_COMMON_SHARE).toBe(0.25);
  });

  it('#3617 keeps the first-paint hint modules and their imports out of the common chunk', () => {
    const small = 'x'.repeat(100);
    run({
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/appRoutes.tsx': { importedIds: ['/app/routePreload.ts'] },
      '/app/routePreload.ts': { importedIds: [], dynamicallyImportedIds: ['/app/pages/A.tsx', '/app/pages/B.tsx'] },
      '/app/pages/A.tsx': { importedIds: ['/app/src/lib/repositories/projects.ts', '/app/other.ts'] },
      '/app/pages/B.tsx': { importedIds: ['/app/src/lib/repositories/projects.ts', '/app/other.ts'] },
      '/app/src/lib/repositories/projects.ts': { importedIds: ['/app/searchWords.ts'], code: small },
      '/app/searchWords.ts': { importedIds: [], code: small },
      '/app/other.ts': { importedIds: [], code: small },
    }, ['src/lib/repositories/projects.ts']);
    expect([...pageCommonModules]).toEqual(['/app/other.ts']);
    expect([...firstPaintDataModules]).toEqual(['/app/searchWords.ts']); // its own small chunk; the hint file stays apart
    expect(codeSplittingGroups().map((group) => group.name).slice(-5)).toEqual(['app-data', 'app-common', 'app-ui', 'app-lib', 'app-more']);
  });

  it('#3757 shares what a part of the pages reaches, by kind, and leaves a page its own parts', () => {
    const page = (n: number) => `/app/pages/P${n}.tsx`;
    const part = '/app/src/components/Part.tsx', lib = '/app/src/lib/db/orders.ts', few = '/app/src/components/Few.tsx', own = '/app/src/lib/own.ts', pack = '/x/node_modules/other/index.js';
    const base = '/x/node_modules/@base-ui/react/dialog.mjs';
    const uses = (n: number) => [...(n < 5 ? [part, base, pack] : []), ...(n < 2 ? [lib] : []), ...(n < 1 ? [few] : [])];
    const pages = Array.from({ length: 20 }, (_, n) => page(n));
    run({
      '/app/startupApp.tsx': { importedIds: [] },
      '/app/appRoutes.tsx': { importedIds: ['/app/routePreload.ts'] },
      '/app/routePreload.ts': { importedIds: [], dynamicallyImportedIds: [...pages, '/app/pages/Last.tsx'].slice(0, 20) },
      ...Object.fromEntries(pages.map((id, n) => [id, { importedIds: [...uses(n), ...(n === 19 ? [own] : [])] }])),
      ...Object.fromEntries([part, lib, few, own, pack, base].map((id) => [id, { importedIds: [], code: 'x'.repeat(PAGE_COMMON_MAX_MODULE_BYTES + 1) }])),
    });
    const chunkOf = (id: string) => codeSplittingGroups().slice(-3).find((group) => (group as { test: (id: string) => boolean }).test(id))?.name;
    expect([part, base, lib, few, pack].map(chunkOf)).toEqual(['app-ui', 'app-ui', 'app-lib', 'app-more', undefined]);
    expect(isPageLibModule(own)).toBe(false);
  });
});
