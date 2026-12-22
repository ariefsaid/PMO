import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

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


const tree = () => <MemoryRouter><ToastProvider><JournalsPage /></ToastProvider></MemoryRouter>;


beforeEach(() => {
  h.list = { data: [journal(), journal({ id: 'j2', memo: 'Site rent December' })], isPending: false, isError: false, refetch: vi.fn() };
});

describe('Journals list picture', () => {
  it('opens on every journal in the range with the total as the count', () => {
    render(tree());
    expect(screen.getByTestId('list-page-count')).toHaveTextContent(/^2 journals$/);
    expect(screen.getByText('Bank fee November')).toBeInTheDocument();
    expect(screen.getByText('Site rent December')).toBeInTheDocument();
  });

  it('says no journals in these dates and offers New journal when the range is empty', () => {
    h.list = { ...h.list, data: [] };
    render(tree());
    expect(screen.getByText('No journals in these dates')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'New journal' }).length).toBeGreaterThan(1);
    expect(screen.queryByRole('button', { name: 'Clear all filters' })).not.toBeInTheDocument();
  });

  it('names the filters when none match and clears the search in one step', async () => {
    render(tree());
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search journals' }), 'zzz');
    expect(screen.getByText('No journals match these filters.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByText('Bank fee November')).toBeInTheDocument();
  });

  it('reads the no-match line in Indonesian', async () => {
    render(<BahasaProvider namespaces={['ui', 'journals']}>{tree()}</BahasaProvider>);
    await userEvent.type(screen.getByRole('searchbox'), 'zzz');
    expect(screen.getByText('Tidak ada jurnal yang cocok dengan filter ini.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hapus semua filter' })).toBeInTheDocument();
  });
});
