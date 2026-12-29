/**
 * AC-3285 role-job (Equipment Availability): an Equipment Manager reads the month's figures for the
 * machines, sees which are below target, and opens the rental invoice check. The page is a status
 * editor plus a computed report (map rule 1: not a collection), so search, filters, group, columns,
 * saved views and export are stated exceptions — see docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  metricIds: [] as string[],
  metricRows: [] as unknown[],
  statusRows: [] as { asset_id: string; status_date: string; status: string }[],
}));
// The equipment tab row has its own test (EquipmentHome.test.tsx); this page's tests do not set up its sign-in and data.
vi.mock('./EquipmentNavigation', () => ({ EquipmentNavigation: () => null }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: [
      { id: 'a1', code: 'EQU-1', name: 'Loader 1', default_unit: 'hours', ownership: 'owned', archived_at: null },
      { id: 'a2', code: 'EQU-2', name: 'Crane 2', default_unit: 'hours', ownership: 'rented', archived_at: null },
    ], truncated: false }] },
    isPending: false, isError: false, refetch: vi.fn(), hasNextPage: false,
  }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-01' }));
vi.mock('@/src/hooks/useResolvedLocale', () => ({ useOrgBusinessTimezone: () => 'UTC' }));
vi.mock('./RentalInvoiceCheck', () => ({ default: () => <div>Invoice check panel</div> }));
vi.mock('@/src/hooks/useCompanies', () => ({ useCompanyOptions: () => ({ data: [{ id: 'v1', name: 'Vendor' }] }) }));
vi.mock('@/src/hooks/useEquipmentTargets', () => ({ useEquipmentTargetValues: () => ({ availability_target_pct: 90, utilisation_target_pct: 70 }) }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({
  useLatestStatusDays: () => ({ data: h.statusRows, isError: false }),
  useEquipmentProofs: () => ({ data: [] }),
  useDowntimeFlags: () => ({ data: [] }),
  useEquipmentMetrics: (ids: string[]) => { h.metricIds = ids; return { data: h.metricRows }; },
  useSetStatusBulk: () => ({ mutateAsync: vi.fn().mockResolvedValue(0), isPending: false }),
  useAttachProof: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEquipmentWorkingHours: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
// The equipment manager's own access: a Project Manager by level with the equipment job.
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Project Manager', built_in_role: 'equipment_manager' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager' as Role, effectiveRole: 'Project Manager' as Role }) }));

import EquipmentAvailabilityPage from './EquipmentAvailability';

const renderPage = () => render(<MemoryRouter><ToastProvider><EquipmentAvailabilityPage /></ToastProvider></MemoryRouter>);

beforeEach(() => {
  vi.clearAllMocks();
  h.statusRows = [{ asset_id: 'a1', status_date: '2026-12-01', status: 'ready' }];
  h.metricRows = [
    { asset_id: 'a2', bucket_start: '2026-12-01', availability_pct: '42.00', utilisation_pct: '10.00', available_days: 1, in_service_days: 2, pending_usage_entries: 1, unrecorded_days: 3 },
    { asset_id: 'a1', bucket_start: '2026-12-01', availability_pct: '98.00', utilisation_pct: '80.00', available_days: 1, in_service_days: 1, pending_usage_entries: 0, unrecorded_days: 0 },
  ];
});

describe('#3861 the month table', () => {
  it('links each machine to its record', () => {
    renderPage();
    const table = screen.getByRole('table', { name: 'This month' });
    expect(within(table).getByRole('link', { name: 'EQU-2' })).toHaveAttribute('href', '/equipment/assets/a2');
  });
});

describe('AC-3285 Equipment Availability — the Equipment Manager’s job', () => {
  it('AC-3285 finds the machine below target and reads the month’s figures for it', async () => {
    renderPage();
    // Finds it: the machines are on the status grid and the month's figures are read for them.
    expect(screen.getByRole('combobox', { name: 'Status of EQU-1' })).toBeInTheDocument();
    expect(h.metricIds).toEqual(['a1', 'a2']);

    // Reads it: both machines' figures for the month, the one under its target marked.
    const table = await screen.findByRole('table', { name: 'This month' });
    expect(table.textContent).toContain('42.00%');
    expect(table.textContent).toContain('98.00%');
    expect(table.textContent).toContain('Below target');
  });

  it('AC-3285 checks the rented machine’s invoice days from the same page', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Rental invoice check' }));
    expect(await screen.findByText('Invoice check panel')).toBeInTheDocument();
  });
});
