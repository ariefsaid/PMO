import { beforeEach, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
const reads = vi.hoisted(() => ({ wo: vi.fn(), allocations: vi.fn(), boq: vi.fn(), project: vi.fn(), acceptances: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: {
  workOrder: { get: reads.wo },
  workOrderAcceptance: { listLines: reads.allocations, listBoq: reads.boq, listByWorkOrder: reads.acceptances },
  project: { getWithRefs: reads.project },
} }));
import { preloadWorkOrder } from './routeData';
import { workOrderAcceptancesQuery, workOrderBoqQuery, workOrderQuery } from './routeQueries/useWorkOrderRecord';

const client = () => new QueryClient({ defaultOptions: { queries: { staleTime: 45_000, retry: false } } });

beforeEach(() => {
  vi.clearAllMocks();
  reads.wo.mockResolvedValue({ id: 'w1', project_id: 'p1' });
  reads.allocations.mockResolvedValue([]);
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
  expect(reads.boq).toHaveBeenCalledTimes(1);
  // the project-scoped reads wait for the record that names the project — they are not dropped either
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.acceptances).not.toHaveBeenCalled();
});

it('seeds the cache keys the page hooks subscribe to (record, allocations, this order\'s contract lines)', async () => {
  const qc = client();
  preloadWorkOrder(qc, 'org', 'w1');
  await vi.waitFor(() => expect(qc.getQueryData(workOrderQuery('org', 'w1').queryKey)).toEqual({ id: 'w1', project_id: 'p1' }));
  expect(qc.getQueryData(workOrderBoqQuery('org', 'w1').queryKey)).toEqual([]);
  await vi.waitFor(() => expect(reads.project).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(qc.getQueryData(workOrderAcceptancesQuery('org', 'p1', 'w1').queryKey)).toEqual([]));
});

it('#3063 starts the project row and the BAST list the moment the record names the project, together', async () => {
  const qc = client();
  let resolveWo: (row: unknown) => void = () => undefined;
  reads.wo.mockImplementation(() => new Promise((resolve) => { resolveWo = resolve; }));
  preloadWorkOrder(qc, 'org', 'w1');
  expect(reads.project).not.toHaveBeenCalled();
  expect(reads.acceptances).not.toHaveBeenCalled();
  resolveWo({ id: 'w1', project_id: 'p1' });
  await vi.waitFor(() => expect(reads.project).toHaveBeenCalledTimes(1));
  expect(reads.acceptances).toHaveBeenCalledTimes(1);
  expect(reads.project).toHaveBeenCalledWith('p1');
  expect(reads.acceptances).toHaveBeenCalledWith('p1', 'w1');
});

it('a record that resolves unreadable (null) starts no project read', async () => {
  const qc = client();
  reads.wo.mockResolvedValue(null);
  preloadWorkOrder(qc, 'org', 'missing');
  await vi.waitFor(() => expect(reads.boq).toHaveBeenCalledTimes(1));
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
  await vi.waitFor(() => expect(reads.project).toHaveBeenCalledTimes(1));
  preloadWorkOrder(qc, 'org', 'w1');
  await new Promise((r) => setTimeout(r, 20));
  expect(reads.wo).toHaveBeenCalledTimes(1);
  expect(reads.allocations).toHaveBeenCalledTimes(1);
  expect(reads.boq).toHaveBeenCalledTimes(1);
  expect(reads.project).toHaveBeenCalledTimes(1);
  expect(reads.acceptances).toHaveBeenCalledTimes(1);
});
