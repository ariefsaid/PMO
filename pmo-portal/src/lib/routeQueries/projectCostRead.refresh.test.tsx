import React from 'react';
import { expect, it, vi } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/src/lib/supabase/client', () => ({ supabase: { rpc } }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { org_id: 'org' } }) }));
import { projectCostRead } from './projectCostRead';
import { useProjectPerformance } from '@/src/hooks/useWorkOrderPerformance';

const bundle = (day: string) => ({ data: { costAmounts: { data: [], error: null }, idleCost: { data: [], error: null, skipped: false }, performance: { data: { enabled: true, as_of: day, bands: { low: '0.90', high: '1.10' }, rows: [], omitted: 0 }, error: null, skipped: false } }, error: null });

it('revalidates a mounted performance hook on refetch, including a day change and lost membership', async () => {
  rpc.mockReset().mockResolvedValueOnce(bundle('2026-12-21')).mockResolvedValueOnce(bundle('2026-12-22')).mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'not authorized' } });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useProjectPerformance('p', true, { key: ['scope'], read: read.performance }), { wrapper });
  await waitFor(() => expect(result.current.data?.asOf).toBe('2026-12-21'));
  await act(async () => { await result.current.refetch(); });
  await waitFor(() => expect(result.current.data?.asOf).toBe('2026-12-22'));
  await act(async () => { const outcome = await result.current.refetch(); expect(outcome.status).toBe('error'); });
  expect(rpc).toHaveBeenCalledTimes(3);
});
