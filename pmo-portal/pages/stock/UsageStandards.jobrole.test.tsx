/**
 * AC-3285 role-job (Usage standards): a Project Manager — the job that keeps the organisation's
 * consumable standards — finds a standard, narrows by work unit and exports the list.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/ui';
import i18n from '@/src/lib/i18n';

const q = (data: unknown, over: Record<string, unknown> = {}) => ({ data, isPending: false, isError: false, refetch: vi.fn(), ...over });
const h = vi.hoisted(() => ({
  list: null as unknown,
  counts: null as unknown,
  exportXlsx: vi.fn(),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Project Manager', built_in_role: 'project_manager' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/components/stock/StockTabs', () => ({ StockTabs: () => null }));
vi.mock('@/src/hooks/useUsageStandards', () => ({
  useUsageStandards: () => h.list,
  useStandardMatchCounts: () => h.counts,
  useUsageStandardMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false }, archive: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: () => q([{ id: 'i1', code: 'ROD', name: 'Welding rod', unit_id: 'u1', archived_at: null }]),
  useStockUnits: () => q([{ id: 'u1', code: 'KG' }]),
}));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));

import UsageStandards from './UsageStandards';

const std = (over: Record<string, unknown> = {}) => ({
  id: 's1', itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: 'WLD', qtyPerUnit: '0.050000', marginPct: '10.00', archivedAt: null, ...over,
});

const renderPage = () => render(<MemoryRouter><ToastProvider><UsageStandards /></ToastProvider></MemoryRouter>);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
  h.list = q({ rows: [std(), std({ id: 's2', workUnit: 'm2', boqCodePrefix: null, qtyPerUnit: '0.3', marginPct: '0.00' })], total: 2 });
  h.counts = q({ s1: 3, s2: 0 });
});

describe('AC-3285 Usage standards — the Project Manager’s job', () => {
  it('AC-3285 finds a standard, narrows by work unit and exports the list', async () => {
    renderPage();
    // Finds it: both standards are on the screen.
    expect(await screen.findByText('ROD')).toBeInTheDocument();
    expect(screen.getByText('dia-inch')).toBeInTheDocument();
    expect(screen.getByText('m2')).toBeInTheDocument();

    // Narrows by the work unit the page already filters on.
    await userEvent.type(screen.getByLabelText('Work unit'), 'm2');
    await waitFor(() => expect(screen.queryByText('dia-inch')).not.toBeInTheDocument());
    expect(screen.getByText('m2')).toBeInTheDocument();

    // Exports the list shown.
    await userEvent.click(screen.getByRole('button', { name: /export/i }));
    const exported = h.exportXlsx.mock.calls[0]?.[0] as Array<{ workUnit: string }>;
    expect(exported.map((r) => r.workUnit)).toEqual(['m2']);
  });
});
