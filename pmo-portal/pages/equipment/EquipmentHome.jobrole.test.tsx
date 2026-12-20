/**
 * AC-3285 role-job (Equipment machines): an Equipment Officer opens the machines, finds the machine
 * they are responsible for and records its status for today. The machines page is a status grid
 * (map rule 1: a line list), so its one control set is the header's Import and New equipment — the
 * register with search, filters, sort, columns and export is Assets. See
 * docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  bulk: vi.fn(),
  proof: vi.fn(),
  statusRows: [] as { asset_id: string; status_date: string; status: string }[],
}));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: [
      { id: 'a1', code: 'EX-1', name: 'Excavator', default_unit: 'hours', ownership: 'owned', archived_at: null },
      { id: 'a2', code: 'CR-2', name: 'Crane', default_unit: 'hours', ownership: 'rented', archived_at: null },
    ], truncated: false }] },
    isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false, total: 2,
  }),
  useCreateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useCreateRentedAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateAsset: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-11' }));
vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgBusinessTimezone: () => 'UTC' }));
vi.mock('@/src/auth/useFeature', () => ({ useFeature: () => true }));
vi.mock('@/src/hooks/useEquipmentPlans', () => ({ useEquipmentPlanSettings: () => ({ data: { enabled: true } }) }));
vi.mock('@/src/hooks/useDocumentExpiry', () => ({ useExpiringDocuments: () => ({ data: [], isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useEquipmentMetrics: () => ({ data: [], isError: false, refetch: vi.fn() }),
  useLatestStatusDays: () => ({ data: h.statusRows, isError: false }),
  useEquipmentProofs: () => ({ data: [], isFetching: false, isError: false }),
  useDowntimeFlags: () => ({ data: [] }),
  useSetStatusBulk: () => ({ mutateAsync: h.bulk, isPending: false }),
  useAttachProof: () => ({ mutateAsync: h.proof, isPending: false }),
}));
// The equipment officer's own access: an Engineer by level with the equipment job.
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Engineer', built_in_role: 'equipment_officer' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer' as Role, effectiveRole: 'Engineer' as Role }) }));
vi.mock('./EquipmentUsage', () => ({ default: () => <div>Hours log page</div> }));
// #3268's importer has its own proof in EquipmentAssetImport.test.tsx; here the header must simply offer it.
vi.mock('./EquipmentAssetImport', () => ({ EquipmentAssetImport: ({ onImported }: { onImported: () => void }) => <button onClick={onImported}>Import</button> }));

import EquipmentHome from './EquipmentHome';

const renderPage = () => render(<MemoryRouter initialEntries={['/equipment']}><ToastProvider><EquipmentHome /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  h.bulk = vi.fn().mockResolvedValue(1);
  h.proof = vi.fn().mockResolvedValue(undefined);
  h.statusRows = [{ asset_id: 'a1', status_date: '2026-09-11', status: 'ready' }];
});

describe('AC-3285 Equipment machines — the Equipment Officer’s job', () => {
  it('AC-3285 finds the machine, reads today’s status and records a new one', async () => {
    renderPage();
    expect(screen.queryByTestId('today-status-EX-1')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Show ready machines/ }));
    expect(screen.getByRole('link', { name: 'EX-1' })).toBeInTheDocument();
    expect(screen.getByTestId('today-status-EX-1')).toHaveTextContent('Ready');

    // Does the job: records the machine as broken, with its note.
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status of EX-1' }), 'broken');
    await userEvent.type(screen.getByLabelText('Note for EX-1'), 'hydraulic leak');
    await userEvent.click(screen.getByRole('button', { name: 'Save statuses' }));
    await waitFor(() => expect(h.bulk).toHaveBeenCalledWith({
      date: '2026-09-11', items: [{ asset_id: 'a1', status: 'broken', note: 'hydraulic leak' }],
    }));
  });
});
