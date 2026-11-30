import React from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({
  purchase: vi.fn(() => new Promise<never>(() => {})),
  claims: vi.fn(async () => ({ rows: [{ id: 'claim-1' }] })),
  routes: vi.fn(async () => []),
}));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'viewer', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  procurement: { list: h.purchase }, expenseClaim: { list: h.claims, routes: h.routes },
} }));
import { useProcurements } from './useProcurements';
import { useExpenseClaimsAwaitingDecision } from './useExpenseClaims';

it('JOB-T3 starts each kind independently and reaches expense routes while procurement is still pending', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => ({
    purchase: useProcurements({ status: 'Requested' }),
    claims: useExpenseClaimsAwaitingDecision(),
  }), { wrapper });
  await waitFor(() => expect(result.current.claims.isSuccess).toBe(true));
  expect(h.purchase).toHaveBeenCalledOnce();
  expect(h.claims).toHaveBeenCalledWith({ status: 'Submitted' });
  expect(h.routes).toHaveBeenCalledWith(['claim-1']);
  expect(result.current.purchase.isPending).toBe(true);
  client.clear();
});
