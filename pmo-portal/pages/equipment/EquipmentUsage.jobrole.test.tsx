/**
 * AC-3285 role-job (Equipment hours log): a Site Supervisor opens the week's hours, finds the
 * machine's row and logs a day's hours for it. The grid is a line list (map rule 1): the seven days
 * of one week are its columns, so search, group, columns and saved views are stated exceptions —
 * see docs/plans/2026-12-01-3285-stock-equipment-floor.md.
 */
import { describe, it, expect, vi, beforeAll, afterEach, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18next from 'i18next';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { formatDay } from '@/src/lib/format';
import equipmentEn from '@/public/locales/en/equipment.json';

const h = vi.hoisted(() => ({ entries: [] as unknown[], save: vi.fn() }));
vi.mock('@/src/hooks/useEquipment', () => ({
  useEquipmentAssetPages: () => ({
    data: { pages: [{ rows: [{ id: 'a1', code: 'EQU-1', name: 'Loader 1', default_unit: 'hours', archived_at: null }], truncated: false }] },
    isPending: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(), refetch: vi.fn(), total: 1,
  }),
  useEquipmentUsage: () => ({ data: { rows: h.entries, truncated: false }, isPending: false, isError: false, refetch: vi.fn() }),
  useSaveUsage: () => ({ mutateAsync: h.save, isPending: false }),
  useInvalidateUsage: () => vi.fn(),
  useTransitionUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useApproveWeek: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useArchiveUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({ data: [{ id: 'pj1', name: 'Jetty rebuild', short_name: null, project_manager_id: 'u-pm' }] }),
}));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-09-11' }));
vi.mock('@/src/hooks/useEquipmentAvailability', () => ({ useLatestStatusDays: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useWorkOrders', () => ({ useProjectWorkOrderNames: () => ({ data: [], isLoading: false, isError: false, refetch: vi.fn() }) }));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({ useCostDisciplines: () => ({ data: [] }) }));
vi.mock('@/src/hooks/useProfileNames', () => ({ useProfileNames: () => ({ data: [{ id: 'u-me', full_name: 'Sari Supervisor' }] }) }));
// The site supervisor's own access: an Engineer by level with the site job.
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-me', org_id: 'org-1', role: 'Engineer', built_in_role: 'site_supervisor' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

import EquipmentUsagePage from './EquipmentUsage';

const entry = { id: 'e1', asset_id: 'a1', project_id: 'pj1', work_date: '2026-09-08', quantity: 4, unit: 'hours', kind: 'work', status: 'Draft', author_id: 'u-me', fuel_litres: null, trips: null, note: null, archived_at: null, decision_notes: null };

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={['/equipment?view=hours&week=2026-09-07']}>
    <ToastProvider><EquipmentUsagePage /></ToastProvider>
  </MemoryRouter></QueryClientProvider>,
);

beforeAll(() => { i18next.addResourceBundle('en', 'equipment', equipmentEn, true, true); });
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 8, 11, 9, 0, 0)); // Fri 11 Sep 2026: the week is Mon 7 – Sun 13 Sep
  vi.clearAllMocks();
  h.entries = [entry];
  h.save = vi.fn().mockResolvedValue({ id: 'e1', status: 'Draft', day_total_hours: 6, over_24h: false });
});
afterEach(() => { vi.useRealTimers(); });

describe('AC-3285 Equipment hours log — the Site Supervisor’s job', () => {
  it('AC-3285 finds the machine’s week and logs the day’s hours', async () => {
    renderPage();
    // Finds it: the machine's row for the week, with Monday's hours already in its cell.
    const cell = screen.getByRole('textbox', { name: `Loader 1 · Jetty rebuild · ${formatDay('2026-09-08')}, hours` });
    expect(cell).toHaveValue('4');

    // Does the job: the day's hours are corrected and saved when the field is left.
    await userEvent.clear(cell);
    await userEvent.type(cell, '6');
    await userEvent.tab();
    await waitFor(() => expect(h.save).toHaveBeenCalledWith(expect.objectContaining({ work_date: '2026-09-08', quantity: 6 })));
  });
});
