import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// #3591: command search reaches material requests through the Material requests page's own server
// search, so a request on a later page is found and only rows the reader may see come back.
const { page } = vi.hoisted(() => ({ page: vi.fn() }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: { page } }));

import { usePaletteMaterialRequests } from '../usePaletteMaterialRequests';
import { rankRecords } from '../useRecordSearch';

const navigate = vi.fn();
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);

beforeEach(() => {
  page.mockReset();
  navigate.mockClear();
  page.mockResolvedValue({
    rows: [{ id: 'mr-1', number: 'MR-2026-031', workOrder: { wo_number: 'WO-2026-014', title: 'Basement slab pour' } }],
    truncated: false,
  });
});

it('finds a material request by its work order words and opens the request page', async () => {
  const { result } = renderHook(() => usePaletteMaterialRequests('slab', { enabled: true, navigate }), { wrapper });
  await waitFor(() => expect(result.current.items).toHaveLength(1));
  expect(page).toHaveBeenCalledWith({ search: 'slab' }, 1);
  const [row] = result.current.items;
  expect(row).toMatchObject({ id: 'material-requests:mr-1', title: 'MR-2026-031', sub: 'Material request · WO-2026-014 Basement slab pour' });
  expect(rankRecords(result.current.items, 'mr-2026-031').items[0]?.id).toBe('material-requests:mr-1');
  row.run();
  expect(navigate).toHaveBeenCalledWith('/material-requests/mr-1');
});

it('reads nothing while closed or for a one-letter query', () => {
  renderHook(() => usePaletteMaterialRequests('slab', { enabled: false, navigate }), { wrapper });
  renderHook(() => usePaletteMaterialRequests('s', { enabled: true, navigate }), { wrapper });
  expect(page).not.toHaveBeenCalled();
});

it('reports a failed read so the palette can offer Retry', async () => {
  page.mockRejectedValue(new Error('offline'));
  const { result } = renderHook(() => usePaletteMaterialRequests('slab', { enabled: true, navigate }), { wrapper });
  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.items).toEqual([]);
});
