import type { Plugin } from 'vite';

/**
 * #3428: every module the routed app (startupApp.tsx) imports STATICALLY. Every route downloads that set
 * on a cold open (startupPreload.ts puts it in index.html), so merging it into one chunk costs no bytes
 * on any route and turns ~135 loader/module-map/compile units into one. Filled at buildEnd, before
 * rolldown applies the `codeSplitting` groups; empty in tests and in dev.
 */
export const startupModules = new Set<string>();
/**
 * #3617: the route table (appRoutes.tsx) and what it imports statically, less the startup set. Every signed-in page
 * loads it beside the startup code, so one chunk replaces about 18 small ones.
 */
export const routeTableModules = new Set<string>();

export const isStartupModule = (id: string): boolean => startupModules.has(id);
export const isRouteTableModule = (id: string): boolean => routeTableModules.has(id);

const staticClosure = (root: string | undefined, info: (id: string) => { importedIds: readonly string[] } | null, skip: (id: string) => boolean) => {
  const seen = new Set<string>();
  const queue = root ? [root] : [];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (seen.has(id) || skip(id)) continue;
    seen.add(id);
    // importedIds = static imports only; a dynamic import() is a lazy route and stays out.
    queue.push(...(info(id)?.importedIds ?? []));
  }
  return seen;
};

export function startupGraph(): Plugin {
  return {
    name: 'startup-graph',
    apply: 'build',
    buildEnd() {
      const ids = [...this.getModuleIds()];
      const find = (file: string) => ids.find((id) => id.replaceAll('\\', '/').endsWith(file));
      const info = (id: string) => this.getModuleInfo(id);
      startupModules.clear();
      routeTableModules.clear();
      for (const id of staticClosure(find('/startupApp.tsx'), info, () => false)) startupModules.add(id);
      const outside = (id: string) => startupModules.has(id) || id.includes('/node_modules/');
      for (const id of staticClosure(find('/appRoutes.tsx'), info, outside)) routeTableModules.add(id);
    },
  };
}
