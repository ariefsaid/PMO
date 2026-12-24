import { expect, it, vi } from 'vitest';

const loaded = vi.hoisted(() => [] as string[]);
vi.mock('@/src/lib/lazyWithPreload', () => ({ lazyWithPreload: () => ({ preload: async () => ({}) }) }));
vi.mock('@/src/lib/db/financeHub', () => { loaded.push('financeHubFigures'); return {}; });
vi.mock('@/src/lib/repositories/revenue', () => { loaded.push('revenue'); return {}; });
vi.mock('@/src/lib/repositories/tasks', () => { loaded.push('tasks'); return {}; });
vi.mock('@/src/lib/repositories/projects', () => { loaded.push('projects'); return {}; });
vi.mock('@/src/lib/repositories/workOrders', () => { loaded.push('workOrders'); return {}; });

import { preloadForPath, preloadsForPath, namespacesForPath } from './routePreload';
import * as i18n from '@/src/lib/i18n';
import { BudgetTab, OverviewContent, ProjectActivityDrawer, TasksTab } from './pages/project-detail/lazyProjectChunks';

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
  ['/finance', 'financeHubFigures'],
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

it('/finance loads the financeHub translation file with the route chunk', () => {
  expect(namespacesForPath('/finance')).toContain('financeHub');
});

it('starts the tasks script on the tasks route only; other sections load it after their own content', () => {
  expect(preloadsForPath('/projects/p1/tasks')).toContain(TasksTab);
  for (const path of ['/projects/p1', '/projects/p1/overview', '/projects/p1/budget', '/projects/p1/activity']) expect(preloadsForPath(path)).not.toContain(TasksTab);
});

it('the Procurement and Issues list text loads with the route, not when the list mounts', () => {
  expect(namespacesForPath('/projects/p1/procurement')).toContain('procurementList');
  expect(namespacesForPath('/projects/p1/issues')).toContain('incidents');
});

it('starts the tasks repository with the project repository on a task route', async () => {
  preloadForPath('/projects/p1/tasks');
  await vi.waitFor(() => expect(loaded).toContain('tasks'));
  expect(loaded).toContain('projects');
});

it('starts the Activity drawer with its own address and its old one, and not with another section', () => {
  for (const path of ['/projects/p1/activity', '/projects/p1/history']) expect(preloadsForPath(path)).toContain(ProjectActivityDrawer);
  expect(preloadsForPath('/projects/p1/tasks')).not.toContain(ProjectActivityDrawer);
});
