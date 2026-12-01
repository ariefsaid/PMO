/**
 * AC-3285 role-job (Equipment Assets): an Equipment Officer finds the asset, narrows the register to
 * the rented machines and exports it. The register is the module's one collection, so it carries the
 * whole baseline (#3277 rule 3) including the importer (#3268).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/ui';

const h = vi.hoisted(() => ({
  assetPages: { data: undefined as unknown, total: undefined as number | undefined, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn() },
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/hooks/useEquipment', () => ({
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
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import EquipmentAssetsPage from './EquipmentAssets';

const asset = (id: string, code: string, name: string, over: Record<string, unknown> = {}) =>
  ({ id, code, name, default_unit: 'hours', ownership: 'owned', external_ref: null, archived_at: null, ...over });

const renderPage = () => render(<MemoryRouter><ToastProvider><EquipmentAssetsPage /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  h.assetPages = {
    data: { pages: [{ rows: [asset('a1', 'EX-1', 'Excavator'), asset('a2', 'CR-2', 'Crane', { ownership: 'rented' })], truncated: false }] },
    total: 2, isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(),
  };
});

describe('AC-3285 Equipment Assets — the Equipment Officer’s job', () => {
  it('AC-3285 finds the asset, narrows to the rented ones and exports the register', async () => {
    renderPage();
    // Finds it.
    expect(await screen.findByText('EX-1')).toBeInTheDocument();
    expect(screen.getByText('CR-2')).toBeInTheDocument();

    // Narrows to the rented machines through the ownership filter.
    await userEvent.click(screen.getByRole('button', { name: /add filter/i }));
    await userEvent.click(await screen.findByRole('option', { name: 'Rented' }));
    await waitFor(() => expect(screen.queryByText('EX-1')).not.toBeInTheDocument());
    expect(screen.getByText('CR-2')).toBeInTheDocument();

    // Exports the register shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ code: string }>;
    expect(exported.map((r) => r.code)).toEqual(['CR-2']);
  });
});
