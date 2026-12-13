import { QueryClient } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { preloadContractProject, preloadProjectOrders } from './routeData';

it('does not start below-the-fold project rollup reads on work-order navigation', () => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
  const fetch = vi.spyOn(client, 'fetchQuery').mockResolvedValue(true);
  preloadProjectOrders(client, 'org', 'project', true, { id: 'user', org_id: 'org', role: 'Finance', manager_id: null });
  const keys = prefetch.mock.calls.map(([query]) => query.queryKey[0]);
  expect(keys).toEqual(['project', 'work-orders']);
  expect(keys).not.toContain('work-order-plan-vs-actual');
  expect(fetch).not.toHaveBeenCalled();
});

it('does not prefetch reconciliation before the deferred contract section mounts', () => {
  const client = new QueryClient();
  const prefetch = vi.spyOn(client, 'prefetchQuery').mockResolvedValue(undefined);
  preloadContractProject(client, 'org', 'project', true, { id: 'user', org_id: 'org', role: 'Finance', manager_id: null });
  expect(prefetch.mock.calls.map(([query]) => query.queryKey[0])).toEqual(['project', 'work-orders']);
});
