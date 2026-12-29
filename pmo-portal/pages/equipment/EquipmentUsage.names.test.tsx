/**
 * #2975: the usage page names people from the narrow lookup (id and name) and never reads the wide
 * profile list. The real name hook runs here; only the two reads behind it are replaced.
 */
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({ names: vi.fn(), wide: vi.fn() }));

vi.mock('@/src/lib/db/profiles', async (original) => ({
  ...(await original<typeof import('@/src/lib/db/profiles')>()),
  listOrgProfileNames: h.names,
  listOrgProfiles: h.wide,
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: [{ id: 'a1', code: 'EQU-1', name: 'Loader 1', default_unit: 'hours', archived_at: null }] }] },
    isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false,
    fetchNextPage: vi.fn(), refetch: vi.fn(), total: 1,
  }),
  useEquipmentUsage: () => ({
    data: {
      rows: [{
        id: 'e1', asset_id: 'a1', project_id: 'pj1', work_date: '2026-09-08', quantity: 4, unit: 'hours', kind: 'work', status: 'Draft',
        author_id: 'u-eng', fuel_litres: null, trips: null, note: null, archived_at: null, decision_notes: null,
      }],
      truncated: false,
    },
    isPending: false, isError: false, refetch: vi.fn(),
  }),
  useSaveUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useInvalidateUsage: () => vi.fn(),
  useTransitionUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useApproveWeek: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useArchiveUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'pj1', name: 'EQU P1', short_name: null, code: null }], status: 'ready', onQueryChange: () => undefined, onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined }) }));
vi.mock('@/src/hooks/useEquipmentAssetSearch', () => ({
  useEquipmentAssetSearch: () => ({
    rows: [{ id: 'a1', code: 'EQU-1', name: 'Loader 1' }], status: 'ready', onQueryChange: () => undefined,
    onOpenChange: () => undefined, onRetry: () => undefined, hasMore: false, onLoadMore: () => undefined,
  }),
}));
vi.mock('@/src/hooks/useEquipmentAssetIdentities', () => ({
  useEquipmentAssetIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }),
}));
vi.mock('@/src/hooks/useProjectIdentities', () => ({ useProjectIdentityById: () => ({ data: undefined, isError: false, isFetching: false, refetch: () => undefined }) }));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({ data: [{ id: 'pj1', name: 'EQU P1', short_name: null, project_manager_id: 'u-pm' }] }),
}));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useLatestStatusDays: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-eng', org_id: 'org1' } }) }));

import EquipmentUsagePage from './EquipmentUsage';

beforeEach(() => {
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 11, 9, 0, 0)); // Fri 11 Sep 2026: the week is Mon 7 - Sun 13 Sep
  const people = [{ id: 'u-eng', full_name: 'Engineer' }, { id: 'u-pm', full_name: 'Reviewer' }];
  h.names.mockResolvedValue(people);
  h.wide.mockResolvedValue(people);
});
afterEach(() => { vi.useRealTimers(); });

it('#2975: names the approver from the narrow name read only', async () => {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ImpersonationProvider realRole="Engineer">
        <MemoryRouter initialEntries={['/equipment/usage']}><ToastProvider><EquipmentUsagePage /></ToastProvider></MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText(/Approver: Reviewer/)).toBeInTheDocument();
  await waitFor(() => expect(h.names).toHaveBeenCalledTimes(1));
  expect(h.wide).not.toHaveBeenCalled();
});
