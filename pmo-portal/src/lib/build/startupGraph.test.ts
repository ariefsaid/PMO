import { describe, expect, it } from 'vitest';
import { isRouteTableModule, isStartupModule, routeTableModules, startupGraph, startupModules } from './startupGraph';
import { codeSplittingGroups } from './vendorChunk';

type Info = { importedIds: string[] };
const run = (graph: Record<string, Info>) => {
  const hook = startupGraph().buildEnd as unknown as (this: unknown) => void;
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
});
