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
/**
 * #3757: the share of lazy pages that reaches each module. The common chunk above leaves out every module that imports a large part,
 * so each redesigned screen part put more tiny files on every page: a median of 46 per first open, 185 on a project's contract tab.
 * Three more shared chunks take what it leaves (codeSplittingGroups). On a phone at 4x CPU and Fast 4G (26 Dec, four rounds) Home
 * showed its content 0.4 s sooner and a contract tab 0.2 s sooner. Sharing still more (from 2 pages in 100) loaded 46 kB more and gained nothing.
 */
export const pageGroup = new Map<string, 'app-read' | 'app-lib' | 'app-ui' | 'app-more'>();
export const PAGE_READ_SHARE = +(process.env.X_READ ?? 0.45);
export const PAGE_UI_SHARE = +(process.env.X_UI ?? 0.25);
export const PAGE_LIB_SHARE = +(process.env.X_LIB ?? 0.1);
export const PAGE_MORE_SHARE = +(process.env.X_MORE ?? 0.05);
const UI_MODULE = /\/node_modules\/(@base-ui|@floating-ui)\/|\/src\/components\//;
/** Largest module source, in bytes, that may join the common chunk. */
export const PAGE_COMMON_MAX_MODULE_BYTES = 8000;

/** #3617: what the first-paint hint modules import, less those modules. One chunk keeps the hint light and saves pages several tiny files. */
export const firstPaintDataModules = new Set<string>();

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
export function startupGraph({ keepLight = [], sharedReads = () => [] }: { keepLight?: readonly string[]; sharedReads?: (share: number) => readonly string[] } = {}): Plugin {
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
      // One module brings its imports along, so each chunk takes only modules that need nothing of the heavier kinds: data needs
      // no screen part, a screen part needs no table or form. Otherwise a small data file loads the whole table chunk.
      pageGroup.clear();
      const heavy = (id: string) => { const chunk = sharedChunkFor(id); return chunk === 'app-shared-table' || (process.env.X_FORM === '1' && chunk === 'app-shared') || id.includes('/node_modules/recharts/'); };
      const needs = new Map<string, { ui: boolean; heavy: boolean }>();
      const needsOf = (id: string) => {
        let found = needs.get(id);
        if (!found) { const all = [...staticClosure(id, info, loaded)]; needs.set(id, found = { ui: all.some((dep) => UI_MODULE.test(dep)), heavy: all.some(heavy) }); }
        return found;
      };
      for (const file of sharedReads(PAGE_READ_SHARE)) {
        const root = find(file);
        for (const id of staticClosure(root, info, loaded)) { if (process.env.X_WHY && needsOf(id).ui) console.log('READ-UI', file, id.split('/pmo-portal/')[1], (info(id)?.importedIds ?? []).filter((d) => UI_MODULE.test(d)).map((d) => d.split('/').pop()).join()); if (!id.includes('/node_modules/') && !needsOf(id).ui && !sharedChunkFor(id) && !firstPaintDataModules.has(id) && !keepLight.some((f) => id.endsWith('/' + f))) pageGroup.set(id, 'app-read'); }
      }
      for (const [id, count] of reach) {
        if (pageGroup.has(id) || sharedChunkFor(id) || pageCommonModules.has(id) || firstPaintDataModules.has(id) || keepLight.some((file) => id.endsWith('/' + file))) continue;
        const share = count / pages.length;
        const { ui, heavy: big } = needsOf(id);
        const own = !id.includes('/node_modules/');
        if (!ui && !big && own && share >= PAGE_LIB_SHARE) pageGroup.set(id, 'app-lib');
        else if (ui && !big && share >= PAGE_UI_SHARE) pageGroup.set(id, 'app-ui');
        else if (own && share >= PAGE_MORE_SHARE && (process.env.X_MOREHEAVY === '1' || !big)) pageGroup.set(id, 'app-more');
      }
    },
  };
}
