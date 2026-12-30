import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RouteRepositoryGraph, transformRouteImports, routeRepositoryPreload } from './routeRepositoryPreload';

const roots: string[] = [];
function fixture() {
  const root = mkdtempSync(path.join(tmpdir(), 'route-repositories-'));
  roots.push(root);
  const put = (file: string, code: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), code);
  };
  put('src/lib/repositories/index.ts', "export const repositories = { alpha: lazy(() => import('./alpha')), beta: lazy(() => import('./beta')) };");
  put('src/lib/repositories/alpha.ts', 'export const alpha = {};');
  put('src/lib/repositories/beta.ts', 'export const beta = {};');
  put('App.tsx', "import './shell'; export const open = () => import('./pages/Own'); export const other = () => import('./pages/Other');");
  put('shell.ts', "import { repositories } from './src/lib/repositories'; repositories.alpha.read();");
  put('pages/Own.tsx', "import './part'; import type { Other } from './Other'; export default {};");
  put('pages/part.ts', "import { repositories as api } from '../src/lib/repositories'; api.alpha.read();");
  put('pages/Other.tsx', "import { repositories } from '../src/lib/repositories'; repositories.beta.read();");
  return { root, put, graph: new RouteRepositoryGraph(root) };
}
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });

describe('route-owned repository loading', () => {
  it.each(['Startup.tsx', 'routePreload.ts'])('keeps %s code-only so cold /projects does not wait for shell repository downloads', async (entry) => {
    const { root, put, graph } = fixture();
    put('pages/Projects.tsx', "import './part'; export default {};");
    put('startupApp.tsx', "import './App'; export default {};");
    const target = entry === 'Startup.tsx' ? './startupApp' : './pages/Projects';
    const source = `const open = () => import(${JSON.stringify(target)});`;
    const transformed = transformRouteImports(source, path.join(root, entry), graph) ?? source;
    const load = vi.fn(async (_file: string) => ({ default: 'Projects first content' }));
    const open = new Function('load', transformed.replaceAll('import(', 'load(') + '; return open;')(load) as () => Promise<object>;
    await expect(open()).resolves.toEqual({ default: 'Projects first content' });
    expect(load.mock.calls.map((call) => call[0])).toEqual([target]);
  });

  it('does not expand the entry import of the route preloader into unrelated repositories', () => {
    const { root, put, graph } = fixture();
    put('routePreload.ts', "import './pages/Other'; export const preloadForPath = () => {};");
    const source = "void import('./routePreload').then(({ preloadForPath }) => preloadForPath());";
    expect(transformRouteImports(source, path.join(root, 'index.tsx'), graph)).toBeNull();
  });

  it('loads the route table without waiting for unrelated repositories but still warms a page import in App', async () => {
    const { root, put, graph } = fixture();
    put('appRoutes.tsx', "import './App'; import './pages/Other';");
    const source = "const table = () => import('./appRoutes'); const page = () => import('./pages/Own');";
    const transformed = transformRouteImports(source, path.join(root, 'App.tsx'), graph) ?? source;
    const load = vi.fn(async (file: string) => file);
    const { table, page } = new Function('load', transformed.replaceAll('import(', 'load(') + '; return { table, page };')(load);
    await expect(table()).resolves.toBe('./appRoutes');
    expect(load.mock.calls.flat()).toEqual(['./appRoutes']);
    load.mockClear();
    await expect(page()).resolves.toBe('./pages/Own');
    expect(load.mock.calls.flat()).toEqual(['./pages/Own', '/src/lib/repositories/alpha.ts']);
  });

  it('warms only the budget reader before the budget tab, leaving secondary repositories lazy', () => {
    const { root, put, graph } = fixture();
    put('src/lib/repositories/index.ts', "export const repositories = { budget: lazy(() => import('./budget')), alpha: lazy(() => import('./alpha')) };");
    put('src/lib/repositories/budget.ts', 'export const budget = {};');
    put('pages/project-detail/tabs/BudgetTab.tsx', "import { repositories } from '../../../src/lib/repositories'; repositories.budget.read(); repositories.alpha.read(); export default {};");
    const source = "export const open = () => import('./tabs/BudgetTab');";
    const transformed = transformRouteImports(source, path.join(root, 'pages/project-detail/lazyProjectChunks.ts'), graph)!;
    expect(transformed).toContain('/src/lib/repositories/budget.ts');
    expect(transformed).not.toContain('/src/lib/repositories/alpha.ts');
  });

  it('does not make the overview chunk wait for every repository used by its later panels', () => {
    const { root, put, graph } = fixture();
    put('pages/project-detail/OverviewContent.tsx', "import { repositories } from '../../src/lib/repositories'; repositories.alpha.read(); export default {};");
    const source = "export const open = () => import('./OverviewContent');";
    expect(transformRouteImports(source, path.join(root, 'pages/project-detail/lazyProjectChunks.ts'), graph)).toBeNull();
  });

  it.each(['pageFirstReads', 'listFirstReads'])('does not make one page wait for the repositories that %s holds for every other page (#3757)', (file) => {
    const { root, put, graph } = fixture();
    put(`src/lib/routeQueries/${file}.ts`, "import { repositories } from '../repositories'; export const start = () => [repositories.alpha.read, repositories.beta.read];");
    const source = `export const open = () => import('./routeQueries/${file}');`;
    expect(transformRouteImports(source, path.join(root, 'src/lib/earlyPrimaryRead.ts'), graph)).toBeNull();
  });

  describe('a domain made of several modules (#2993)', () => {
    const composed = () => {
      const made = fixture();
      made.put('src/lib/repositories/index.ts', "export const repositories = { alpha: lazy(() => import('./alpha')), money: { ...lazy(() => import('./plan'), { readPlan: true }), ...lazy(() => import('./board'), { readBoard: true, readLinks: true }) } };");
      made.put('src/lib/repositories/plan.ts', 'export const plan = {};');
      made.put('src/lib/repositories/board.ts', 'export const board = {};');
      const modules = () => made.graph.modulesFor(path.join(made.root, 'pages/Own.tsx'));
      return { ...made, modules };
    };
    const seam = "import { repositories } from '../src/lib/repositories'; ";

    it('warms only the module that holds the method the page calls', () => {
      const { put, modules } = composed();
      put('pages/Own.tsx', seam + 'repositories.money.readLinks();');
      expect(modules()).toEqual(['/src/lib/repositories/board.ts']);
    });

    it('warms every module when the page passes the whole domain on', () => {
      const { put, modules } = composed();
      put('pages/Own.tsx', seam + 'export const money = repositories.money;');
      expect(modules()).toEqual(['/src/lib/repositories/board.ts', '/src/lib/repositories/plan.ts']);
    });

    it('counts only the hooks a page takes from a file that holds hooks for several modules', () => {
      const { put, modules, graph } = composed();
      put('pages/hooks.ts', seam + 'const read = () => repositories.money.readPlan(); export function usePlan() { return read(); } export const useLinks = () => repositories.money.readLinks();');
      put('pages/Own.tsx', "import { useLinks } from './hooks'; useLinks();");
      expect(modules()).toEqual(['/src/lib/repositories/board.ts']);
      put('pages/Own.tsx', "import { usePlan } from './hooks'; usePlan();");
      graph.clear();
      expect(modules()).toEqual(['/src/lib/repositories/plan.ts']);
    });

    it('rejects a method that no module of the domain holds', () => {
      const { put, modules } = composed();
      put('pages/Own.tsx', seam + 'repositories.money.missing();');
      expect(modules).toThrow('No implementation module for repository money.missing');
    });
  });

  it('includes runtime static descendants and the shell, excluding type-only and other-route lazy imports', () => {
    const { root, graph } = fixture();
    expect(graph.modulesFor(path.join(root, 'pages/Own.tsx'), true)).toEqual(['/src/lib/repositories/alpha.ts']);
    expect(graph.modulesFor(path.join(root, 'pages/Other.tsx'), true)).toEqual(['/src/lib/repositories/alpha.ts', '/src/lib/repositories/beta.ts']);
  });

  it('follows only selected runtime exports through shared barrels', () => {
    const { root, graph, put } = fixture();
    put('shared/ui.ts', "export { Own } from './Own'; export { Other } from './Other';");
    put('shared/Own.ts', "import { repositories } from '../src/lib/repositories'; export const Own = () => repositories.alpha.read();");
    put('shared/Other.ts', "import { repositories } from '../src/lib/repositories'; export const Other = () => repositories.beta.read();");
    put('pages/Own.tsx', "import { Own } from '../shared/ui'; export default Own;");
    expect(graph.modulesFor(path.join(root, 'pages/Own.tsx'), true)).toEqual(['/src/lib/repositories/alpha.ts']);
  });

  /** Opens the transformed route with a download that the test settles by hand. */
  function openByHand(from = 'App.tsx') {
    const { root, graph } = fixture();
    const transformed = transformRouteImports("const open = () => import('./pages/Own');", path.join(root, from), graph)!;
    const downloads = new Map<string, { resolve: (value: object) => void; reject: (error: Error) => void }>();
    const load = vi.fn((file: string) => new Promise<object>((resolve, reject) => { downloads.set(file, { resolve, reject }); }));
    const open = new Function('load', transformed.replaceAll('import(', 'load(') + '; return open;')(load) as () => Promise<object>;
    return { open, load, page: () => downloads.get('./pages/Own')!, data: () => downloads.get('/src/lib/repositories/alpha.ts')! };
  }

  it('starts the route and its own repository modules together and returns the route while a repository file is still on its way (#3289)', async () => {
    const { open, load, page, data } = openByHand();
    const pending = open();
    expect(load.mock.calls.map(([file]) => file)).toEqual(['./pages/Own', '/src/lib/repositories/alpha.ts']);
    const own = { default: 'Own route' };
    page().resolve(own);
    await expect(pending).resolves.toBe(own);
    data().resolve({});
  });

  it.each([['App.tsx', false], ['pageParts.tsx', true]])('returns the route when a repository file of %s fails, leaves no unhandled rejection, and notes it for the reload message: %s (#3289)', async (from, noted) => {
    const { open, page, data } = openByHand(from);
    const missed = new Set<string>();
    vi.stubGlobal('__pmoMissedPageFiles', missed);
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    const pending = open();
    data().reject(new Error('Failed to fetch dynamically imported module'));
    const own = { default: 'Own route' };
    page().resolve(own);
    await expect(pending).resolves.toBe(own);
    await new Promise((resolve) => setTimeout(resolve, 0));
    process.off('unhandledRejection', unhandled);
    vi.unstubAllGlobals();
    expect(unhandled).not.toHaveBeenCalled();
    expect([...missed]).toEqual(noted ? ['Failed to fetch dynamically imported module'] : []);
  });

  it('still rejects when the route file itself fails (#3289)', async () => {
    const { open, page, data } = openByHand();
    const pending = open();
    data().resolve({});
    page().reject(new Error('Failed to fetch dynamically imported module: Own'));
    await expect(pending).rejects.toThrow('dynamically imported module: Own');
  });

  it('also prepares an owned nested section, without adding shell dependencies to unrelated utility imports', () => {
    const { root, graph, put } = fixture();
    put('pages/Own.tsx', "import { repositories } from '../src/lib/repositories'; repositories.beta.read();");
    const source = "export const section = () => import('./Own');";
    const code = transformRouteImports(source, path.join(root, 'pages/Section.tsx'), graph)!;
    expect(code).toContain("import(\"/src/lib/repositories/beta.ts\")");
    expect(code).not.toContain('alpha.ts');
    expect(transformRouteImports("const x = import('./missing');", path.join(root, 'pages/Own.tsx'), graph)).toBeNull();
  });
  it('honors the project config and refreshes cached dependencies on a watched source edit', () => {
    const { root, put } = fixture();
    put('tsconfig.json', JSON.stringify({ compilerOptions: { moduleResolution: 'bundler', paths: { '@/*': ['./*'] } } }));
    const plugin = routeRepositoryPreload(root);
    const apply = plugin.apply as (config: object, environment: { mode: string }) => boolean;
    expect(apply({}, { mode: 'test' })).toBe(false);
    expect(apply({}, { mode: 'production' })).toBe(true);
    const transform = plugin.transform as (code: string, id: string) => { code: string } | null;
    const source = "const open = () => import('./pages/Own');";
    expect(transform(source, path.join(root, 'App.tsx'))?.code).not.toContain('beta.ts');
    put('pages/part.ts', "import { repositories as api } from '@/src/lib/repositories'; api['beta'].read();");
    (plugin.watchChange as () => void)();
    expect(transform(source, path.join(root, 'App.tsx'))?.code).toContain('beta.ts');
    expect(transform(source, '/outside/App.tsx')).toBeNull();
    expect(transform('body {}', path.join(root, 'style.css'))).toBeNull();
    expect(transform(source, path.join(root, 'node_modules/example/index.ts'))).toBeNull();
    expect(transform(source, path.join(root, 'src/lib/repositories/index.ts'))).toBeNull();
  });

  it('rejects an unresolvable repository domain rather than leaving another query-time waterfall', () => {
    const { root, graph, put } = fixture();
    put('pages/Own.tsx', "import { repositories } from '../src/lib/repositories'; repositories.missing.read();");
    expect(() => graph.modulesFor(path.join(root, 'pages/Own.tsx'))).toThrow('No implementation module');
    graph.clear();
    put('pages/Own.tsx', "import { repositories } from '../src/lib/repositories'; const key = 'alpha'; repositories[key].read();");
    expect(() => graph.modulesFor(path.join(root, 'pages/Own.tsx'))).toThrow('Name the repository domain');
  });

});
