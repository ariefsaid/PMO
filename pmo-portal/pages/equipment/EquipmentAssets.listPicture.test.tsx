import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { BahasaProvider } from '@/test/bahasa';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  role: 'Admin' as string, viewAs: null as string | null,
  assetPages: { data: undefined as unknown, total: undefined as number | undefined, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() },
  create: vi.fn(), update: vi.fn(), del: vi.fn(),
}));
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useMachinesLeftOut: () => ({ data: undefined }),
  useEquipmentAssetPages: () => h.assetPages,
  useCreateAsset: () => ({ mutateAsync: h.create, isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: h.update, isPending: false }),
  useDeleteAsset: () => ({ mutateAsync: h.del, isPending: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgFxContext', () => ({ useOrgFxContext: () => ({ data: { currency: 'IDR', timezone: 'UTC' }, isPlaceholderData: false, isError: false, refetch: () => undefined }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: (h.viewAs ?? h.role) as Role }) }));

import EquipmentAssetsPage from './EquipmentAssets';

const asset = (id: string, code: string, name: string) =>
  ({ id, code, name, default_unit: 'hours', external_ref: null, external_tier: null, archived_at: null });
const setRows = (rows: unknown[]) => {
  h.assetPages = { data: { pages: [{ rows, truncated: false }] }, total: rows.length, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() };
};
const page = () => <MemoryRouter><ToastProvider><EquipmentAssetsPage /></ToastProvider></MemoryRouter>;

describe('Equipment assets list picture', () => {
  beforeEach(() => { h.role = 'Admin'; h.viewAs = null; });

  it('opens on every asset with the total as the count', () => {
    setRows([asset('a1', 'EQU-1', 'Loader 1'), asset('a2', 'EQU-2', 'Crane')]);
    render(page());
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 assets$/);
    expect(screen.getByRole('row', { name: /Loader 1/ })).toBeInTheDocument();
    expect(screen.getByRole('row', { name: /Crane/ })).toBeInTheDocument();
  });

  it('says no assets yet and offers New asset to a role that may create', () => {
    setRows([]);
    render(page());
    expect(screen.getByText('No assets yet')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New asset' }).length).toBeGreaterThan(0);
  });

  it('names the filters when none match and clears the search in one step', async () => {
    setRows([asset('a1', 'EQU-1', 'Loader 1')]);
    render(page());
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search assets' }), 'Grader');
    expect(screen.getByText('No assets match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByRole('row', { name: /Loader 1/ })).toBeInTheDocument();
  });

  it('reads the no-match line in Indonesian', async () => {
    setRows([asset('a1', 'EQU-1', 'Loader 1')]);
    render(<BahasaProvider namespaces={['ui', 'equipment']}>{page()}</BahasaProvider>);
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Tidak ada aset yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
