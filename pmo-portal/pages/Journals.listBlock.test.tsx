import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';

/**
 * #3286 role-job test — Journals, job role Finance Officer.
 *
 * The desk drafts the month's journals: find one by its memo, narrow the dates, and take the month's list
 * away as a file.
 */

const h = vi.hoisted(() => ({
  mutation: () => ({ mutateAsync: () => undefined, isPending: false }),
  list: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  setup: { data: { tier: 'odoo', desk_journal_id: '7', needs_desk_journal: false } as unknown },
  listArgs: [] as unknown[][],
  exportXlsx: vi.fn(async () => undefined),
}));

vi.mock('@/src/hooks/useJournals', () => ({
  useJournals: (from: string, to: string) => { h.listArgs.push([from, to]); return h.list; },
  useJournal: () => ({ data: undefined, isPending: false, isError: false, refetch: vi.fn() }),
  useJournalLedgerSetup: () => h.setup,
  useMayApproveJournal: () => ({ data: undefined }),
  useSaveJournalDraft: h.mutation,
  useSubmitJournal: h.mutation,
  useApproveJournal: h.mutation,
  useReturnJournal: h.mutation,
  useRequestJournalReversal: h.mutation,
  usePostJournal: h.mutation,
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-15' }));
vi.mock('@/src/components/export/useExport', () => ({ useExport: () => ({ exportXlsx: h.exportXlsx, busy: false }) }));
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole: 'Finance', effectiveRole: 'Finance' }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({
    currentUser: { id: 'u-finance', org_id: 'org-1', built_in_role: 'finance_officer' },
    role: 'Finance',
  }),
}));

import JournalsPage from './Journals';

const journal = (over: Record<string, unknown> = {}) => ({
  origin: 'pmo', id: 'j1', kind: 'fee', date: '2026-11-10', memo: 'Bank fee November', status: 'submitted',
  maker_id: 'u-finance', approver_id: null, ledger_name: null, external_record_id: null, posted_date: null,
  held_reason: null, return_reason: null, reverses_journal_id: null, total: '25000.00', ...over,
});

const LocationProbe = () => <output data-testid="location">{useLocation().search}</output>;

const mount = () => render(
  <MemoryRouter>
    <ToastProvider>
      <LocationProbe />
      <JournalsPage />
    </ToastProvider>
  </MemoryRouter>,
);

const stubWideViewport = () => {
  // The assembled block switches to its compact toolbar below 1280px; a real desktop is assumed here.
  vi.stubGlobal('matchMedia', vi.fn((media: string) => ({
    matches: true,
    media,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })));
};

beforeEach(() => {
    stubWideViewport();
  h.listArgs.length = 0;
  h.exportXlsx.mockClear();
  h.list = {
    data: [
      journal(),
      journal({ id: 'j2', kind: 'accrual', memo: 'Payroll run November', total: '900000.00', date: '2026-11-05', status: 'draft' }),
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  };
});

describe('a Finance Officer runs the journals list', () => {
  it('finds a journal by its memo and narrows the month with the date range', async () => {
    mount();
    expect(await screen.findByText('Bank fee November')).toBeInTheDocument();
    expect(screen.getByText('Payroll run November')).toBeInTheDocument();
    expect(within(screen.getByTestId('list-page-toolbar')).getByTestId('list-page-count')).toHaveTextContent('2 journals');
    expect(within(screen.getByTestId('list-page-header')).queryByTestId('list-page-count')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Search journals'), 'payroll');
    expect(screen.queryByText('Bank fee November')).not.toBeInTheDocument();
    expect(screen.getByText('Payroll run November')).toBeInTheDocument();

    await userEvent.clear(screen.getByLabelText('Search journals'));
    const from = screen.getByLabelText('From');
    fireEvent.change(from, { target: { value: '2026-11-05' } });
    await waitFor(() => expect(h.listArgs.at(-1)).toEqual(['2026-11-05', '2026-11-30']));
  });

  it('groups journals and opens the chosen record', async () => {
    mount();
    await screen.findByText('Bank fee November');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: /group by/i }), 'status');
    expect(within(screen.getByRole('table')).getByRole('button', { name: /submitted/i })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Open Bank fee November' }));
    expect(screen.getByTestId('location')).toHaveTextContent('open=j1');
  });

  it('pages a long month without removing records from the export', async () => {
    h.list.data = Array.from({ length: 51 }, (_, i) => journal({ id: `j${i}`, memo: `Journal ${String(i).padStart(2, '0')}` }));
    mount();
    expect(await screen.findByText('Journal 00')).toBeInTheDocument();
    expect(screen.queryByText('Journal 50')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByText('Journal 50')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    expect((h.exportXlsx.mock.calls[0] as unknown as [unknown[]])[0]).toHaveLength(51);
  });

  it('takes the month’s journals away as a file', async () => {
    mount();
    await screen.findByText('Bank fee November');
    // The block keeps ONE Export & import menu in the header.
    await userEvent.click(screen.getByRole('button', { name: /export & import/i }));
    await userEvent.click(await screen.findByRole('button', { name: /^export$/i }));
    await waitFor(() => expect(h.exportXlsx).toHaveBeenCalledTimes(1));
    const [rows, columns, entity] = h.exportXlsx.mock.calls[0] as unknown as [Array<{ id: string }>, Array<{ key: string; exportValue?: (row: unknown) => unknown }>, string];
    expect(entity).toBe('Journals');
    expect(rows.map((row) => row.id)).toEqual(['j1', 'j2']);
    // The kind and the status are on the table and must be in the file, not blank cells.
    const byKey = Object.fromEntries(columns.map((column) => [column.key, column]));
    expect(byKey.kind.exportValue?.(rows[0])).toBeTruthy();
    expect(byKey.status.exportValue?.(rows[0])).toBeTruthy();
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
