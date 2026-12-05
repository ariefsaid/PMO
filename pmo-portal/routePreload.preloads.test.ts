import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('@/src/lib/lazyWithPreload', () => ({ lazyWithPreload: () => ({ preload: async () => ({}) }) }));
vi.mock('@/src/lib/repositories/revenue', () => { loaded.push('revenue'); return {}; });
vi.mock('@/src/lib/repositories/projects', () => { loaded.push('projects'); return {}; });
vi.mock('@/src/lib/repositories/workOrders', () => { loaded.push('workOrders'); return {}; });

import { preloadForPath } from './routePreload';

// Mock factories run once per module, so the "none" case goes first and each repository is asserted once.
it('#3392 a route with no first-read repository loads none', async () => {
  preloadForPath('/companies');
  await new Promise((r) => setTimeout(r, 20));
  expect(loaded).toEqual([]);
});

it.each([
  ['/finance', 'revenue'],
  ['/projects/p1/contract', 'projects'],
  ['/work-orders/w1', 'workOrders'],
])('#3392 %s starts its first-read repository module with the route', async (path, repo) => {
  preloadForPath(path);
  await vi.waitFor(() => expect(loaded).toContain(repo));
});
