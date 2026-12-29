import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { resetActiveLocale, setActiveLocale } from '@/src/lib/locale/activeLocale';
import { pickOption, optionNames } from '@/src/test/pickCombobox';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import i18n from '@/src/lib/i18n';
import stockId from '@/public/locales/id/stock.json';

const q = (data: unknown, over: Record<string, unknown> = {}) => ({ data, isPending: false, isError: false, refetch: vi.fn(), ...over });
const h = vi.hoisted(() => ({
  role: 'Project Manager' as string,
  list: null as unknown, counts: null as unknown,
  create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false }, archive: { mutateAsync: vi.fn(), isPending: false },
  filter: null as unknown, items: null as unknown, units: null as unknown,
  allItemCalls: [] as Array<boolean | undefined>, byIdsCalls: [] as string[][],
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => (action: string) => (action === 'view' ? true : h.role !== 'Engineer') }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/components/stock/StockTabs', () => ({ StockTabs: () => null }));
vi.mock('@/src/hooks/useUsageStandards', () => ({
  useUsageStandards: (f: unknown) => { h.filter = f; return h.list; },
  useStandardMatchCounts: () => h.counts,
  useUsageStandardMutations: () => ({ create: h.create, update: h.update, archive: h.archive }),
}));
const CATALOGUE = [{ id: 'i1', code: 'ROD', name: 'Welding rod', unit_id: 'u1', archived_at: null }, { id: 'i2', code: 'OLD', name: 'Retired', unit_id: 'u1', archived_at: '2026-01-01' }];
vi.mock('@/src/hooks/useStock', () => ({
  useStockItems: (_all?: unknown, opts?: { enabled?: boolean }) => { h.allItemCalls.push(opts?.enabled); return h.items ?? q(CATALOGUE); },
  useStockItemsByIds: (ids: string[]) => { h.byIdsCalls.push(ids); return h.items ?? q(CATALOGUE.filter((i) => ids.includes(i.id))); },
  useStockUnits: () => h.units ?? q([{ id: 'u1', code: 'KG' }]),
}));

import UsageStandards from './UsageStandards';

const std = (over: Record<string, unknown> = {}) => ({ id: 's1', itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: 'WLD', qtyPerUnit: '0.050000', marginPct: '10.00', archivedAt: null, ...over });
const renderPage = () => render(<MemoryRouter><ToastProvider><UsageStandards /></ToastProvider></MemoryRouter>);
const renderPageAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><ToastProvider><UsageStandards /></ToastProvider></MemoryRouter>);

beforeEach(async () => {
  await i18n.changeLanguage('en');
  h.role = 'Project Manager';
  h.items = null; h.units = null; h.allItemCalls = []; h.byIdsCalls = [];
  h.list = q({ rows: [std(), std({ id: 's2', workUnit: 'm2', boqCodePrefix: null, qtyPerUnit: '0.3', marginPct: '0.00' })], total: 2 });
  h.counts = q({ s1: 3, s2: 0 });
  h.create.mutateAsync = vi.fn().mockResolvedValue(undefined);
  h.update.mutateAsync = vi.fn().mockResolvedValue(undefined);
  h.archive.mutateAsync = vi.fn().mockResolvedValue(undefined);
});

describe('usage standards screen (#2577)', () => {
  it('shows one matching line without suggesting a second match', () => {
    h.counts = q({ s1: 1, s2: 0 });
    renderPage();
    expect(screen.getByText('1 line')).toBeInTheDocument();
  });

  it('FR-CUS-004 lists each standard with its item, unit, prefix, quantity in the item unit, margin and how many live lines it matches', () => {
    renderPage();
    const row = screen.getAllByRole('row').find((r) => within(r).queryByText('dia-inch'))!;
    expect(within(row).getByText('ROD')).toBeInTheDocument();
    expect(within(row).getByText(/starts with WLD/)).toBeInTheDocument();
    expect(within(row).getByText(/0\.05 KG/)).toBeInTheDocument();
    expect(within(row).getByText('10%')).toBeInTheDocument();
    expect(within(row).getByText('3 lines')).toBeInTheDocument();
  });

  it('#2445 prints the unit in the language of the screen, in the list', async () => {
    i18n.addResourceBundle('id', 'stock', stockId, true, true);
    await i18n.changeLanguage('id');
    onTestFinished(async () => { await i18n.changeLanguage('en'); });
    h.units = q([{ id: 'u1', code: 'bag' }]);
    renderPage();
    expect(screen.getByText(/0,05 sak|0\.05 sak/)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\bbag\b/);
  });

  it('FR-CUS-004 a standard that matches no live line says so (the symptom of a mistyped work unit)', () => {
    renderPage();
    const row = screen.getAllByRole('row').find((r) => within(r).queryByText('m2'))!;
    expect(within(row).getByText('No lines')).toBeInTheDocument();
    expect(within(row).getByText('any line')).toBeInTheDocument();
  });

  it('names the rows from the items they use and leaves the whole catalogue unread until the form opens (#3757)', async () => {
    renderPage();
    expect(h.byIdsCalls.at(-1)).toEqual(['i1', 'i1']);
    expect(h.allItemCalls.length).toBeGreaterThan(0);
    expect(h.allItemCalls.every((enabled) => enabled === false)).toBe(true);
    h.allItemCalls = [];
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    expect(h.allItemCalls.at(-1)).toBeUndefined();
  });

  it('FR-CUS-004 an unavailable match count is said, never shown as zero', () => {
    h.counts = q(undefined, { isError: true });
    renderPage();
    expect(screen.getAllByText('Unavailable').length).toBeGreaterThan(0);
    expect(screen.queryByText('No lines')).not.toBeInTheDocument();
  });

  it('FR-CUS-004 the filters feed the list query and start again at page one (#3285: they are chips now)', async () => {
    renderPage();
    expect(h.filter).toMatchObject({ includeArchived: false, page: 0 });
    // A chip writes the page's URL working set, and the list read takes it from there.
    renderPageAt('/stock/usage-standards?unit=d');
    await vi.waitFor(() => expect(h.filter).toMatchObject({ workUnit: 'd', page: 0 }));
    expect(screen.getAllByRole('button', { name: /^Add filter$/ }).length).toBeGreaterThan(0);
    expect(document.querySelector('[data-slot="filter-chip"]')).not.toBeNull();
  });

  it('AC-CUS-011 an Engineer reads the list but has no way to add, edit or archive', () => {
    h.role = 'Engineer';
    renderPage();
    expect(screen.getByText('dia-inch')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New standard' })).not.toBeInTheDocument();
  });

  it('FR-CUS-001 a writer adds a standard: the typed decimals reach the repository as typed', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    await pickOption(screen.getByLabelText(/^Consumable/), /Welding rod/);
    await userEvent.type(screen.getByLabelText(/^Unit of work/), 'dia-inch');
    await userEvent.type(screen.getByLabelText(/^Quantity per unit of work/), '0.05');
    await userEvent.type(screen.getByLabelText('Waste margin %'), '10');
    await userEvent.click(screen.getByRole('button', { name: 'Add standard' }));
    expect(h.create.mutateAsync).toHaveBeenCalledWith({ itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: null, qtyPerUnit: '0.05', marginPct: '10' });
  });

  it.each([['id-ID', '0,05', '12,5', '0.05', '12.5'], ['en-US', '0.05', '12.5', '0.05', '12.5'], ['id-ID', '1.000', '10', '1000', '10']])('%s: quantity "%s" and margin "%s" are saved as %s and %s', async (numberLocale, qty, margin, qtyPosted, marginPosted) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    await pickOption(screen.getByLabelText(/^Consumable/), /Welding rod/);
    await userEvent.type(screen.getByLabelText(/^Unit of work/), 'dia-inch');
    await userEvent.type(screen.getByLabelText(/^Quantity per unit of work/), qty);
    await userEvent.type(screen.getByLabelText('Waste margin %'), margin);
    await userEvent.click(screen.getByRole('button', { name: 'Add standard' }));
    expect(h.create.mutateAsync).toHaveBeenCalledWith({ itemId: 'i1', workUnit: 'dia-inch', boqCodePrefix: null, qtyPerUnit: qtyPosted, marginPct: marginPosted });
  });

  it.each([['id-ID', '0.05', '10'], ['en-US', '0,05', '10'], ['id-ID', '1', '12.5'], ['en-US', '1', '12,5']])('%s: quantity "%s" with margin "%s" in the other convention is refused', async (numberLocale, qty, margin) => {
    setActiveLocale({ locale: numberLocale === 'id-ID' ? 'id' : 'en', numberLocale, timezone: 'Asia/Jakarta' });
    onTestFinished(() => resetActiveLocale());
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    await pickOption(screen.getByLabelText(/^Consumable/), /Welding rod/);
    await userEvent.type(screen.getByLabelText(/^Unit of work/), 'dia-inch');
    await userEvent.type(screen.getByLabelText(/^Quantity per unit of work/), qty);
    await userEvent.type(screen.getByLabelText('Waste margin %'), margin);
    await userEvent.click(screen.getByRole('button', { name: 'Add standard' }));
    expect(h.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-CUS-014 an archived item is not offered for a new standard', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    const options = await optionNames(screen.getByLabelText(/^Consumable/));
    expect(options.join('|')).toContain('ROD');
    expect(options.join('|')).not.toContain('OLD');
  });

  it('FR-CUS-001 a quantity of zero is refused in the form before it is sent', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    await pickOption(screen.getByLabelText(/^Consumable/), /Welding rod/);
    await userEvent.type(screen.getByLabelText(/^Unit of work/), 'm');
    await userEvent.type(screen.getByLabelText(/^Quantity per unit of work/), '0');
    await userEvent.click(screen.getByRole('button', { name: 'Add standard' }));
    expect(h.create.mutateAsync).not.toHaveBeenCalled();
    expect(await screen.findAllByText(/above zero/)).not.toHaveLength(0);
  });

  it('AC-CUS-003 a duplicate refusal is explained on the form, not as a generic failure', async () => {
    h.create.mutateAsync = vi.fn().mockRejectedValue(Object.assign(new Error('duplicate key value violates unique constraint'), { code: '23505' }));
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'New standard' }));
    await pickOption(screen.getByLabelText(/^Consumable/), /Welding rod/);
    await userEvent.type(screen.getByLabelText(/^Unit of work/), 'dia-inch');
    await userEvent.type(screen.getByLabelText(/^Quantity per unit of work/), '1');
    await userEvent.click(screen.getByRole('button', { name: 'Add standard' }));
    expect(await screen.findByText(/already exists/)).toBeInTheDocument();
  });

  it('FR-CUS-001 a failed list read is an error with a retry, never an empty list', () => {
    h.list = q(undefined, { isError: true });
    renderPage();
    expect(screen.getByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
    expect(screen.queryByText('No usage standards yet')).not.toBeInTheDocument();
  });

  it('an empty list invites the first standard', () => {
    h.list = q({ rows: [], total: 0 });
    renderPage();
    expect(screen.getByText('No usage standards yet')).toBeInTheDocument();
  });

  describe('recovery (#3546)', () => {
    const retryBtn = () => screen.getByRole('button', { name: /retry|try again/i });

    it('a failed list read retries only the list, once, even when pressed twice', async () => {
      const refetch = vi.fn(() => new Promise(() => {}));
      h.list = q(undefined, { isError: true, refetch });
      h.counts = q({}); const counts = h.counts as { refetch: ReturnType<typeof vi.fn> };
      renderPage();
      await userEvent.dblClick(retryBtn());
      expect(refetch).toHaveBeenCalledTimes(1);
      expect(counts.refetch).not.toHaveBeenCalled();
    });

    it('a failed lookup retries only that lookup', async () => {
      const refetch = vi.fn().mockResolvedValue(undefined);
      h.units = q(undefined, { isError: true, refetch });
      const list = h.list as { refetch: ReturnType<typeof vi.fn> };
      renderPage();
      await userEvent.click(retryBtn());
      expect(refetch).toHaveBeenCalledTimes(1);
      expect(list.refetch).not.toHaveBeenCalled();
    });

    it('a read that is already fetching is not requested again', async () => {
      const refetch = vi.fn();
      h.list = q(undefined, { isError: true, isFetching: true, refetch });
      renderPage();
      await userEvent.click(retryBtn());
      expect(refetch).not.toHaveBeenCalled();
    });

    it('failed match counts keep the rows and the search, and offer a retry of the counts alone', async () => {
      const refetch = vi.fn().mockResolvedValue(undefined);
      h.counts = q(undefined, { isError: true, refetch });
      const list = h.list as { refetch: ReturnType<typeof vi.fn> };
      renderPageAt('/stock/usage-standards?unit=dia');
      await userEvent.type(screen.getByRole('searchbox'), 'ROD');
      expect(screen.getByText('dia-inch')).toBeInTheDocument();
      expect(screen.getByRole('searchbox')).toHaveValue('ROD');
      expect(h.filter).toMatchObject({ workUnit: 'dia' });
      const retry = screen.getByRole('button', { name: 'Retry match counts' });
      expect(retry.closest('[role="alert"]')).not.toBeNull();
      await userEvent.click(retry);
      expect(refetch).toHaveBeenCalledTimes(1);
      expect(list.refetch).not.toHaveBeenCalled();
    });

    it('a second press of the counts retry while it runs sends nothing more', async () => {
      const refetch = vi.fn(() => new Promise(() => {}));
      h.counts = q(undefined, { isError: true, refetch });
      renderPage();
      await userEvent.dblClick(screen.getByRole('button', { name: 'Retry match counts' }));
      expect(refetch).toHaveBeenCalledTimes(1);
    });

    it('announces a match lookup failure and keeps the updating action focusable while busy', async () => {
      const refetch = vi.fn();
      h.counts = q(undefined, { isError: true, isFetching: true, refetch });
      renderPage();
      const busy = screen.getByRole('button', { name: 'Trying again…' });
      expect(busy).toHaveAttribute('aria-disabled', 'true');
      busy.focus();
      await userEvent.keyboard('{Enter}');
      expect(busy).toHaveFocus();
      expect(refetch).not.toHaveBeenCalled();
    });

    it('pending counts are not a confirmed zero', () => {
      h.counts = q(undefined, { isPending: true });
      renderPage();
      expect(screen.queryByText('No lines')).not.toBeInTheDocument();
      expect(screen.queryByText('Unavailable')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry match counts' })).not.toBeInTheDocument();
    });

    it('recovered counts show the figures and drop the notice', () => {
      renderPage();
      expect(screen.getByText('3 lines')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry match counts' })).not.toBeInTheDocument();
    });
  });
});
