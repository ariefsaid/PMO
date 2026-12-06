import { describe, it, expect } from 'vitest';
import { APP_SHARED_CHUNK, APP_SHARED_MIN_SHARE, APP_SHARED_TEST, codeSplittingGroups, vendorChunkFor } from './vendorChunk';

/**
 * The regression this suite exists for: the previous inline predicate matched the literal
 * `'react-router-dom'`, but the router's code lives in `node_modules/react-router/`. The router
 * therefore fell OUT of `vendor-react` for the whole v7 era with every test green, because the
 * predicate had no testable seam. Assert on real rollup-shaped module ids.
 */
describe('vendorChunkFor', () => {
  it('puts the ROUTER CORE in vendor-react — the id is node_modules/react-router/, never react-router-dom', () => {
    expect(vendorChunkFor('/repo/pmo-portal/node_modules/react-router/dist/index.mjs')).toBe('vendor-react');
    expect(vendorChunkFor('/repo/pmo-portal/node_modules/react-router/dist/dom.mjs')).toBe('vendor-react');
  });

  it('puts react + react-dom + scheduler in vendor-react', () => {
    expect(vendorChunkFor('/repo/node_modules/react/index.js')).toBe('vendor-react');
    expect(vendorChunkFor('/repo/node_modules/react-dom/client.js')).toBe('vendor-react');
    expect(vendorChunkFor('/repo/node_modules/scheduler/index.js')).toBe('vendor-react');
  });

  it('keeps react-only shared shims OUT of vendor-recharts — otherwise every page preloads the chart bundle', () => {
    // Rolldown parks an unassigned module shared by recharts and app code inside recharts' chunk,
    // so the entry statically imports ~350 kB of charts on every route (incl. /login).
    expect(vendorChunkFor('/repo/node_modules/use-sync-external-store/shim/index.js')).toBe('vendor-react');
    expect(vendorChunkFor('/repo/node_modules/clsx/dist/clsx.mjs')).toBe('vendor-react'); // src/lib/cn.ts
  });

  it('maps the other vendor families', () => {
    expect(vendorChunkFor('/repo/node_modules/@tanstack/react-query/build/index.js')).toBe('vendor-query');
    expect(vendorChunkFor('/repo/node_modules/@supabase/supabase-js/dist/main/index.js')).toBe('vendor-supabase');
    expect(vendorChunkFor('/repo/node_modules/recharts/es6/index.js')).toBe('vendor-recharts');
  });

  it('does NOT let a substring-alike package hijack a chunk', () => {
    // The whole point of exact package matching: these must not become vendor-react.
    expect(vendorChunkFor('/repo/node_modules/react-markdown/index.js')).toBeUndefined();
    expect(vendorChunkFor('/repo/node_modules/react-router-devtools/index.js')).toBeUndefined();
    expect(vendorChunkFor('/repo/node_modules/@react-router/dev/index.js')).toBeUndefined();
  });

  it('never assigns APPLICATION code to a vendor chunk', () => {
    expect(vendorChunkFor('/repo/pmo-portal/src/lib/react-helpers.ts')).toBeUndefined();
    expect(vendorChunkFor('/repo/pmo-portal/App.tsx')).toBeUndefined();
    // A src path that merely contains the word does not qualify.
    expect(vendorChunkFor('/repo/pmo-portal/src/react-router-shim.ts')).toBeUndefined();
  });

  it('resolves NESTED installs by the last node_modules segment', () => {
    expect(vendorChunkFor('/repo/node_modules/some-pkg/node_modules/react-router/dist/index.mjs')).toBe(
      'vendor-react',
    );
  });

  it('handles windows-style separators', () => {
    expect(vendorChunkFor('C:\\repo\\node_modules\\react-router\\dist\\index.mjs')).toBe('vendor-react');
  });
});

/**
 * #3428 — the build must not split application code into hundreds of per-module files again.
 * A cold open loads every chunk it touches, and at 2x CPU the renderer paid 2–3 s of per-FILE
 * loader/module-map/compile work. ONE merged `app-shared` chunk (no maxSize — splitting it broke
 * sign-in) fixed the journeys: 0 red of 18, 758 JS files down to 232.
 */
describe('codeSplittingGroups', () => {
  const groups = codeSplittingGroups();

  it('keeps the vendor families as their own long-cache chunks', () => {
    const vendor = groups[0].name as (id: string) => string | null;
    expect(vendor('/repo/node_modules/react-router/dist/index.mjs')).toBe('vendor-react');
    expect(vendor('/repo/node_modules/@tanstack/react-query/build/index.js')).toBe('vendor-query');
    expect(vendor('/repo/node_modules/@supabase/supabase-js/dist/main/index.js')).toBe('vendor-supabase');
    expect(vendor('/repo/node_modules/recharts/es6/index.js')).toBe('vendor-recharts');
    // App code falls through to the app-shared group.
    expect(vendor('/repo/pmo-portal/pages/Companies.tsx')).toBeNull();
  });

  it('merges application modules shared by 2 chunks into one app-shared chunk, with NO size cap', () => {
    const shared = groups[1];
    expect(shared.name).toBe(APP_SHARED_CHUNK);
    expect(shared.minShareCount).toBe(APP_SHARED_MIN_SHARE);
    // maxSize is the arm that broke sign-in — it must never come back.
    expect(shared).not.toHaveProperty('maxSize');
  });

  it('matches src/, pages/ and components/ on either path separator', () => {
    for (const id of [
      '/repo/pmo-portal/src/lib/db/companies.ts',
      '/repo/pmo-portal/pages/Companies.tsx',
      '/repo/pmo-portal/components/shell/Rail.tsx',
      'C:\\repo\\pmo-portal\\pages\\Companies.tsx',
    ]) {
      expect(APP_SHARED_TEST.test(id), id).toBe(true);
    }
    for (const id of ['/repo/pmo-portal/App.tsx', '/repo/pmo-portal/index.tsx', '/repo/pmo-portal/routePreload.ts']) {
      expect(APP_SHARED_TEST.test(id), id).toBe(false);
    }
  });

  it('exposes the arms as an argument, so the chosen share is a measurement, not a guess', () => {
    expect((codeSplittingGroups(5)[1] as { minShareCount: number }).minShareCount).toBe(5);
  });
});
