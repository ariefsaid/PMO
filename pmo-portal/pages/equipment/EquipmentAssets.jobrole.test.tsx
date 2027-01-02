/**
 * AC-3285 role-job (Equipment Assets): an Equipment Officer finds the asset in the register, reads
 * whether it is owned or rented, and opens its record. The register is the module's one collection,
 * so it carries the whole baseline (#3277 rule 3) including the importer (#3268).
 *
 * Phase B adds the block's search, its ownership/unit filter chips and its Export & import menu to
 * this same journey; the config (`pages/equipment/equipmentLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  assetPages: { data: undefined as unknown, total: undefined as number | undefined, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() },
}));
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useMachinesLeftOut: () => ({ data: undefined }),
  useEquipmentAssetPages: () => h.assetPages,
  useCreateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useDeleteAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'equipment_officer' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer' as Role, effectiveRole: 'Engineer' as Role }) }));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import EquipmentAssetsPage from './EquipmentAssets';

const asset = (id: string, code: string, name: string, over: Record<string, unknown> = {}) =>
  ({ id, code, name, default_unit: 'hours', ownership: 'owned', archived_at: null, ...over });

/** Stands in for the asset's own page, so opening the record is asserted on the route's value. */
const AssetRecord: React.FC = () => {
  const { assetId } = useParams();
  return <p>Asset record {assetId}</p>;
};

const renderPage = () => render(
  <MemoryRouter initialEntries={['/equipment/assets']}>
    <ToastProvider>
      <Routes>
        <Route path="/equipment/assets" element={<EquipmentAssetsPage />} />
        <Route path="/equipment/assets/:assetId" element={<AssetRecord />} />
      </Routes>
    </ToastProvider>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  h.assetPages = {
    data: { pages: [{ rows: [asset('a1', 'EX-1', 'Excavator'), asset('a2', 'CR-2', 'Crane', { ownership: 'rented' })], truncated: false }] },
    total: 2, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
  };
});

describe('AC-3285 Equipment Assets — the Equipment Officer’s job', () => {
  it('AC-3285 finds the asset, reads owned or rented, and opens its record', async () => {
    renderPage();
    // Finds it: the register reads code, name, owned or rented, unit and the ERP reference.
    const excavator = (await screen.findByText('EX-1')).closest('tr') as HTMLElement;
    expect(within(excavator).getByText('Owned')).toBeInTheDocument();
    const crane = screen.getByText('CR-2').closest('tr') as HTMLElement;
    expect(within(crane).getByText('Rented')).toBeInTheDocument();

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);

    // Does the job: the asset opens its own record.
    await userEvent.click(screen.getByRole('row', { name: /Crane/ }));
    await waitFor(() => expect(screen.getByText('Asset record a2')).toBeInTheDocument());
  });
});
