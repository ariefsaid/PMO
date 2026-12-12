/** #3057: the project pickers read the shared project list when it is already loaded, instead of fetching the same rows again. */
import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const h = vi.hoisted(() => ({ picker: vi.fn(), full: vi.fn() }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/lib/repositories', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/lib/repositories')>();
  return { ...actual, repositories: { ...actual.repositories, project: { ...actual.repositories.project, listPickerOptions: h.picker, list: h.full } } };
});

import { useProjectPickerOptions, useProjects } from './useProjects';

const row = { id: 'p1', name: 'River', short_name: null, code: 'R-1', status: 'Ongoing Project', project_manager_id: 'u9', currency: 'IDR', tax_rate: 11, client: { name: 'X' }, contract_value: 5 };
// The app's client keeps list reads fresh for a while (LIST_STALE_TIME); a zero default would refetch anything at once.
const appClient = () => new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } });
const wrap = (client: QueryClient) => ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;

beforeEach(() => { h.picker.mockReset().mockResolvedValue([]); h.full.mockReset().mockResolvedValue([row]); });

describe('project pickers and the shared project list (#3057)', () => {
  it('make no second network read when the full list is already loaded, and show the same rows with the picker columns', async () => {
    const client = appClient();
    const list = renderHook(() => useProjects(), { wrapper: wrap(client) });
    await waitFor(() => expect(list.result.current.data).toHaveLength(1));
    const picker = renderHook(() => useProjectPickerOptions(), { wrapper: wrap(client) });
    expect(picker.result.current.data).toEqual([{ id: 'p1', name: 'River', short_name: null, code: 'R-1', status: 'Ongoing Project', project_manager_id: 'u9', currency: 'IDR', tax_rate: 11 }]);
    expect(h.picker).not.toHaveBeenCalled();
    expect(h.full).toHaveBeenCalledTimes(1);
  });

  it('reads only the narrow picker rows when the full list is not loaded', async () => {
    const client = appClient();
    h.picker.mockResolvedValue([{ id: 'p2', name: 'Bridge', short_name: null, code: null, status: 'Ongoing Project', project_manager_id: null }]);
    const picker = renderHook(() => useProjectPickerOptions(), { wrapper: wrap(client) });
    await waitFor(() => expect(picker.result.current.data).toHaveLength(1));
    expect(h.picker).toHaveBeenCalledTimes(1);
    expect(h.full).not.toHaveBeenCalled();
  });
});
