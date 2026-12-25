/**
 * Chunk assignment for rolldown's `output.codeSplitting.groups` (the Vite 8 replacement for `manualChunks`).
 *
 * Extracted from `vite.config.ts` so it can be UNIT TESTED. It previously lived as an inline
 * closure in the config with no testable seam, and that cost us: the react rule matched the literal
 * `'react-router-dom'`, but the router's actual code has always lived in `node_modules/react-router/`
 * — `react-router-dom` was only a re-export shim. So the router core silently fell OUT of the
 * long-cache `vendor-react` chunk for the whole v7 era, and every test stayed green because nothing
 * asserted on chunking. A rename must never be able to un-chunk a vendor bundle unnoticed again.
 *
 * Matching is anchored to a `node_modules/` path segment: an un-anchored `id.includes('react')`
 * also swallows application files (`src/lib/react-helpers.ts`) and future sibling packages
 * (`react-router-devtools`, `@react-router/*`).
 */

import { isFirstPaintDataModule, isPageCommonModule, isRouteTableModule, isStartupModule, reachShare, reachSize } from './startupGraph';

/** Chunk names are stable — they become long-lived browser cache keys. */
export type VendorChunk =
  | 'vendor-react'
  | 'vendor-query'
  | 'vendor-supabase'
  | 'vendor-recharts';

/** Ordered: first match wins. Each entry lists the npm package names that belong to that chunk. */
const CHUNK_PACKAGES: ReadonlyArray<readonly [VendorChunk, readonly string[]]> = [
  // React core + router — changes rarely; long-lived browser cache.
  // `react-router` covers v8 (where `react-router-dom` no longer exists).
  // `use-sync-external-store` + `clsx` are shared by recharts AND app code; left unassigned, rolldown
  // parks them in vendor-recharts and the entry then preloads the whole chart bundle on every route.
  ['vendor-react', ['react', 'react-dom', 'react-router', 'scheduler', 'use-sync-external-store', 'clsx']],
  ['vendor-query', ['@tanstack/react-query']],
  ['vendor-supabase', ['@supabase/supabase-js', '@supabase/postgrest-js', '@supabase/auth-js']],
  ['vendor-recharts', ['recharts']],
];

/**
 * Returns the vendor chunk for a module id, or `undefined` to leave it to the default splitter.
 * Only `node_modules` ids are ever assigned — application code must not land in a vendor chunk.
 */
export function vendorChunkFor(id: string): VendorChunk | undefined {
  const normalized = id.replaceAll('\\', '/');
  const lastNodeModules = normalized.lastIndexOf('node_modules/');
  if (lastNodeModules === -1) return undefined;

  // The package specifier is what follows the LAST `node_modules/` (handles nested installs).
  const after = normalized.slice(lastNodeModules + 'node_modules/'.length);
  const segments = after.split('/');
  const pkg = segments[0]?.startsWith('@') ? `${segments[0]}/${segments[1]}` : segments[0];
  if (!pkg) return undefined;

  for (const [chunk, packages] of CHUNK_PACKAGES) {
    // Exact package-name match — NOT a substring, so `react-router-devtools` never masquerades
    // as `react-router`, and `react-markdown` never lands in `vendor-react`.
    if (packages.includes(pkg)) return chunk;
  }
  return undefined;
}

// Shared route modules, grouped by the route families that really import them (#3526). Measured by the static
// import closure of every lazy page: one chunk for all of them put about 98 kB gzip on Home that Home never used.
// Keep each list narrow: grouping every shared descendant can pull whole other routes in, and a module may sit
// in a chunk only if no module of an EARLIER-loading family needs a chunk that family does not already load.
const SHARED_CORE_MODULES = [ // Home and every other family
  'src/components/blocks/ViewToggle.tsx',
  'src/components/blocks/Tabs.tsx',
  'src/components/blocks/form/Frame.tsx',
  'src/components/shadcn/input.tsx',
  'src/hooks/procurementQueryKeys.ts',
  'src/hooks/recordFolderState.ts',
  'src/hooks/useCompanies.ts',
  'src/hooks/useProjects.ts',
  'src/hooks/useStartRecordFolder.ts',
  'src/hooks/useTasks.ts',
  'src/lib/projectManagerDefault.mjs',
  'src/lib/status/statusVariants.ts',
  'src/lib/ui/tabIds.ts',
  'src/components/blocks/HelpPopover.tsx',
  'src/components/blocks/StatusPill.tsx',
  'src/components/blocks/tone.ts',
  'src/components/reui/badge.tsx',
  'src/components/shadcn/tabs.tsx',
  'src/components/templates/PageHeader.tsx',
  'src/hooks/useOrgCurrency.ts',
  'src/hooks/useProjectBudgetPositions.ts',
  'src/lib/dashboardConstants.ts',
  'src/lib/format.ts', // too large for the common chunk; left out, it keeps every small module that formats out of that chunk too
  'src/lib/status/statusMap.ts',
] as const;
const SHARED_TABLE_MODULES = [ // list screens only: no detail, form or Home route loads them
  'src/components/shadcn/dropdown-menu.tsx',
  'src/components/shadcn/native-select.tsx',
  'src/components/templates/table/DataTable.tsx',
  'src/components/templates/table/RowMenu.tsx',
] as const;
const SHARED_FORM_MODULES = [ // forms, lists and the project record; never Home
  'src/components/blocks/Checkbox.tsx',
  'src/components/blocks/form/FormActions.tsx',
  'src/components/blocks/form/FormBar.tsx',
  'src/components/blocks/form/FormFooter.tsx',
  'src/components/blocks/form/useEntityForm.ts',
  'src/lib/classifyMutationError.ts',
  'src/lib/lookupRecovery.ts',
  'src/lib/stockFormat.ts',
] as const;
export type SharedChunk = 'app-shared-core' | 'app-shared-table' | 'app-shared';
const SHARED_CHUNKS: ReadonlyArray<readonly [SharedChunk, readonly string[]]> = [
  ['app-shared-core', SHARED_CORE_MODULES],
  ['app-shared-table', SHARED_TABLE_MODULES],
  ['app-shared', SHARED_FORM_MODULES],
];

export function sharedChunkFor(id: string): SharedChunk | undefined {
  const normalized = id.replaceAll('\\', '/');
  if (normalized.includes('/node_modules/')) return undefined;
  for (const [chunk, files] of SHARED_CHUNKS) if (files.some((file) => normalized.endsWith('/' + file))) return chunk;
  return undefined;
}

/**
 * The production build's `output.codeSplitting.groups` (#3428). A cold open used to fetch 135 files for
 * the app's own startup graph (226 on /finance), and the renderer pays loader, module-map and compile
 * work per FILE, at 2x CPU 2-3 s that pushed the page's first read past its 5 s check. Groups, in order
 * (the first match wins):
 * 1. vendor families (long-lived browser cache);
 * 2. `app-entry`: what the entry statically imports; evaluated eagerly anyway;
 * 3. `app-startup`: the rest of startupApp's static graph. Kept apart from the entry so the entry still
 *    evaluates before the app does (the login page paints without running the routed app).
 * 4. `app-routes` (#3617): the route table, its preloaders and route matching, loaded beside the startup code;
 * 5. narrow shared-route chunks; route entry modules remain separate;
 * 6. `app-data` and `app-common` (#3617): the first-paint hint's imports, and small modules a quarter of the pages reach.
 * Do not add `maxSize` (it broke sign-in); changes to the shared set need byte and route measurements.
 */
export function codeSplittingGroups() {
  return [
    { name: (id: string) => vendorChunkFor(id) ?? null },
    { name: 'app-entry', tags: ['$initial' as const] },
    { name: 'app-startup', test: isStartupModule, reachShare, reachSize },
    { name: 'app-routes', test: isRouteTableModule },
    { name: (id: string) => sharedChunkFor(id) ?? null },
    { name: 'app-data', test: isFirstPaintDataModule },
    { name: 'app-common', test: isPageCommonModule },
    ...(process.env.X_UI ? [{ name: 'app-ui', test: (id: string) => reachShare(id) >= Number(process.env.X_UI) && /@base-ui|floating-ui|src\/components\//.test(id) }] : []),
    ...(process.env.X_LIB ? [{ name: 'app-lib', test: (id: string) => reachShare(id) >= Number(process.env.X_LIB) && !/@base-ui|floating-ui|src\/components\/|recharts/.test(id) && !/node_modules/.test(id) }] : []),
    ...(process.env.X_MORE ? [{ name: 'app-more', test: (id: string) => reachShare(id) >= Number(process.env.X_MORE) && !/recharts|node_modules/.test(id) && reachSize(id) <= Number(process.env.X_MAX ?? 1e9) }] : []),
  ];
}
