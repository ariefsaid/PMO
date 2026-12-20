/**
 * #3617 A1 (F4b): code the first screen does not run stays out of the startup files. The startup files are the
 * entry (static closure of index.tsx) and `app-startup` (static closure of startupApp.tsx). Each module below
 * loads with the route table or on use instead. The failure names the startup module that imports it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, resolveSpec, staticImports } from './importGraph.testkit';

const importerOf = (entries: string[]) => {
  const parent = new Map<string, string>();
  const queue = entries.map((entry) => `${ROOT}/${entry}`);
  for (const f of queue) parent.set(f, '');
  for (let f = queue.shift(); f; f = queue.shift()) {
    for (const spec of staticImports(f)) {
      const r = resolveSpec(f, spec);
      if (r && !parent.has(r)) { parent.set(r, f); queue.push(r); }
    }
  }
  return parent;
};

const MOVED = [
  'routePreload.ts', // the route table: about 110 page stubs
  'appRoutes.tsx',
  'pages/project-detail/lazyProjectChunks.ts',
  'pages/admin/panels/index.ts',
  'src/lib/agent/runtime/pmoNativeRuntime.ts', // the assistant runtime
  'src/lib/agent/runtime/transport.ts',
  'src/lib/routeData.ts', // route data preloaders
  'src/components/shell/routeMatch.ts', // breadcrumb and agent route matching
  'src/components/blocks/Icon/iconPaths.tsx', // every icon path; the frame keeps its own few
  'src/lib/repositories/admin.ts', // operator console writes
];

describe('#3617 startup files exclude code the first screen does not run', () => {
  const parents = importerOf(['index.tsx', 'startupApp.tsx']);
  it.each(MOVED)('%s is not in the startup closure', (file) => {
    const chain: string[] = [];
    for (let f = parents.get(`${ROOT}/${file}`); f; f = parents.get(f)) chain.push(f.slice(ROOT.length + 1));
    expect(parents.has(`${ROOT}/${file}`) ? chain.join(' <- ') : null, file).toBeNull();
  });

  it('the shell operator check loads without the operator console writes in admin.ts', () => {
    expect(readFileSync(join(ROOT, 'src/lib/repositories/index.ts'), 'utf8')).toMatch(/operator: lazyRepository\(\(\) => import\('\.\/operator'\)/);
    expect(staticImports(join(ROOT, 'src/lib/repositories/operator.ts'))).not.toContain('./admin');
  });
});
