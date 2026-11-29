// 3060: the accounting-system connection (and the ledger basis) are read once per org, whichever screen asks first.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';

const h = vi.hoisted(() => ({ getConnection: vi.fn(), getOrgReadsErpLedger: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-a' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { odoo: { getConnection: h.getConnection }, revenue: { getOrgReadsErpLedger: h.getOrgReadsErpLedger } } }));

import { useOdooConnection } from './useOdoo';
import { useOdooLedgerMode } from './useOdooLedger';

afterEach(() => { cleanup(); vi.clearAllMocks(); });
const mk = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}><ImpersonationProvider realRole={'Finance' as never}>{children}</ImpersonationProvider></QueryClientProvider>
  );
  return { client, wrapper };
};

it('the ledger mode and every other Odoo screen share one connection read', async () => {
  h.getConnection.mockResolvedValue({ status: 'active', activated: true });
  h.getOrgReadsErpLedger.mockResolvedValue(true);
  const { client, wrapper } = mk();
  const both = renderHook(() => ({ mode: useOdooLedgerMode(), link: useOdooConnection(true, { poll: false }) }), { wrapper });
  await waitFor(() => expect(both.result.current.mode.onLedger).toBe(true));
  expect(both.result.current.link.data?.status).toBe('active');
  expect(h.getConnection).toHaveBeenCalledTimes(1);
  expect(h.getOrgReadsErpLedger).toHaveBeenCalledTimes(1);
  expect(client.getQueryCache().getAll().map((q) => q.queryKey).filter((k) => k.includes('tier'))).toHaveLength(0);
});

it('a connection already cached by another screen is reused with no new read', async () => {
  const { client, wrapper } = mk();
  client.setQueryData(['odoo', 'connection', 'org-a'], { status: 'disconnected', activated: false });
  const mode = renderHook(() => useOdooLedgerMode(), { wrapper });
  await waitFor(() => expect(mode.result.current.pending).toBe(false));
  expect(mode.result.current.odoo).toBe(false);
  expect(h.getConnection).not.toHaveBeenCalled();
});

it('the ledger basis is the same cache entry the committed-spend read uses', async () => {
  h.getConnection.mockResolvedValue({ status: 'active', activated: true });
  h.getOrgReadsErpLedger.mockResolvedValue(false);
  const { client, wrapper } = mk();
  renderHook(() => useOdooLedgerMode(), { wrapper });
  await waitFor(() => expect(client.getQueryData(['org-reads-erp-ledger', 'org-a'])).toBe(false));
});

it('a screen that only needs to know whether Odoo is connected starts no poll; the connection card keeps its own', () => {
  const { client, wrapper } = mk();
  h.getConnection.mockResolvedValue({ status: 'active', activated: true });
  const quiet = renderHook(() => useOdooConnection(true, { poll: false }), { wrapper });
  const opts = () => client.getQueryCache().find({ queryKey: ['odoo', 'connection', 'org-a'] })!.observers.map((o) => o.options.refetchInterval);
  expect(opts()).toEqual([false]);
  const card = renderHook(() => useOdooConnection(), { wrapper });
  expect(opts().filter((i) => typeof i === 'function')).toHaveLength(1);
  quiet.unmount(); card.unmount();
});
