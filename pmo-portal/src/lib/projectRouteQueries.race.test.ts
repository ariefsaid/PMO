import { expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const reads = vi.hoisted(() => ({ overview: vi.fn(), positions: vi.fn() }));
vi.mock('./repositories', () => ({ repositories: { projectOverview: { read: reads.overview }, projectMoney: { budgetPositions: reads.positions } } }));
import { projectBudgetPositionsQuery, projectOverviewQuery } from './projectRouteQueries';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const flags = { money: true, commitments: false, budget: false };
const result = (value: string) => ({ p: { value } });
const overview = (value: string) => ({ budgetPositions: result(value), milestones: [], commentCount: 0, fxContext: null });

it('does not let an older standalone response replace the newer overview', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const a = deferred<unknown>(); const b = deferred<unknown>();
  reads.positions.mockReturnValueOnce(a.promise); reads.overview.mockReturnValueOnce(b.promise);
  const leaf = client.fetchQuery(projectBudgetPositionsQuery('org', ['p'])).catch(() => undefined);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  b.resolve(overview('new')); await batch;
  a.resolve(result('old')); await leaf;
  expect(client.getQueryData(['project-budget-positions', 'org', 'p'])).toEqual(result('new'));
});

it('does not let an older overview replace a newer standalone response', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const a = deferred<unknown>(); const b = deferred<unknown>();
  reads.overview.mockReturnValueOnce(a.promise); reads.positions.mockReturnValueOnce(b.promise);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const leaf = client.fetchQuery(projectBudgetPositionsQuery('org', ['p']));
  b.resolve(result('new')); await leaf;
  a.resolve(overview('old')); await batch;
  expect(client.getQueryData(['project-budget-positions', 'org', 'p'])).toEqual(result('new'));
});

it('keeps a successful overview when a newer standalone read fails', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const a = deferred<unknown>(); const b = deferred<unknown>();
  reads.overview.mockReturnValueOnce(a.promise); reads.positions.mockReturnValueOnce(b.promise);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const leaf = client.fetchQuery(projectBudgetPositionsQuery('org', ['p'])).catch(() => undefined);
  a.resolve(overview('available')); await batch;
  b.reject(new Error('offline')); await leaf;
  await vi.waitFor(() => expect(client.getQueryData(['project-budget-positions', 'org', 'p'])).toEqual(result('available')));
});

it('accepts the older overview if a newer standalone read has already failed', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const a = deferred<unknown>(); const b = deferred<unknown>();
  reads.overview.mockReturnValueOnce(a.promise); reads.positions.mockReturnValueOnce(b.promise);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const leaf = client.fetchQuery(projectBudgetPositionsQuery('org', ['p'])).catch(() => undefined);
  b.reject(new Error('offline')); await leaf;
  a.resolve(overview('available')); await batch;
  expect(client.getQueryData(['project-budget-positions', 'org', 'p'])).toEqual(result('available'));
});
