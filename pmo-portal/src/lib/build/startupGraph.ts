import type { Plugin } from 'vite';
import { sharedChunkFor, vendorChunkFor } from './vendorChunk';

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

/**
 * #3617 (F1): small modules that many pages reach statically. Left to the default split, each lands in its own tiny
 * chunk per set of pages, so a first open fetched about 30 files per page. One chunk of them costs a page that does
 * not use one only a few kilobytes.
 */
export const pageCommonModules = new Set<string>();
/** The share of lazy pages that must reach a module. Fewer files beat fewer bytes on a slow phone: 0.25 gave a median of 20.5 files per page for 46 KB more script; 0.08 gave 17.5 for 220 KB more (20 Dec). 0.5 (22 Dec) added files and showed no gain, so it went back. */
export const PAGE_COMMON_SHARE = 0.25;
/** Largest module source, in bytes, that may join the common chunk. */
export const PAGE_COMMON_MAX_MODULE_BYTES = 8000;

/** #3617: what the first-paint hint modules import, less those modules. One chunk keeps the hint light and saves pages several tiny files. */
export const firstPaintDataModules = new Set<string>();

export const pageReach = new Map<string, number>();
export const pageSize = new Map<string, number>();
export const reachSize = (id: string): number => pageSize.get(id) ?? 0;
export const reachShare = (id: string): number => pageReach.get(id) ?? 0;
export const isStartupModule = (id: string): boolean => startupModules.has(id);
export const isFirstPaintDataModule = (id: string): boolean => firstPaintDataModules.has(id);
export const isRouteTableModule = (id: string): boolean => routeTableModules.has(id);
export const isPageCommonModule = (id: string): boolean => pageCommonModules.has(id);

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

/** `keepLight`: source files whose static graph must stay out of the common chunk, such as the first-paint hint modules. */
export function startupGraph({ keepLight = [] }: { keepLight?: readonly string[] } = {}): Plugin {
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
      pageCommonModules.clear();
      const preload = find('/routePreload.ts');
      const pages = preload ? [...(info(preload)?.dynamicallyImportedIds ?? [])] : [];
      const reach = new Map<string, number>();
      const loaded = (id: string) => startupModules.has(id) || routeTableModules.has(id);
      // The always-loaded vendor chunks; the chart package loads only with chart pages.
      const vendorLike = (id: string) => { const chunk = vendorChunkFor(id); return !!chunk && chunk !== 'vendor-recharts'; };
      for (const page of pages) for (const id of staticClosure(page, info, loaded)) if (id !== page) reach.set(id, (reach.get(id) ?? 0) + 1);
      pageReach.clear(); for (const [id, n] of reach) { pageReach.set(id, n / pages.length); pageSize.set(id, info(id)?.code?.length ?? 0); }
      // The table and form chunks bring their own imports along; a common module must not need one of those.
      const tableOrForm = new Set(ids.filter((id) => { const chunk = sharedChunkFor(id); return chunk && chunk !== 'app-shared-core'; })
        .flatMap((id) => [...staticClosure(id, info, loaded)]));
      // A first-paint hint downloads these modules' files in index.html; joining the common chunk would make it fetch that too.
      firstPaintDataModules.clear();
      for (const file of keepLight) {
        const root = find('/' + file);
        for (const id of staticClosure(root, info, loaded)) {
          tableOrForm.add(id);
          if (id !== root && !id.includes('/node_modules/')) firstPaintDataModules.add(id);
        }
      }
      for (const file of keepLight) { const root = find('/' + file); if (root) firstPaintDataModules.delete(root); }
      for (const [id, count] of reach) {
        if (tableOrForm.has(id)) continue;
        const bytes = info(id)?.code?.length ?? Infinity;
        if (count >= pages.length * PAGE_COMMON_SHARE && bytes <= PAGE_COMMON_MAX_MODULE_BYTES && !sharedChunkFor(id)) pageCommonModules.add(id);
      }
      // Rolldown brings a captured module's imports along, so keep only modules whose imports are loaded or captured too.
      for (let changed = true; changed;) {
        changed = false;
        for (const id of pageCommonModules) {
          if ((info(id)?.importedIds ?? []).every((dep) => loaded(dep) || pageCommonModules.has(dep) || vendorLike(dep) || sharedChunkFor(dep) === 'app-shared-core')) continue;
          pageCommonModules.delete(id);
          changed = true;
        }
      }
    },
  };
}
