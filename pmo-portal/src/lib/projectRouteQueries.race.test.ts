import { expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const reads = vi.hoisted(() => ({ overview: vi.fn(), positions: vi.fn(), finances: vi.fn(), billing: vi.fn() }));
vi.mock('./repositories', () => ({ repositories: { projectOverview: { read: reads.overview }, projectMoney: { budgetPositions: reads.positions }, revenue: { getProjectFinances: reads.finances }, progressBilling: { summary: reads.billing } } }));
import { projectBudgetPositionsQuery, projectOverviewQuery, projectFinancesQuery, projectBillingQuery } from './projectRouteQueries';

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

const moneyRead = (label: string, survey: number) => ({
  finances: { project_id: 'p', contractInvoiced: label },
  billing: { contractNet: label, contractLines: [{ allocations: [{ surveyedQuantity: survey, qualityReadyQuantity: survey - 1 }] }] },
  milestones: [], commentCount: 0, fxContext: null,
});
const fullFlags = { money: true, commitments: true, budget: true };
const assertMoney = (client: QueryClient, label: string, survey: number) => {
  expect(client.getQueryData(['project-finances', 'org', 'p'])).toEqual({ project_id: 'p', contractInvoiced: label });
  expect(client.getQueryData(['project-billing', 'org', 'p'])).toMatchObject({ contractNet: label });
  expect(client.getQueryData(['project-billing', 'org', 'p'])).toMatchObject({ contractLines: [{ allocations: [{ surveyedQuantity: survey, qualityReadyQuantity: survey - 1 }] }] });
};

it.each(['newer-first', 'older-first'])('keeps newer finance, billing and survey facts when overviews finish %s', async (order) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const old = deferred<unknown>(); const recent = deferred<unknown>();
  reads.overview.mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
  const first = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const second = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', fullFlags));
  if (order === 'newer-first') { recent.resolve(moneyRead('new', 9)); await second; old.resolve(moneyRead('old', 4)); await first; }
  else { old.resolve(moneyRead('old', 4)); await first; recent.resolve(moneyRead('new', 9)); await second; }
  assertMoney(client, 'new', 9);
});

it('retains successful finance, billing and survey facts when a newer overview fails', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const old = deferred<unknown>(); const recent = deferred<unknown>();
  reads.overview.mockReturnValueOnce(old.promise).mockReturnValueOnce(recent.promise);
  const first = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const second = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', fullFlags)).catch(() => undefined);
  old.resolve(moneyRead('available', 4)); await first;
  recent.reject(new Error('offline')); await second;
  await vi.waitFor(() => assertMoney(client, 'available', 4));
});

it.each(['finances', 'billing'] as const)('does not let an older %s leaf overwrite the newer overview', async (section) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const old = deferred<unknown>(); const recent = deferred<unknown>();
  reads[section].mockReturnValueOnce(old.promise); reads.overview.mockReturnValueOnce(recent.promise);
  const leaf = (section === 'finances' ? client.fetchQuery(projectFinancesQuery('org', 'p')) : client.fetchQuery(projectBillingQuery('org', 'p'))).catch(() => undefined);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  recent.resolve(moneyRead('new', 9)); await batch;
  old.resolve(section === 'finances' ? moneyRead('old', 4).finances : moneyRead('old', 4).billing); await leaf;
  assertMoney(client, 'new', 9);
});

it.each(['finances', 'billing'] as const)('keeps a newer %s leaf when an older overview finishes last', async (section) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const old = deferred<unknown>(); const recent = deferred<unknown>();
  reads.overview.mockReturnValueOnce(old.promise); reads[section].mockReturnValueOnce(recent.promise);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const leaf = section === 'finances' ? client.fetchQuery(projectFinancesQuery('org', 'p')) : client.fetchQuery(projectBillingQuery('org', 'p'));
  const fresh = moneyRead('new', 9);
  recent.resolve(section === 'finances' ? fresh.finances : fresh.billing); await leaf;
  old.resolve(moneyRead('old', 4)); await batch;
  const key = section === 'finances' ? 'project-finances' : 'project-billing';
  expect(client.getQueryData([key, 'org', 'p'])).toEqual(section === 'finances' ? fresh.finances : fresh.billing);
});

it.each(['finances', 'billing'] as const)('uses the overview if a newer %s leaf fails', async (section) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const old = deferred<unknown>(); const recent = deferred<unknown>();
  reads.overview.mockReturnValueOnce(old.promise); reads[section].mockReturnValueOnce(recent.promise);
  const batch = client.fetchQuery(projectOverviewQuery(client, 'org', 'p', flags));
  const leaf = (section === 'finances' ? client.fetchQuery(projectFinancesQuery('org', 'p')) : client.fetchQuery(projectBillingQuery('org', 'p'))).catch(() => undefined);
  old.resolve(moneyRead('available', 4)); await batch;
  recent.reject(new Error('offline')); await leaf;
  await vi.waitFor(() => assertMoney(client, 'available', 4));
});
