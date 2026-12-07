/** #3350: the New SPK dialog's project choices come from the narrow picker read, not the full joined project list. */
import React from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ picker: vi.fn(), full: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: { ...actual.repositories, project: { ...actual.repositories.project, listPickerOptions: h.picker, list: h.full } } };
});

import { useWorkOrderProjectChoices } from './useWorkOrderProjectChoices';
import { useProjectPickerOptions } from './useProjects';

const option = {
  id: 'p1', name: 'River Bridge', short_name: 'River', code: 'R-1', status: 'Ongoing Project', project_manager_id: 'u9',
  currency: 'IDR', tax_treatment: 'exclusive', tax_rate: 11, tax_base_numerator: 11, tax_base_denominator: 12,
};
const wrap = (client: QueryClient) => ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => { h.picker.mockReset().mockResolvedValue([option]); h.full.mockReset().mockResolvedValue([]); });

it('#3350 reads the narrow picker rows (no joined full list) and keeps currency and tax basis', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const { result } = renderHook(() => useWorkOrderProjectChoices(true), { wrapper: wrap(client) });
  await waitFor(() => expect(result.current.data).toHaveLength(1));
  expect(h.full).not.toHaveBeenCalled();
  expect(h.picker).toHaveBeenCalledTimes(1);
  expect(result.current.data![0]).toEqual({
    value: 'p1', label: 'River', sub: 'River Bridge · R-1', currency: 'IDR',
    tax: { treatment: 'exclusive', rate: 11, numerator: 11, denominator: 12 },
  });
});

it('#3350 opens with no read when another picker already loaded the projects', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 60_000 } } });
  const picker = renderHook(() => useProjectPickerOptions(), { wrapper: wrap(client) });
  await waitFor(() => expect(picker.result.current.data).toHaveLength(1));
  const { result } = renderHook(() => useWorkOrderProjectChoices(true), { wrapper: wrap(client) });
  expect(result.current.data).toHaveLength(1);
  expect(h.picker).toHaveBeenCalledTimes(1);
});
