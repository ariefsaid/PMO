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

import { isStartupModule } from './startupGraph';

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

// These interface components and hooks occur in the opening Budget, Home, and Procurement graphs.
// Keep the explicit list narrow: grouping every shared descendant can pull whole other routes in.
const SHARED_ROUTE_MODULES = [
  'src/components/blocks/Checkbox.tsx',
  'src/components/blocks/HelpPopover.tsx',
  'src/components/blocks/StatusPill.tsx',
  'src/components/blocks/Tabs.tsx',
  'src/components/blocks/ViewToggle.tsx',
  'src/components/blocks/form/Frame.tsx',
  'src/components/blocks/form/FormActions.tsx',
  'src/components/blocks/form/FormFooter.tsx',
  'src/components/blocks/form/useEntityForm.ts',
  'src/components/blocks/tone.ts',
  'src/components/reui/badge.tsx',
  'src/components/shadcn/dropdown-menu.tsx',
  'src/components/shadcn/input.tsx',
  'src/components/shadcn/native-select.tsx',
  'src/components/shadcn/tabs.tsx',
  'src/components/templates/PageHeader.tsx',
  'src/components/templates/table/DataTable.tsx',
  'src/components/templates/table/RowMenu.tsx',
  'src/hooks/procurementQueryKeys.ts',
  'src/hooks/recordFolderState.ts',
  'src/hooks/useCompanies.ts',
  'src/hooks/useOrgCurrency.ts',
  'src/hooks/useProjectBudgetPositions.ts',
  'src/hooks/useProjects.ts',
  'src/hooks/useStartRecordFolder.ts',
  'src/hooks/useTasks.ts',
  'src/lib/classifyMutationError.ts',
  'src/lib/dashboardConstants.ts',
  'src/lib/lookupRecovery.ts',
  'src/lib/status/statusMap.ts',
  'src/lib/status/statusVariants.ts',
  'src/lib/stockFormat.ts',
  'src/lib/projectManagerDefault.mjs',
  'src/lib/ui/tabIds.ts',
] as const;

export function sharedChunkFor(id: string): 'app-shared' | undefined {
  const normalized = id.replaceAll('\\', '/');
  if (normalized.includes('/node_modules/')) return undefined;
  return SHARED_ROUTE_MODULES.some((file) => normalized.endsWith('/' + file)) ? 'app-shared' : undefined;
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
 * 4. a narrow shared-route chunk; route entry modules remain separate.
 * Do not add `maxSize` (it broke sign-in); changes to the shared set need byte and route measurements.
 */
export function codeSplittingGroups() {
  return [
    { name: (id: string) => vendorChunkFor(id) ?? null },
    { name: 'app-entry', tags: ['$initial' as const] },
    { name: 'app-startup', test: isStartupModule },
    { name: (id: string) => sharedChunkFor(id) ?? null },
  ];
}
