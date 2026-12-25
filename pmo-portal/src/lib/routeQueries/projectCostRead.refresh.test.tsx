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

it('shares a refresh between panels and recovers after a failed request without reusing the previous result', async () => {
  rpc.mockReset().mockResolvedValueOnce(bundle('2026-12-21'))
    .mockResolvedValueOnce({ data: null, error: { code: 'NETWORK_DOWN', message: 'offline' } })
    .mockResolvedValueOnce(bundle('2026-12-22'));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await read.performance('p');
  await read.idle('p');
  expect(rpc).toHaveBeenCalledTimes(1);
  const failure = await Promise.allSettled([read.performance('p'), read.idle('p')]);
  expect(failure.map(r => r.status)).toEqual(['rejected', 'rejected']);
  expect(rpc).toHaveBeenCalledTimes(2);
  expect((await read.performance('p')).asOf).toBe('2026-12-22');
  await read.idle('p');
  expect(rpc).toHaveBeenCalledTimes(3);
});

it('a late first panel joins a pending access recheck instead of consuming old money', async () => {
  const refused = { data: null, error: { code: '42501', message: 'not authorized' } };
  let resolve!: (value: typeof refused) => void;
  const recheck = new Promise<typeof refused>(done => { resolve = done; });
  rpc.mockReset().mockResolvedValueOnce(bundle('2026-12-21')).mockReturnValueOnce(recheck);
  const client = new QueryClient();
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await read.performance('p');
  const results = Promise.allSettled([read.performance('p'), read.money('p')]);
  resolve(refused);
  expect((await results).map(r => r.status)).toEqual(['rejected', 'rejected']);
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('asks again when a figure is saved while the shared read is on its way', async () => {
  let first!: (value: ReturnType<typeof bundle>) => void;
  rpc.mockReset().mockReturnValueOnce(new Promise(done => { first = done; })).mockResolvedValueOnce(bundle('2026-12-22'));
  const client = new QueryClient();
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  const shown = read.performance('p');
  await waitFor(() => expect(rpc).toHaveBeenCalledTimes(1));
  await client.invalidateQueries({ queryKey: ['work-order-plan-vs-actual', 'org', 'p'] });
  first(bundle('2026-12-21'));
  expect((await shown).asOf).toBe('2026-12-22');
  expect(rpc).toHaveBeenCalledTimes(2);
});

it('one save that refreshes several panels in one go still costs one read', async () => {
  rpc.mockReset().mockResolvedValue(bundle('2026-12-21'));
  const client = new QueryClient();
  const read = projectCostRead(client, 'org', 'viewer', 'Finance', 'open');
  await Promise.all([read.performance('p'), read.idle('p')]);
  const again = [read.performance('p')];
  void read.invalidate('p');
  again.push(read.idle('p') as never);
  await Promise.all(again);
  expect(rpc).toHaveBeenCalledTimes(2);
});
