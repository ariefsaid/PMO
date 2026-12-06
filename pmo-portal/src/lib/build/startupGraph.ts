import type { Plugin } from 'vite';

/**
 * #3428: every module the routed app (startupApp.tsx) imports STATICALLY. Every route downloads that set
 * on a cold open (startupPreload.ts puts it in index.html), so merging it into one chunk costs no bytes
 * on any route and turns ~135 loader/module-map/compile units into one. Filled at buildEnd, before
 * rolldown applies the `codeSplitting` groups; empty in tests and in dev.
 */
export const startupModules = new Set<string>();

export const isStartupModule = (id: string): boolean => startupModules.has(id);

export function startupGraph(): Plugin {
  return {
    name: 'startup-graph',
    apply: 'build',
    buildEnd() {
      startupModules.clear();
      const root = [...this.getModuleIds()].find((id) => id.replaceAll('\\', '/').endsWith('/startupApp.tsx'));
      const queue = root ? [root] : [];
      for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
        if (startupModules.has(id)) continue;
        startupModules.add(id);
        // importedIds = static imports only; a dynamic import() is a lazy route and stays out.
        queue.push(...(this.getModuleInfo(id)?.importedIds ?? []));
      }
    },
  };
}
