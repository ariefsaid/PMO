import { describe, it, expect, vi, beforeEach } from 'vitest';
import { createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { formatCurrency } from '@/src/lib/format';
import { addBuilderFilter } from './__tests__/projectFilterBuilder.helpers';
// The DOM matchers collapse NBSP to a space; Intl emits NBSP between code and digits.
const money = (v: number, c: string) => formatCurrency(v, c).replace(/\u00a0/g, ' ');

const mockNavigate = vi.fn();
vi.mock('react-router', async (importOriginal) => {
  const real = await importOriginal<typeof import('react-router')>();
  return { ...real, useNavigate: () => mockNavigate };
});
const h = vi.hoisted(() => ({
  listSpy: vi.fn(),
  list: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  filteredList: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  dynamicFilters: false,
  aging: { data: { rows: [] as unknown[], truncated: false }, isPending: false, isError: false, refetch: vi.fn() },
  totals: { data: {} as Record<string, unknown>, isPending: false, isError: false, refetch: vi.fn() },
  own: { data: { rows: [] as unknown[], truncated: false } as unknown, isPending: false, isError: false, refetch: vi.fn() },
  create: { mutateAsync: vi.fn(), isPending: false },
  capture: { capture: vi.fn(), cleanupUnlinkedAttachment: vi.fn(), recovery: null as null | Record<string, unknown>, progress: null as number | null },
}));
vi.mock('@/src/hooks/useExpenseClaims', async () => {
  const { asPagedQuery } = await import('@/src/test/pagedQueryMock');
  return {
    useExpenseClaimPages: (filters: unknown) => { h.listSpy(filters); return asPagedQuery(h.dynamicFilters && Object.keys(filters as Record<string, unknown>).length > 0 ? h.filteredList : h.list); },
    useExpenseAdvanceAging: () => h.aging,
    useExpenseAdvanceAgingTotals: () => h.totals,
    useOwnExpenseAdvances: () => h.own,
    useExpenseClaimMutations: () => ({ create: h.create }),
  };
});
vi.mock('@/src/hooks/useExpenseCapture', async () => {
  const ReactModule = await import('react');
  return {
    useExpenseCapture: () => {
      const [recovery, setRecovery] = ReactModule.useState(h.capture.recovery);
      const capture = async (input: unknown) => {
        try { return await h.capture.capture(input); }
        catch (error) { setRecovery(h.capture.recovery); throw error; }
      };
      return { ...h.capture, recovery, capture };
    },
  };
});
vi.mock('@/src/hooks/useProjectSearch', () => ({ useProjectSearch: () => ({ rows: [{ id: 'p1', name: 'Harbour Upgrade', short_name: 'North Terminal', code: null }], status: 'ready', onQueryChange: vi.fn(), onOpenChange: vi.fn(), onRetry: vi.fn(), hasMore: false, onLoadMore: vi.fn() }) }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p1', name: 'Harbour Upgrade', short_name: 'North Terminal' }] }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) }));

vi.mock('@/src/hooks/useImprest', () => ({ useImprestFloatChoices: () => ({ data: [] }) }));

/** AC2 at PAGE level (#2102): the real `DataTable` with every cell wrapped in a render tally. */
const dataTableCells = vi.hoisted(() => ({ cells: [] as string[] }));
vi.mock('@/src/components/templates/table/DataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/table/DataTable')>();
  const { countingDataTable } = await import('@/src/components/templates/table/__tests__/helpers/countingDataTable');
  return { ...actual, DataTable: countingDataTable(actual.DataTable, dataTableCells.cells) };
});

import ExpenseClaims from './ExpenseClaims';

vi.mock('@/src/hooks/useExpensePostingReadiness', () => ({ useExpensePostingReadiness: () => ({ state: 'ready', retry: vi.fn() }) }));

const ROW = {
  id: 'c1', claim_number: 'EXP-2610060001', kind: 'claim', title: 'Site visit', claimant: { full_name: 'Budi Field' },
  project: { name: 'Harbour Upgrade' }, budget_category: 'Special expenses', amount: 750000, currency: 'IDR', status: 'Submitted',
};
const renderPage = (initialPath = '/expenses') => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter initialEntries={[initialPath]}><ToastProvider><ExpenseClaims /></ToastProvider></MemoryRouter></QueryClientProvider>);

function CurrentPath() {
  const location = useLocation();
  return <output data-testid="current-path">{location.pathname}</output>;
}

const renderRoutedPage = (initialPath = '/expenses') => render(
  <MemoryRouter initialEntries={[initialPath]}>
    <CurrentPath />
    <ToastProvider><ExpenseClaims /></ToastProvider>
  </MemoryRouter>,
);

beforeEach(() => {
  mockNavigate.mockClear();
  h.listSpy.mockClear();
  h.list.isError = false;
  h.list.refetch = vi.fn();
  h.create.mutateAsync.mockReset();
  h.capture.capture.mockReset();
  h.capture.cleanupUnlinkedAttachment.mockReset();
  h.capture.recovery = null;
  h.list.data = { rows: [ROW], truncated: false };
  h.filteredList.data = { rows: [], truncated: false };
  h.dynamicFilters = false;
});

describe('ExpenseClaims page', () => {
  it('R2-P1b #7 shows the exact transaction amount in the claims list', () => {
    h.list.data = {
      rows: [{ ...ROW, amount: 12.5, currency: 'USD' }],
      truncated: false,
    };
    renderPage();

    const row = screen.getByRole('row', { name: /Site visit/ });
    expect(within(row).getByText('$12.50')).toBeInTheDocument();
    expect(within(row).queryByText('$13')).not.toBeInTheDocument();
  });

  it.each([
    ['below the wide step: under the title only, with no Number column', false, 1],
    ['from the wide step: in its column, and hidden under the title', true, 2],
  ])('says the claim number once %s', (_case, wide, copies) => {
    const real = window.matchMedia;
    const matchMedia = vi.spyOn(window, 'matchMedia').mockImplementation((query) => (query.includes('1536px') ? { ...real(query), matches: wide } : real(query)));
    renderPage();
    const found = within(screen.getByRole('row', { name: /Site visit/ })).getAllByText(/EXP-2610060001/);
    expect(found).toHaveLength(copies);
    expect(found.filter((el) => el.closest('[class~="2xl:hidden"]'))).toHaveLength(1);
    matchMedia.mockRestore();
  });

  it('shows the claim type under the title only where the Type column is hidden', () => {
    renderPage();
    const row = screen.getByRole('row', { name: /Site visit/ });
    const copies = within(row).getAllByText(/Expense claim/);
    expect(copies).toHaveLength(2);
    expect(copies.filter((el) => el.closest('[class~="xl:hidden"]'))).toHaveLength(1);
  });

  it('AC-EXP-060 lists records with number, claimant, project, amount and status', () => {
    renderPage();
    const row = screen.getByRole('row', { name: /Site visit/ });
    expect(within(row).getAllByText('EXP-2610060001').length).toBeGreaterThan(0);
    expect(within(row).getByText('Budi Field')).toBeInTheDocument();
    expect(within(row).getByText('Harbour Upgrade')).toBeInTheDocument();
    expect(within(row).getByText(money(750000, 'IDR'))).toBeInTheDocument();
    expect(within(row).getByText('Submitted')).toBeInTheDocument();
  });

  it('AC-3287 groups the expense collection by claim or advance type', async () => {
    const user = userEvent.setup();
    h.list.data = { rows: [ROW, { ...ROW, id: 'c2', kind: 'advance', title: 'Travel advance' }], truncated: false };
    renderPage();

    await user.selectOptions(screen.getByRole('combobox', { name: 'Group by' }), 'kind');

    expect(screen.getByRole('button', { name: /Expense claim/ })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: /Cash advance/ })).toHaveAttribute('aria-expanded', 'true');
  });

  it('AC-EXP-060 opens a claim from its accessible row action', async () => {
    renderPage();
    const link = screen.getByRole('link', { name: 'Open Site visit' });
    expect(link).toHaveAttribute('href', '/expenses/c1');
    await userEvent.click(link);
    expect(mockNavigate).toHaveBeenCalledWith('/expenses/c1');
  });

  it('AC-EXP-060 retries a failed expense-list read', async () => {
    h.list.isError = true;
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(h.list.refetch).toHaveBeenCalledTimes(1);
  });

  it('keeps New claim reachable when the list has no claims', async () => {
    h.list.data = { rows: [], truncated: false };
    renderPage();
    await userEvent.click(screen.getAllByRole('button', { name: 'New claim' })[0]);
    expect(mockNavigate).toHaveBeenCalledWith('/expenses/new');
  });

  it('keeps Request advance available when the list has no claims', async () => {
    h.list.data = { rows: [], truncated: false };
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Request advance' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('#2956 an empty list offers New claim once, in its empty state; a filter with no match leaves it in the header', async () => {
    h.list.data = { rows: [], truncated: false };
    const { unmount } = renderPage();
    expect(screen.queryByRole('link', { name: 'New claim' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'New claim' }));
    expect(mockNavigate).toHaveBeenCalledOnce();
    expect(mockNavigate).toHaveBeenCalledWith('/expenses/new');
    unmount();

    renderPage('/expenses?status=Rejected');
    expect(screen.getByRole('link', { name: 'New claim' })).toHaveAttribute('href', '/expenses/new');
    expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
  });

  it('ruling 2: keeps the empty state inside the expense list card surface', () => {
    h.list.data = { rows: [], truncated: false };
    renderPage();
    expect(screen.getByText('No expenses here yet').closest('[data-slot="card"]')).toBeInTheDocument();
  });

  it('W7: Clear filters is keyboard reachable and restores rows from a filtered empty state', async () => {
    h.dynamicFilters = true;
    renderPage('/expenses?status=Rejected');

    const clear = screen.getByRole('button', { name: 'Clear all filters' });
    clear.focus();
    expect(clear).toHaveFocus();
    await userEvent.keyboard('{Enter}');

    expect(await screen.findByRole('row', { name: /Site visit/ })).toBeInTheDocument();
    expect(h.listSpy).toHaveBeenLastCalledWith({});
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('move 2: hides table headers until expense rows exist', () => {
    h.list.data = { rows: [], truncated: false };
    renderPage();
    expect(screen.queryByRole('columnheader')).not.toBeInTheDocument();
  });

  it('AC-002 #1325: the project column leads with the short name and titles the contractual one', () => {
    h.list.data = { rows: [{ ...ROW, project: { name: 'Harbour Upgrade', short_name: 'Harbour' } }], truncated: false };
    renderPage();
    const row = screen.getByRole('row', { name: /Site visit/ });
    expect(within(row).getByTitle('Harbour Upgrade')).toHaveTextContent('Harbour');
  });

  it('AC-002 #1325: advance request project options show the short name only', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: /request advance/i }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox', { name: /project/i }));
    const option = await screen.findByRole('option', { name: /North Terminal/ });
    // The option leads with the short name; the contractual title is only its secondary line.
    expect(option.textContent?.startsWith('North Terminal')).toBe(true);
  });

  it('AC-EXP-060 the Special expenses filter queries by that category', async () => {
    const user = userEvent.setup();
    renderPage();
    await addBuilderFilter(user, 'Budget category', { value: 'Special expenses' });
    expect(h.listSpy).toHaveBeenLastCalledWith({ budgetCategory: 'Special expenses' });
  });

  it('AC-EXP-060 New claim opens the full-page create route', async () => {
    renderRoutedPage();
    const link = screen.getByRole('link', { name: 'New claim' });
    expect(link).toHaveAttribute('href', '/expenses/new');
    await userEvent.click(link);
    expect(screen.getByTestId('current-path')).toHaveTextContent('/expenses/new');
    expect(h.capture.capture).not.toHaveBeenCalled();
    expect(h.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-2077 New claim navigates in-app without reloading or creating a claim', () => {
    renderRoutedPage();
    const link = screen.getByRole('link', { name: 'New claim' });
    expect(link).toHaveAttribute('href', '/expenses/new');
    const click = createEvent.click(link, { button: 0 });
    fireEvent(link, click);
    expect(click.defaultPrevented).toBe(true);
    expect(screen.getByTestId('current-path')).toHaveTextContent('/expenses/new');
    expect(h.capture.capture).not.toHaveBeenCalled();
    expect(h.create.mutateAsync).not.toHaveBeenCalled();
  });


  it('AC-EXP-060 an advance cannot be created without an amount', async () => {
    renderPage();
    await userEvent.click(screen.getByRole('button', { name: 'Request advance' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/Title/), 'Trip float');
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeDisabled();
    expect(h.create.mutateAsync).not.toHaveBeenCalled();
  });

  it('AC-EXP-060 says when the list is truncated instead of trimming silently (#843: x of y and the next page)', () => {
    h.list.data = { rows: [ROW], truncated: true };
    (h.list as { total?: number }).total = 201;
    try {
      renderPage();
      expect(screen.getByText('Showing 1 to 1 of 201')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next page' })).toBeInTheDocument();
      expect(screen.queryByText(/Showing the latest/)).not.toBeInTheDocument();
    } finally {
      delete (h.list as { total?: number }).total;
    }
  });

  it.each([
    ['one page', 3, 'Showing 1 to 3 of 3'],
    ['more than one page', 201, 'Showing 1 to 3 of 201'],
  ])('#2401 says how many expenses there are once, at the foot of the list: %s', (_case, total, foot) => {
    h.list.data = { rows: ['c1', 'c2', 'c3'].map((id) => ({ ...ROW, id })), truncated: total > 3 };
    (h.list as { total?: number }).total = total;
    try {
      renderPage();
      expect(screen.getByText(foot)).toBeInTheDocument();
      expect(screen.getAllByText(/^Showing /)).toHaveLength(1);
      expect(screen.queryByText(`${total} expenses`)).toBeNull();
      expect(screen.getByRole('tab', { name: 'All expenses' })).toBeInTheDocument();
    } finally {
      delete (h.list as { total?: number }).total;
    }
  });

  it('AC-S12 readiness disclosure moves with the new full-page create route', async () => {
    renderRoutedPage();
    await userEvent.click(screen.getByRole('link', { name: 'New claim' }));
    expect(screen.getByTestId('current-path')).toHaveTextContent('/expenses/new');
    expect(h.capture.capture).not.toHaveBeenCalled();
  });

  it('AC-PERF-2102: a 200-row page re-rendering for a filter change repaints no cell (its columns are memoised)', async () => {
    h.list.data = {
      rows: Array.from({ length: 200 }, (_, index) => ({
        ...ROW,
        id: `c${index}`,
        claim_number: `EXP-261006${String(index).padStart(4, '0')}`,
        title: `Site visit ${index}`,
      })),
      truncated: false,
    };
    renderPage();
    expect(screen.getAllByRole('row').length).toBeGreaterThan(200);

    dataTableCells.cells.length = 0;
    // The status filter is page state (it re-renders the page and the URL); the rows the mocked
    // hook returns do not change, so not one cell may run again.
    await addBuilderFilter(userEvent.setup(), 'Status', { value: 'Approved' });
    expect(dataTableCells.cells).toEqual([]);
  });
});

describe('#design-1115 phone list reads one claim per row', () => {
  it('a phone row shows what was spent, on what project and its status, without per-row field labels', async () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    try {
      h.list.data = { rows: [{ ...ROW, amount: 12.5, currency: 'USD' }], truncated: false };
      renderPage();
      const open = screen.getByRole('link', { name: 'Open Site visit' });
      expect(open).toHaveAttribute('href', '/expenses/c1');
      expect(within(open).getByText('$12.50')).toBeInTheDocument();
      const card = open.closest('[data-record-row]') as HTMLElement;
      expect(within(card).getByText(/Harbour Upgrade/)).toBeInTheDocument();
      expect(within(card).getByText('Submitted')).toBeInTheDocument();
      expect(screen.queryByText('Claimant')).not.toBeInTheDocument();
      await userEvent.click(open);
      expect(mockNavigate).toHaveBeenCalledWith('/expenses/c1');
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

it('draws no bulk decision line on a list whose rows cannot be selected', () => {
  renderPage();
  expect(screen.queryByText('Bulk decisions are unavailable. Review each item separately.')).not.toBeInTheDocument();
});
