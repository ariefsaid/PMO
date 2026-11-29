// 3068: saving the stock-issue cost date or switching the ledger basis refreshes what depends on it, and leaves the rest of the cache alone.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor, act, cleanup } from '@testing-library/react';
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ set: vi.fn(), switchBasis: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories/stockIssueCostSettings', () => ({ stockIssueCostSettingsRepository: { get: vi.fn(), set: h.set } }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { odooLedger: { switchBasis: h.switchBasis } } }));

import { useSetStockIssueCostSettings } from './useStockIssueCostSettings';
import { useSwitchOdooLedgerBasis } from './useOdooLedger';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const DEPENDENTS = ['stock-on-hand', 'procurements', 'project-finances', 'odoo-ledger', 'financial-statements', 'dashboard'];
const UNRELATED = ['orgFeatures', 'ownPlan', 'companies', 'contacts', 'users', 'my-tasks'];

function mounted() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 45_000 } } });
  const reads = new Map<string, ReturnType<typeof vi.fn>>();
  const unsubs: Array<() => void> = [];
  for (const root of [...DEPENDENTS, ...UNRELATED]) {
    const fn = vi.fn().mockResolvedValue(root);
    reads.set(root, fn);
    unsubs.push(new QueryObserver(client, { queryKey: [root, 'org-1'], queryFn: fn, staleTime: 45_000 }).subscribe(() => {}));
  }
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { client, reads, wrapper, unsubs };
}

async function settled(reads: Map<string, ReturnType<typeof vi.fn>>) {
  await waitFor(() => { for (const fn of reads.values()) expect(fn).toHaveBeenCalledTimes(1); });
}

it.each([
  ['the stock-issue cost date', () => useSetStockIssueCostSettings(), () => h.set.mockResolvedValue(undefined), (m: ReturnType<typeof useSetStockIssueCostSettings>) => m.mutateAsync('2026-12-01')],
  ['the ledger basis', () => useSwitchOdooLedgerBasis(), () => h.switchBasis.mockResolvedValue(undefined), (m: ReturnType<typeof useSwitchOdooLedgerBasis>) => m.mutateAsync(undefined)],
] as const)('saving %s re-reads the stock and money reads on screen and none of the identity, plan or CRM reads', async (_name, useHook, prime, run) => {
  prime();
  const { reads, wrapper, unsubs } = mounted();
  await settled(reads);
  const { result } = renderHook(() => useHook() as never, { wrapper });
  await act(async () => { await run(result.current as never); });
  await waitFor(() => { for (const root of DEPENDENTS) expect(reads.get(root), root).toHaveBeenCalledTimes(2); });
  for (const root of UNRELATED) expect(reads.get(root), root).toHaveBeenCalledTimes(1);
  unsubs.forEach((u) => u());
});

it('a failed save refreshes nothing', async () => {
  h.set.mockRejectedValue(new Error('boom'));
  const { reads, wrapper, unsubs } = mounted();
  await settled(reads);
  const { result } = renderHook(() => useSetStockIssueCostSettings(), { wrapper });
  await act(async () => { await result.current.mutateAsync('2026-12-01').catch(() => undefined); });
  for (const fn of reads.values()) expect(fn).toHaveBeenCalledTimes(1);
  unsubs.forEach((u) => u());
});
