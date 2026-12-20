import { beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const reads = vi.hoisted(() => ({ project: vi.fn(), overview: vi.fn(), positions: vi.fn(), tasks: vi.fn(), history: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  project: { getWithRefs: reads.project }, projectOverview: { read: reads.overview },
  projectMoney: { budgetPositions: reads.positions }, task: { list: reads.tasks }, recordHistory: { list: reads.history },
} }));
import { setHidePricesActive, setPricesHidden } from './priceReadPath';
import { preloadProjectOverview, preloadProjectHeader, preloadProjectActivity } from './routeData';

beforeEach(() => {
  vi.clearAllMocks();
  setHidePricesActive(false);
  setPricesHidden(false, true);
  reads.project.mockResolvedValue({ id: 'p' });
  reads.overview.mockResolvedValue({ milestones: [], finances: { marker: 'overview' }, budgetPositions: { p: { marker: 'position' } } });
  reads.positions.mockResolvedValue({});
  reads.tasks.mockResolvedValue([]);
  reads.history.mockResolvedValue({ events: [], nextCursor: null });
});

it('starts only the project history when opening Activity and reuses the first page', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 45_000, retry: false } } });
  preloadProjectActivity(client, 'org', 'p');
  expect(reads.history).toHaveBeenCalledOnce();
  expect(reads.history).toHaveBeenCalledWith({ entityType: 'project', entityId: 'p', includeChildren: true, entityTypes: null, cursor: null });
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.overview).not.toHaveBeenCalled();
  expect(reads.positions).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(client.getQueryData(['record-history', 'org', 'project', 'p', true, null])).toBeDefined());
  preloadProjectActivity(client, 'org', 'p');
  expect(reads.history).toHaveBeenCalledOnce();
  client.clear();
});

it('starts independent authorized reads before the page mounts and seeds the leaf cache', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 45_000, retry: false } } });
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  // Navigation starts these calls in this same turn, before any chunk promise resolves.
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.overview).toHaveBeenCalledOnce();
  expect(reads.positions).not.toHaveBeenCalled();
  expect(reads.project).toHaveBeenCalledWith('p');
  expect(reads.tasks).not.toHaveBeenCalled();
  expect(reads.overview).toHaveBeenCalledWith('p', { money: true, commitments: true, budget: true });
  await vi.waitFor(() => expect(client.getQueryData(['project-budget-positions', 'org', 'p'])).toEqual({ p: { marker: 'position' } }));
  expect(client.getQueryData(['project-finances', 'org', 'p'])).toEqual({ marker: 'overview' });
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.overview).toHaveBeenCalledOnce();
  client.clear();
});

it('uses the hook flags for a delivery viewer and never issues an invoice-gated budget read', async () => {
  const client = new QueryClient();
  preloadProjectOverview(client, 'org', 'p', { may: () => false, realRole: 'Engineer' });
  await vi.waitFor(() => expect(reads.overview).toHaveBeenCalledWith('p', { money: false, commitments: false, budget: false }));
  expect(reads.positions).not.toHaveBeenCalled();
  client.clear();
});

it('does not issue reads without organization, route id or resolved access', () => {
  const client = new QueryClient();
  preloadProjectOverview(client, '', 'p', { may: () => true, realRole: 'Finance' });
  preloadProjectOverview(client, 'org', '', { may: () => true, realRole: 'Finance' });
  preloadProjectOverview(client, 'org', 'p');
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: null });
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.overview).not.toHaveBeenCalled();
  expect(reads.positions).not.toHaveBeenCalled();
  expect(reads.tasks).not.toHaveBeenCalled();
  client.clear();
});

it('#3392 starts the price-free project read while price visibility is unresolved and no masked read', () => {
  const client = new QueryClient();
  setHidePricesActive(null);
  setPricesHidden(true, false);
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  // The shell re-fires the preload when its callback identity changes; the answer is still unresolved.
  setHidePricesActive(true);
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.overview).not.toHaveBeenCalled();
  expect(reads.positions).not.toHaveBeenCalled();
  expect(reads.tasks).not.toHaveBeenCalled();
  client.clear();
});

it('#3392 starts the overview and budget reads once price visibility resolves, without re-reading the project', async () => {
  const client = new QueryClient();
  setHidePricesActive(null);
  setPricesHidden(true, false);
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.overview).not.toHaveBeenCalled();
  expect(reads.positions).not.toHaveBeenCalled();
  setHidePricesActive(true);
  setPricesHidden(true, true);
  preloadProjectOverview(client, 'org', 'p', { may: () => true, realRole: 'Finance' });
  await vi.waitFor(() => expect(reads.overview).toHaveBeenCalledOnce());
  expect(reads.positions).not.toHaveBeenCalled();
  expect(reads.project).toHaveBeenCalledOnce();
  client.clear();
});

it("S19 tab entry reads the shared header without overview summaries", () => {
  const client = new QueryClient();
  preloadProjectHeader(client, "org", "p", { may: () => true, realRole: "Finance" });
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.positions).toHaveBeenCalledOnce();
  expect(reads.overview).not.toHaveBeenCalled();
});

it("S19 shared header keeps price and role gates", () => {
  const client = new QueryClient();
  preloadProjectHeader(client, "org", "p", { may: () => false, realRole: "Engineer" });
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.positions).not.toHaveBeenCalled();
  reads.project.mockClear();
  preloadProjectHeader(client, "", "p", { may: () => true, realRole: "Finance" });
  preloadProjectHeader(client, "org", "", { may: () => true, realRole: "Finance" });
  preloadProjectHeader(client, "org", "p");
  setPricesHidden(false, false);
  preloadProjectHeader(client, "org", "p", { may: () => true, realRole: "Finance" });
  expect(reads.project).not.toHaveBeenCalled();
  client.clear();
});

it('contract header prefetch reads only the project until the scoped batch is available', () => {
  const client = new QueryClient();
  preloadProjectHeader(client, 'org', 'p', { may: () => true, realRole: 'Finance' }, false);
  expect(reads.project).toHaveBeenCalledOnce();
  expect(reads.positions).not.toHaveBeenCalled();
  expect(reads.overview).not.toHaveBeenCalled();
  client.clear();
});
