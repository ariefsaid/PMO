import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('@/src/lib/lazyWithPreload', () => ({ lazyWithPreload: () => ({ preload: async () => ({}) }) }));
vi.mock('@/src/lib/repositories/revenue', () => { loaded.push('revenue'); return {}; });
vi.mock('@/src/lib/repositories/projects', () => { loaded.push('projects'); return {}; });
vi.mock('@/src/lib/repositories/workOrders', () => { loaded.push('workOrders'); return {}; });

import { preloadForPath, preloadsForPath, namespacesForPath } from './routePreload';
import * as i18n from '@/src/lib/i18n';
import { BudgetTab, OverviewContent } from './pages/project-detail/lazyProjectChunks';

it('preloads the overview only for its own route, while Budget starts its own tab', () => {
  expect(preloadsForPath('/projects/p1/overview')).toContain(OverviewContent);
  expect(preloadsForPath('/projects/p1')).toContain(OverviewContent);
  expect(preloadsForPath('/projects/p1/budget')).toContain(BudgetTab);
  expect(preloadsForPath('/projects/p1/budget')).not.toContain(OverviewContent);
});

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

it('starts the project task catalogue with the route rather than waiting for task rows', () => {
  expect(namespacesForPath('/projects/p1/tasks')).toContain('tasks');
  const preload = vi.spyOn(i18n, 'preloadNamespaces').mockImplementation(() => undefined);
  preloadForPath('/projects/p1/tasks');
  expect(preload).toHaveBeenCalledWith(expect.arrayContaining(['tasks']));
  preload.mockRestore();
});

it('starts the common catalogue for a route without feature catalogues', () => {
  const preload = vi.spyOn(i18n, 'preloadNamespaces').mockImplementation(() => undefined);
  preloadForPath('/views/example');
  expect(preload).toHaveBeenCalledWith([]);
  preload.mockRestore();
});
