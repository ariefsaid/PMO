import { beforeEach, expect, it, vi } from 'vitest';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
const reads = vi.hoisted(() => ({ wo: vi.fn(), allocations: vi.fn(), boq: vi.fn(), project: vi.fn(), acceptances: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { get: reads.wo },
  workOrderAcceptance: { listScope: reads.allocations, listBoq: reads.boq, listByWorkOrder: reads.acceptances },
  project: { getWithRefs: reads.project },
} }));
import { preloadWorkOrder } from './routeData';
import { workOrderAcceptancesQuery, workOrderAllocationsQuery, workOrderBoqQuery, workOrderQuery } from './routeQueries/useWorkOrderRecord';

const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 45_000, retry: false } } });

it('scope subscribers share one read and receive their own unchanged rows', async () => {
  const qc = client();
  const scope = { allocations: [{ id: 'allocation' }], boq: [{ id: 'item' }] };
  reads.allocations.mockResolvedValue(scope);
  const allocations = new QueryObserver(qc, workOrderAllocationsQuery('org', 'wo'));
  const boq = new QueryObserver(qc, workOrderBoqQuery('org', 'wo'));
  const stopAllocations = allocations.subscribe(() => undefined);
  const stopBoq = boq.subscribe(() => undefined);
  try {
    await vi.waitFor(() => expect(boq.getCurrentResult().data).toEqual(scope.boq));
    expect(allocations.getCurrentResult().data).toEqual(scope.allocations);
    expect(reads.allocations).toHaveBeenCalledTimes(1);
  } finally { stopAllocations(); stopBoq(); qc.clear(); }
});

beforeEach(() => {
  vi.clearAllMocks();
  reads.wo.mockResolvedValue({ id: 'w1', project_id: 'p1' });
  reads.allocations.mockResolvedValue({ allocations: [], boq: [] });
  reads.boq.mockResolvedValue([]);
  reads.project.mockResolvedValue({ id: 'p1', name: 'P' });
  reads.acceptances.mockResolvedValue([]);
});

it('#3063 starts the record, allocation and contract-line reads together in the navigation turn, before any resolve', () => {
  const qc = client();
  reads.wo.mockReturnValue(new Promise(() => {}));
  preloadWorkOrder(qc, 'org', 'w1');
  expect(reads.wo).toHaveBeenCalledTimes(1);
  expect(reads.allocations).toHaveBeenCalledTimes(1);
  expect(reads.boq).not.toHaveBeenCalled();
  // the BAST list waits for the record that names the project — it is not dropped either
  expect(reads.acceptances).not.toHaveBeenCalled();
});

it('preloads only the order for the Checks entry until its header has painted', async () => {
  const qc = client();
  preloadWorkOrder(qc, 'org', 'w1', { primaryOnly: true });
  await vi.waitFor(() => expect(reads.wo).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(qc.getQueryData(workOrderQuery('org', 'w1').queryKey)).toEqual({ id: 'w1', project_id: 'p1' }));
  expect(reads.allocations).not.toHaveBeenCalled();
  expect(reads.acceptances).not.toHaveBeenCalled();
  qc.clear();
});

it('seeds the cache keys the page hooks subscribe to (record, allocations, this order\'s contract lines)', async () => {
  const qc = client();
  preloadWorkOrder(qc, 'org', 'w1');
  await vi.waitFor(() => expect(qc.getQueryData(workOrderQuery('org', 'w1').queryKey)).toEqual({ id: 'w1', project_id: 'p1' }));
  expect(qc.getQueryData(workOrderBoqQuery('org', 'w1').queryKey)).toEqual({ allocations: [], boq: [] });
  await vi.waitFor(() => expect(qc.getQueryData(workOrderAcceptancesQuery('org', 'p1', 'w1').queryKey)).toEqual([]));
});

it('#3063 starts the BAST list the moment the record names the project', async () => {
  const qc = client();
  let resolveWo: (row: unknown) => void = () => undefined;
  reads.wo.mockImplementation(() => new Promise((resolve) => { resolveWo = resolve; }));
  preloadWorkOrder(qc, 'org', 'w1');
  expect(reads.acceptances).not.toHaveBeenCalled();
  resolveWo({ id: 'w1', project_id: 'p1' });
  await vi.waitFor(() => expect(reads.acceptances).toHaveBeenCalledTimes(1));
  expect(reads.acceptances).toHaveBeenCalledWith('p1', 'w1');
});

it('#3249 the route never reads the project row on its own: the record read carries it', async () => {
  const qc = client();
  preloadWorkOrder(qc, 'org', 'w1');
  await vi.waitFor(() => expect(reads.acceptances).toHaveBeenCalledTimes(1));
  expect(reads.project).not.toHaveBeenCalled();
});

it('a record that resolves unreadable (null) starts no project read', async () => {
  const qc = client();
  reads.wo.mockResolvedValue(null);
  preloadWorkOrder(qc, 'org', 'missing');
  await vi.waitFor(() => expect(reads.allocations).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 20));
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.acceptances).not.toHaveBeenCalled();
});

it('a failed record read leaves the project reads to the mounted queries instead of erroring the preload', async () => {
  const qc = client();
  const error = Object.assign(new Error('rls'), { code: '42501' });
  reads.wo.mockRejectedValue(error);
  preloadWorkOrder(qc, 'org', 'w1');
  await new Promise((r) => setTimeout(r, 20));
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.acceptances).not.toHaveBeenCalled();
});

it('a second navigation to the same order re-requests nothing the first navigation already read', async () => {
  const qc = client();
  preloadWorkOrder(qc, 'org', 'w1');
  await vi.waitFor(() => expect(reads.acceptances).toHaveBeenCalledTimes(1));
  preloadWorkOrder(qc, 'org', 'w1');
  await new Promise((r) => setTimeout(r, 20));
  expect(reads.wo).toHaveBeenCalledTimes(1);
  expect(reads.allocations).toHaveBeenCalledTimes(1);
  expect(reads.boq).not.toHaveBeenCalled();
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.acceptances).toHaveBeenCalledTimes(1);
});
