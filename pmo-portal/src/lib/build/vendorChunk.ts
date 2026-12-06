/**
 * Chunk assignment for rolldown's `output.codeSplitting.groups` (the Vite 8 replacement for
 * `manualChunks`).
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
 *
 * TWO groups, deliberately:
 * 1. the vendor families below (long-lived browser cache);
 * 2. one merged `app-shared` chunk for application modules imported by more than one chunk (#3428).
 *
 * #3428: a cold open used to fetch ~226 separate JS files; the renderer pays loader, module-map and
 * compile work per FILE at 2x CPU, which pushed the page's first read past its 5 s check. Merging
 * shared app modules cut the build from 758 JS files to 232 and the failing journeys went 18/18
 * green on the test box. `maxSize` must NOT be added to `app-shared`: splitting it broke sign-in
 * (arm K in docs/private/build-1215/overnight-1129/cpu-3428-pages-cause.md).
 */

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

/** The one merged application-code chunk (#3428). */
export const APP_SHARED_CHUNK = 'app-shared';

/**
 * How many chunks must import an application module before it joins `app-shared`
 * (`minShareCount`). Chosen by measurement — see the table in the #3428 fix report;
 * `codeSplittingGroups` takes it as an argument so the arms stay testable.
 */
export const APP_SHARED_MIN_SHARE = 2;

/** Application code only — vendor groups are matched first, by `vendorChunkFor`. */
export const APP_SHARED_TEST = /[\\/](src|pages|components)[\\/]/;

/**
 * The `output.codeSplitting.groups` for the production build (Vite 8 / rolldown).
 * No `maxSize` on `app-shared`: arm K in the #3428 report split it and broke sign-in.
 */
export function codeSplittingGroups(minShareCount: number = APP_SHARED_MIN_SHARE) {
  return [
    { name: (id: string) => vendorChunkFor(id) ?? null },
    { name: APP_SHARED_CHUNK, test: APP_SHARED_TEST, minShareCount },
  ];
}
