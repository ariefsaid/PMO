import { describe, it, expect } from 'vitest';
import { codeSplittingGroups, sharedChunkFor, vendorChunkFor } from './vendorChunk';

describe('shared route modules', () => {
  it('groups common interface pieces without grouping a route, repository, or node_modules lookalike', () => {
    expect(sharedChunkFor('/repo/pmo-portal/src/components/blocks/Tabs.tsx')).toBe('app-shared-core');
    expect(sharedChunkFor('/repo/pmo-portal/src/components/templates/table/RowMenu.tsx')).toBe('app-shared-table');
    expect(sharedChunkFor('/repo/pmo-portal/src/lib/lookupRecovery.ts')).toBe('app-shared');
    expect(sharedChunkFor('/repo/pmo-portal/src/hooks/useProjects.ts')).toBe('app-shared-core');
    expect(sharedChunkFor('/repo/pmo-portal/pages/Procurement.tsx')).toBeUndefined();
    expect(sharedChunkFor('/repo/pmo-portal/src/lib/repositories/projects.ts')).toBeUndefined();
    expect(sharedChunkFor('/repo/node_modules/src/components/blocks/Tabs.tsx')).toBeUndefined();
    expect(sharedChunkFor('C:\\repo\\pmo-portal\\src\\components\\blocks\\Tabs.tsx')).toBe('app-shared-core');
    const group = codeSplittingGroups()[4]; // after vendor, entry, startup and routes (#3617)
    expect(typeof group?.name).toBe('function');
    if (typeof group?.name === 'function') expect(group.name('/repo/pmo-portal/src/hooks/useProjects.ts')).toBe('app-shared-core');
  });
});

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
