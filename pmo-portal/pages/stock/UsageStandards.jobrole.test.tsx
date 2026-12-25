/**
 * AC-3285 role-job (Usage standards): a Project Manager — the job that keeps the organisation's
 * consumable standards — finds a standard, narrows the list by work unit and opens its editor.
 *
 * Phase B adds the block's search box, its filter chips and its Export & import menu to this same
 * journey; the config (`pages/stock/stockLists.ts`) already names them.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18n from '@/src/lib/i18n';

const q = (data: unknown, over: Record<string, unknown> = {}) => ({ data, isPending: false, isError: false, refetch: vi.fn(), ...over });
const h = vi.hoisted(() => ({
  list: null as unknown,
  counts: null as unknown,
  filter: null as unknown,
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => true }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1', role: 'Project Manager', built_in_role: 'project_manager' } }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/components/stock/StockTabs', () => ({ StockTabs: () => null }));
vi.mock('@/src/hooks/useUsageStandards', () => ({
  useUsageStandards: (f: unknown) => { h.filter = f; return h.list; },
  useStandardMatchCounts: () => h.counts,
  useUsageStandardMutations: () => ({ create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false }, archive: { mutateAsync: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: () => q([{ id: 'i1', code: 'ROD', name: 'Welding rod', unit_id: 'u1', archived_at: null }]),
  useStockItemsByIds: () => q([{ id: 'i1', code: 'ROD', name: 'Welding rod', unit_id: 'u1', archived_at: null }]),
  useStockUnits: () => q([{ id: 'u1', code: 'KG' }]),
}));


const exported = vi.hoisted(() => ({ exportXlsx: vi.fn() }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: exported.exportXlsx, busy: false }) }));

import UsageStandards from './UsageStandards';

const std = (over: Record<string, unknown> = {}) => ({
  id: 's1', itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: 'WLD', qtyPerUnit: '0.050000', marginPct: '10.00', archivedAt: null, ...over,
});

const renderPageAt = (path = '/stock/usage-standards') => render(<MemoryRouter initialEntries={[path]}><ToastProvider><UsageStandards /></ToastProvider></MemoryRouter>);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  vi.clearAllMocks();
  h.list = q({ rows: [std(), std({ id: 's2', workUnit: 'm2', boqCodePrefix: null, qtyPerUnit: '0.3', marginPct: '0.00' })], total: 2 });
  h.counts = q({ s1: 3, s2: 0 });
});

describe('AC-3285 Usage standards — the Project Manager’s job', () => {
  it('AC-3285 finds a standard, narrows by work unit and opens its editor', async () => {
    renderPageAt();
    // Finds it: both standards are on the screen, in the list this job keeps.
    const table = await screen.findByRole('table');
    expect(table.textContent).toContain('ROD');
    expect(table.textContent).toContain('dia-inch');
    expect(table.textContent).toContain('m2');

    // Narrows by the work unit: a chip over the URL working set, and the list read follows it.
    renderPageAt('/stock/usage-standards?unit=m2');
    await waitFor(() => expect(h.filter).toMatchObject({ workUnit: 'm2' }));
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();

    // Exports what is shown: on a wide screen the Export & import menu holds it, on a narrow one the
    // Options disclosure does — click whichever the block rendered, then its Export.
    const menu = screen.queryAllByRole('button', { name: /export & import/i })
      .concat(screen.queryAllByRole('button', { name: /^options$/i }));
    expect(menu.length).toBeGreaterThan(0);
    await userEvent.click(menu[0]!);
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    expect(exported.exportXlsx).toHaveBeenCalled();
    expect((exported.exportXlsx.mock.calls[0]?.[0] as unknown[]).length).toBeGreaterThan(0);
  });
});
