/**
 * #2478: the search filters the page's rows in the browser, so each typed character used to filter
 * and repaint every row before the character itself was painted. The filter now runs on the deferred
 * search value: a keystroke's urgent render keeps the rows it had, and the narrowed rows land in the
 * interruptible deferred render.
 *
 * Measurement conditions: jsdom, desktop table branch. `test/dataTableProbe.tsx` records what the
 * page hands the shared table and counts the rows it paints.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { paints, tableProbe, typeKeystrokes } from '@/test/dataTableProbe';

vi.mock('@/src/components/templates/table/AutoPagedDataTable', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/src/components/templates/table/AutoPagedDataTable')>();
  const { probeUiModule } = await import('@/test/dataTableProbe');
  const probe = probeUiModule({ DataTable: actual.AutoPagedDataTable } as typeof import('@/src/components/templates/table'));
  return { ...actual, AutoPagedDataTable: probe.DataTable };
});

// ── Repository-seam-backed hooks are mocked; the page is the unit under test (mirrors Journals.test.tsx). ──
const h = vi.hoisted(() => ({
  list: { data: undefined as unknown, isPending: false, isError: false, refetch: vi.fn() },
  details: {} as Record<string, unknown>,
  setup: { data: { tier: 'odoo', desk_journal_id: '7', needs_desk_journal: false } as unknown },
  saveDraft: vi.fn(), submit: vi.fn(), approve: vi.fn(), returnToMaker: vi.fn(), reverse: vi.fn(), post: vi.fn(),
  me: 'u-other',
  role: 'Finance' as Role,
  mayApprove: undefined as boolean | undefined,
}));
const mutation = (fn: (...a: unknown[]) => unknown) => ({ mutateAsync: fn, isPending: false });
vi.mock('@/src/hooks/useJournals', () => ({
  useJournals: () => h.list,
  useJournal: (id: string | null) => ({ data: id ? h.details[id] : undefined, isPending: id !== null && !(id in h.details), isError: false, refetch: vi.fn() }),
  useJournalLedgerSetup: () => h.setup,
  useMayApproveJournal: () => ({ data: h.mayApprove }),
  useSaveJournalDraft: () => mutation(h.saveDraft),
  useSubmitJournal: () => mutation(h.submit),
  useApproveJournal: () => mutation(h.approve),
  useReturnJournal: () => mutation(h.returnToMaker),
  useRequestJournalReversal: () => mutation(h.reverse),
  usePostJournal: () => mutation(h.post),
}));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [], isPending: false, isError: false }) }));
vi.mock('@/src/hooks/useOrgCurrency', () => ({ useOrgCurrency: () => 'IDR' }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-11-15' }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: h.me, org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));

import JournalsPage from './Journals';

/** 60 journals. Even rows are fees and odd rows are costs; each memo carries its zero-padded number. */
const journals = (count = 60) => Array.from({ length: count }, (_, index) => {
  const number = String(index + 1).padStart(3, '0');
  return {
    origin: 'pmo', id: `j-${number}`, kind: 'fee', date: '2026-11-10',
    memo: `${index % 2 === 0 ? 'Fee' : 'Cost'} note ${number}`, status: 'submitted',
    maker_id: 'u-maker', approver_id: null, ledger_name: null, external_record_id: null, posted_date: null,
    held_reason: null, return_reason: null, reverses_journal_id: null, total: '25000.00',
  };
});

beforeEach(() => {
  tableProbe.reset();
  h.list = { data: journals(), isPending: false, isError: false, refetch: vi.fn() };
});

describe('Journals — typing in the search (#2478)', () => {
  it('each keystroke keeps the rows it had and paints none; the filter runs on the deferred search value', async () => {
    render(<MemoryRouter><ToastProvider><JournalsPage /></ToastProvider></MemoryRouter>);
    const input = screen.getByRole('searchbox', { name: /search journals/i });
    expect(await screen.findByRole('button', { name: 'Open Fee note 001' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Cost note 002' })).toBeInTheDocument();

    const typed = await typeKeystrokes(input, 'Cost');

    console.info(`[perf #2478] 4 keystrokes (60 journals): firstRenderPaints=${JSON.stringify(typed.firstRenderPaints)} burst=${JSON.stringify(paints(typed.renders))}`);
    // No keystroke's urgent render runs the filter or paints a row.
    expect(typed.firstRenderKeptRows).toEqual([true, true, true, true]);
    expect(typed.firstRenderPaints).toEqual([0, 0, 0, 0]);
    // The deferred renders apply the filter.
    expect(typed.renders.some((tableRender) => !tableRender.sameRows)).toBe(true);
    expect(input).toHaveValue('Cost');
    expect(screen.getByRole('button', { name: 'Open Cost note 002' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Fee note 001' })).not.toBeInTheDocument();
  }, 40_000); // The fixture's renders are the cost, not the assertions (see TasksTab.renderBail.test.tsx).
});
