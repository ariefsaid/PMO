import type { Plugin } from 'vite';
import { loadedTogether } from './loadedTogether';

/**
 * #3428: every module the routed app (startupApp.tsx) imports STATICALLY. Every route downloads that set
 * on a cold open (startupPreload.ts puts it in index.html), so merging it into one chunk costs no bytes
 * on any route and turns ~135 loader/module-map/compile units into one. Filled at buildEnd, before
 * rolldown applies the `codeSplitting` groups; empty in tests and in dev.
 */
export const startupModules = new Set<string>();
/** Small helpers that many screens share. Each one would be a file of its own, which costs a page more than its few bytes here. */
export const SMALL_SHARED = [
  '/src/components/shell/firstContentState.ts', '/src/components/blocks/ActionButton/buttonClasses.ts', '/src/components/blocks/form/focusFirstInvalid.ts',
  '/src/lib/personLabel.ts', '/src/lib/assignablePeople.ts', '/src/lib/ui/rowActionName.ts', '/src/lib/ui/listCount.ts', '/pages/my-work/listSearch.ts',
  '/src/lib/moneyCents.ts', '/src/lib/ui/lateTextRows.ts', '/pages/stock/receivingStatus.ts', '/src/lib/staleRefusal.ts',
  '/pages/siteReports/checkpointTime.ts', '/src/components/admin/SectionName.tsx', '/src/lib/journals/journalRange.ts',
  '/pages/stock/transferStatus.ts', '/src/components/tasks/recordPaths.ts', '/src/hooks/useDebouncedUrlFilters.ts',
  '/src/lib/projects/projectHealth.ts', '/src/lib/reports/leftToBillNoValueNote.ts', '/src/lib/supplyRiskLabels.ts',
  '/src/components/dashboard/HomeSection.tsx', '/src/lib/settleLimited.ts', '/src/lib/crmOwnership.ts', '/src/components/blocks/GroupLabel.tsx',
  '/src/components/blocks/useListStateCopy.ts', '/src/components/blocks/Marked.tsx', '/src/components/admin/SwitchState.tsx',
  '/src/hooks/useOpenParam.ts', '/src/components/blocks/SectionHeader.tsx', '/pages/work-order-detail/materialSections.ts',
  '/src/lib/ui/metaLine.tsx', '/pages/work-order-detail/planApproval.ts', '/src/lib/billingStages.ts', '/src/components/blocks/LateText.tsx', '/src/lib/ui/readStateModel.ts',
  '/pages/equipment/equipmentWeek.ts', '/src/components/dashboard/restructure/currencyOrder.ts', '/src/lib/tasks/taskPriorityLabel.ts', '/src/lib/moveItem.ts',
  '/src/lib/ui/recordMenuOpener.ts',
  '/src/lib/formDraft/useFormDraft.ts', '/src/components/kanban/dropTarget.ts', '/src/components/kanban/DropLine.tsx',
  // The hooks of purchases and payment requests serve five pages. The two files before them are what they need.
  '/src/lib/adapterSeam/pendingPush.ts', '/src/hooks/procurementQueryKeys.ts', '/src/hooks/useProcurementRecords.ts',
  '/src/lib/paymentRequests/contract.ts', '/src/hooks/useProcurementGates.ts', '/pages/payment-requests/purchaseRequests.ts',
  '/pages/payment-requests/useMayRequestPayment.ts', '/pages/payment-requests/slots/RequestPaymentAction.tsx', '/pages/payment-requests/slots/ExportPeriod.tsx', '/pages/payment-requests/imports/ReferenceImport.tsx',
];
/**
 * #3617: the route table (appRoutes.tsx) and what it imports statically, less the startup set. Every signed-in page
 * loads it beside the startup code, so one chunk replaces about 18 small ones.
 */
export const routeTableModules = new Set<string>();

/**
 * #3757: which shared chunk a page module belongs to, worked out from the import graph on every build. Each redesigned screen part
 * used to add tiny files to every page: a median of 46 per first open, 185 on a project's contract tab. The kinds, lightest first:
 * `app-read` data access most pages can read through, `app-lib` helpers, `app-ui-home` screen parts Home needs, `app-ui` other screen
 * parts, `app-table` whatever needs the table library. A chunk needs only lighter ones. Charts stay with the pages that draw them.
 */
export const PAGE_GROUPS = ['app-read', 'app-lib', 'app-ui-home', 'app-ui', 'app-table'] as const;
export const pageGroup = new Map<string, (typeof PAGE_GROUPS)[number]>();
export const PAGE_READ_SHARE = 0.45;
export const PAGE_LIB_SHARE = 0.1;
export const PAGE_UI_SHARE = 0.12;
const TABLE_MODULE = /\/node_modules\/@tanstack\/(react-)?table/;
const UI_MODULE = /\/node_modules\/(@base-ui|@floating-ui)\/|\/src\/components\//;
/** #3617: what the first-paint hint modules import, less those modules. One chunk keeps the hint light and saves pages several tiny files. */
export const firstPaintDataModules = new Set<string>();
/** #3617: the modules left over that a page always loads together, by chunk name (loadedTogether.ts). */
export const togetherChunk = new Map<string, string>();

export const isStartupModule = (id: string): boolean => startupModules.has(id);
export const isFirstPaintDataModule = (id: string): boolean => firstPaintDataModules.has(id);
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

/** `keepLight`: first-paint hint modules; they and their imports stay out of the page groups. `sharedReads`: data files that a share of the pages can read through. `inVendorChunk`: packages with a chunk of their own. */
export function startupGraph({ keepLight = [], sharedReads = () => [], inVendorChunk = () => false }: { keepLight?: readonly string[]; sharedReads?: (share: number) => readonly string[]; inVendorChunk?: (id: string) => boolean } = {}): Plugin {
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
      // Only a helper that brings nothing new along joins the startup file.
      for (const id of SMALL_SHARED.map(find)) {
        if (id && startupModules.size > 0 && [...(info(id)?.importedIds ?? [])].every((dep) => startupModules.has(dep) || dep.includes('/node_modules/'))) startupModules.add(id);
      }
      const outside = (id: string) => startupModules.has(id) || id.includes('/node_modules/');
      for (const id of staticClosure(find('/appRoutes.tsx'), info, outside)) routeTableModules.add(id);
      const preload = find('/routePreload.ts');
      const pages = preload ? [...(info(preload)?.dynamicallyImportedIds ?? [])] : [];
      const reach = new Map<string, number>();
      const loaded = (id: string) => startupModules.has(id) || routeTableModules.has(id);
      for (const page of pages) for (const id of staticClosure(page, info, loaded)) if (id !== page) reach.set(id, (reach.get(id) ?? 0) + 1);
      // A first-paint hint downloads these modules' files in index.html; joining a shared chunk would make it fetch that too.
      firstPaintDataModules.clear();
      const hinted = new Set(keepLight.map((file) => find('/' + file)));
      for (const root of hinted) for (const id of staticClosure(root, info, loaded)) if (!hinted.has(id) && !id.includes('/node_modules/')) firstPaintDataModules.add(id);
      // One module brings its imports along, so each chunk takes only modules that need nothing of the heavier kinds: data needs
      // no screen part, a screen part needs no table or form. Otherwise a small data file loads the whole table chunk.
      pageGroup.clear();
      const taken = (id: string) => pageGroup.has(id) || firstPaintDataModules.has(id) || hinted.has(id);
      const needs = new Map<string, { ui: boolean; table: boolean; charts: boolean }>();
      const needsOf = (id: string) => {
        let found = needs.get(id);
        if (!found) {
          const all = [...staticClosure(id, info, loaded)];
          found = { ui: all.some((dep) => UI_MODULE.test(dep)), table: all.some((dep) => TABLE_MODULE.test(dep)), charts: all.some((dep) => dep.includes('/node_modules/recharts/')) };
          needs.set(id, found);
        }
        return found;
      };
      for (const file of sharedReads(PAGE_READ_SHARE)) {
        const root = find(file);
        for (const id of staticClosure(root, info, loaded)) if (!id.includes('/node_modules/') && !needsOf(id).ui && !taken(id)) pageGroup.set(id, 'app-read');
      }
      // Home opens most often, so the screen parts it needs are a chunk of their own.
      const roleHomes = find('/dashboard/roleHomes.ts');
      const homes = [find('/pages/ExecutiveDashboard.tsx'), ...(roleHomes ? info(roleHomes)?.dynamicallyImportedIds ?? [] : [])];
      const home = new Set(homes.flatMap((id) => [...staticClosure(id, info, loaded)]));
      for (const [id, count] of reach) {
        if (taken(id)) continue;
        const share = count / pages.length;
        const { ui, table, charts } = needsOf(id);
        if (charts) continue;
        if (ui || table) { if (share >= PAGE_UI_SHARE) pageGroup.set(id, table ? 'app-table' : home.has(id) ? 'app-ui-home' : 'app-ui'); }
        else if (share >= PAGE_LIB_SHARE && !id.includes('/node_modules/')) pageGroup.set(id, 'app-lib');
      }
      togetherChunk.clear();
      const entries = ids.filter((id) => info(id)?.isEntry);
      const initial = new Set(entries.flatMap((id) => [...staticClosure(id, info, () => false)]));
      const started = (id: string) => initial.has(id) || loaded(id);
      const owned = (id: string) => started(id) || taken(id) || inVendorChunk(id) || id.startsWith('\0');
      const screen = (id: string) => !id.includes('/src/lib/');
      const size = (id: string) => info(id)?.code?.length ?? 0;
      for (const [id, name] of loadedTogether({ entries, ids, info, owned, started, screen, size })) togetherChunk.set(id, name);
    },
  };
}
