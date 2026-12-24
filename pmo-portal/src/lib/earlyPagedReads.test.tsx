import { waitFor } from '@testing-library/react';
import { InfiniteQueryObserver, QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';

const page = vi.hoisted(() => ({ rows: [{ id: 'row-1' }], truncated: false }));
const read = vi.hoisted(() => vi.fn(async () => page));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  equipment: { listAssets: read },
  meeting: { listForContact: read },
  stock: { reports: { ledgerPage: read }, documents: { list: read }, master: {} },
} }));

import { startPageFirstReads } from './routeQueries/pageFirstReads';
import { prefetch } from './earlyPrimaryRead';

const identity = { userId: 'user-1', orgId: 'org-1', role: 'Admin' as const, profileRole: 'Admin' as const, isCurrent: () => true };

// The page's hook can create its query just before the early read starts it. The library then treats the read as paged, so an
// early read that stored a ready-made page list was wrapped a second time and the breadcrumb crashed the whole app.
it.each([
  ['/equipment', ['equipment-assets', 'org-1', 'pages'], 0],
  ['/equipment/assets/a1', ['equipment-assets', 'org-1', 'pages'], 0],
  ['/stock/ledger', ['stock-ledger', 'org-1', {}], undefined],
  ['/stock/documents', ['stock-documents', 'org-1', {}], undefined],
  ['/contacts/c1', ['contact-meetings', 'org-1', 'c1'], 0],
] as const)('%s keeps one page list whether the page or the early read comes first', async (path, queryKey, initialPageParam) => {
  for (const pageFirst of [true, false]) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(['orgFeatures', 'own', 'org-1'], { display: { stock: true, equipment: true, contacts: true, companies: true, crm: true }, states: {} });
    if (pageFirst) new InfiniteQueryObserver(client, { queryKey, queryFn: read, initialPageParam, getNextPageParam: () => undefined });
    await startPageFirstReads(client, identity, path, (query) => prefetch(client, identity, query));
    await waitFor(() => expect(client.getQueryData(queryKey)).toEqual({ pages: [page], pageParams: [initialPageParam] }));
  }
});
