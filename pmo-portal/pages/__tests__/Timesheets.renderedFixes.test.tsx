import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';

const mocks = vi.hoisted(() => ({
  sheets: [] as Array<Record<string, unknown>>,
  projects: [
    { id: 'p1', name: 'MHPMD Package 2', code: 'PRJ-26-0001', status: 'Ongoing Project', client: null, pm: null },
  ] as Array<Record<string, unknown>>,
  projectsError: false,
  orders: [
    { id: 'wo1', wo_number: 'WO-2611270001', title: 'Production Header Line', status: 'Issued' },
    { id: 'wo2', wo_number: 'WO-2611270003', title: 'Pipe Replacement Line', status: 'Issued' },
  ] as Array<Record<string, unknown>>,
  disciplines: [{ id: 'd-pipe', name: 'Piping' }] as Array<{ id: string; name: string }>,
  spkMissing: [] as string[],
  saveMutate: vi.fn(),
}));

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-eng', org_id: 'org-1' }, role: 'Engineer' }),
}));
vi.mock('@/src/auth/impersonation', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/src/auth/impersonation')>();
  return { ...real, useEffectiveRole: () => ({ realRole: 'Engineer', effectiveRole: 'Engineer' }) };
});
vi.mock('@/src/hooks/useTimesheets', () => ({
  useTimesheets: () => ({ data: mocks.sheets, isPending: false, isError: false, refetch: vi.fn() }),
}));
vi.mock('@/src/hooks/useProjects', () => ({
  useProjectPickerOptions: () => ({
    data: mocks.projectsError ? undefined : mocks.projects,
    isPending: false,
    isError: mocks.projectsError,
    refetch: vi.fn(),
  }),
}));
vi.mock('@/src/hooks/useWorkOrders', () => ({
  useProjectWorkOrders: () => ({ data: mocks.orders }),
}));
vi.mock('@/src/hooks/useWorkOrderCosts', () => ({
  useCostDisciplines: () => ({ data: mocks.disciplines }),
}));
vi.mock('@/src/hooks/useTimesheetApproval', () => ({
  useTimesheetMutations: () => ({ submit: { mutate: vi.fn(), isPending: false }, reopen: { mutate: vi.fn(), isPending: false } }),
  useTimesheetsAwaitingApproval: () => ({ data: [], isPending: false, isError: false }),
  useOwnTimesheetPushState: () => ({ data: null, isPending: false, isError: false }),
}));
vi.mock('@/src/hooks/useTimesheetEntries', () => ({
  useTimesheetEntryMutations: () => ({
    saveWeek: { mutate: mocks.saveMutate, mutateAsync: vi.fn(), isPending: false },
    deleteRow: { mutate: vi.fn(), isPending: false },
    isReconciling: false,
    retryDeleteRefresh: vi.fn(),
    reconciledDelete: null,
  }),
}));
vi.mock('@/pages/timesheets/useTimesheetSpkRequirements', () => ({
  useTimesheetSpkRequirements: (_u: unknown, rows: Array<{ rowId: string; projectId: string }>) => ({
    requirements: Object.fromEntries(rows.map((r) => [r.projectId, 'required'])),
    ordersByProject: { p1: mocks.orders },
    missing: mocks.spkMissing,
    unavailable: false,
  }),
}));

import TimesheetsPage from '../Timesheets';

function mockViewport(isDesktop: boolean) {
  vi.stubGlobal(
    'matchMedia',
    vi.fn().mockImplementation((query: string) => ({
      matches: isDesktop,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
}

function renderAt(url = '/timesheets?week=2031-01-06') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <ImpersonationProvider realRole="Engineer">
        <MemoryRouter initialEntries={[url]}>
          <Routes>
            <Route path="/timesheets" element={<ToastProvider><TimesheetsPage /></ToastProvider>} />
          </Routes>
        </MemoryRouter>
      </ImpersonationProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mocks.sheets = [];
  mocks.projectsError = false;
  mocks.spkMissing = [];
  mocks.saveMutate.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('MP 7.10–7.12 TimesheetsPage, header, tools, and bar rendered regressions', () => {
  it('VD-05, VD-06, VD-08, VD-10: flat header shows Draft pill + Week 2 · 2 rows (never "2 projects" for 2 SPK rows on 1 project), save status appears once in bar without checkmarks, and row leads with SPK title', () => {
    mockViewport(true);
    mocks.sheets = [
      {
        id: 'ts-1',
        user_id: 'u-eng',
        week_start_date: '2031-01-06',
        status: 'Draft',
        org_id: 'org-1',
        entries: [
          {
            id: 'e1',
            timesheet_id: 'ts-1',
            project_id: 'p1',
            work_order_id: 'wo1',
            discipline_id: 'd-pipe',
            entry_date: '2031-01-06',
            hours: 2,
            notes: null,
            project: { name: 'MHPMD Package 2', code: 'PRJ-26-0001' },
            work_order: { wo_number: 'WO-2611270001', title: 'Production Header Line' },
            discipline: { name: 'Piping' },
          },
          {
            id: 'e2',
            timesheet_id: 'ts-1',
            project_id: 'p1',
            work_order_id: 'wo2',
            discipline_id: null,
            entry_date: '2031-01-06',
            hours: 3,
            notes: null,
            project: { name: 'MHPMD Package 2', code: 'PRJ-26-0001' },
            work_order: { wo_number: 'WO-2611270003', title: 'Pipe Replacement Line' },
            discipline: null,
          },
        ],
      },
    ];

    renderAt('/timesheets?week=2031-01-06');

    // VD-05: flat page header on canvas (not inside a Card), inline Draft status pill, Week 2 · 2 rows
    const header = screen.getByTestId('page-header');
    expect(header.closest('[data-slot="card"]')).toBeNull();
    expect(within(header).getByText('Draft')).toBeInTheDocument();
    expect(header).toHaveTextContent('Week 2 · 2 rows');
    expect(header).not.toHaveTextContent('2 projects');

    // VD-06: "All changes saved" renders ONCE on the entire page (inside the bottom footer)
    expect(screen.getAllByText('All changes saved')).toHaveLength(1);
    const footer = screen.getByTestId('timesheets-footer');
    expect(within(footer).getByTestId('timesheets-save-status')).toHaveTextContent('All changes saved');

    // VD-10: no leading checkmark SVG icons inside Save draft or Submit buttons
    expect(within(footer).getByRole('button', { name: 'Save draft' }).querySelector('svg')).toBeNull();
    expect(within(footer).getByRole('button', { name: 'Submit 5 hours for week 2' }).querySelector('svg')).toBeNull();

    // VD-08: rows lead with distinguishing SPK title and carry compact "Edit" visible text with full accessible name
    expect(screen.getByText('Production Header Line')).toBeInTheDocument();
    expect(screen.getByText('Pipe Replacement Line')).toBeInTheDocument();
    const editButtons = screen.getAllByRole('button', { name: 'Edit work order and discipline' });
    expect(editButtons[0]).toHaveTextContent('Edit');
  });

  it('VD-10 & State 10: phone bar uses 2-line layout (week-total heading sr-only when submitLabel names hours), grid-cols-[1fr_1.6fr], no checkmarks, and Retry save on failed save', async () => {
    mockViewport(false);
    mocks.sheets = [
      {
        id: 'ts-1',
        user_id: 'u-eng',
        week_start_date: '2031-01-06',
        status: 'Draft',
        org_id: 'org-1',
        entries: [
          {
            id: 'e1',
            timesheet_id: 'ts-1',
            project_id: 'p1',
            work_order_id: 'wo1',
            discipline_id: null,
            entry_date: '2031-01-06',
            hours: 2,
            notes: null,
            project: { name: 'MHPMD Package 2', code: 'PRJ-26-0001' },
            work_order: { wo_number: 'WO-2611270001', title: 'Production Header Line' },
          },
        ],
      },
    ];
    mocks.saveMutate.mockImplementation((_vars: unknown, opts?: { onError?: (err: Error) => void }) => {
      opts?.onError?.(new Error('network error'));
    });

    const user = userEvent.setup();
    renderAt('/timesheets?week=2031-01-06');

    const strip = screen.getByTestId('timesheets-mobile-action-strip');
    const weekHeading = within(strip).getByText('2 hours this week');
    expect(weekHeading.className).toContain('sr-only');

    const submitBtn = within(strip).getByRole('button', { name: 'Submit 2 hours for week 2' });
    expect(submitBtn.parentElement?.className).toContain('grid-cols-[1fr_1.6fr]');
    expect(submitBtn.querySelector('svg')).toBeNull();

    // Trigger failed save -> State 10 shows "Retry save" and destructive status text
    const input = screen.getByRole('textbox');
    await user.clear(input);
    await user.type(input, '4');
    await user.click(within(strip).getByRole('button', { name: 'Save draft' }));
    expect(within(strip).getByRole('button', { name: 'Retry save' })).toBeInTheDocument();
    expect(within(strip).getByTestId('timesheets-save-status').className).toContain('text-destructive-text');
  });

  it('VD-14 & States 1, 2, 9: empty week keeps grid headers/totals above a single empty prompt with Add row + Copy last week (n) or disabled reason, and Add row picker orders Cancel before Add row', async () => {
    mockViewport(true);
    mocks.sheets = [
      {
        id: 'ts-prev',
        user_id: 'u-eng',
        week_start_date: '2030-12-30',
        status: 'Submitted',
        org_id: 'org-1',
        entries: [
          { id: 'p-e1', timesheet_id: 'ts-prev', project_id: 'p1', work_order_id: 'wo1', entry_date: '2030-12-30', hours: 4, project: { name: 'MHPMD Package 2', code: 'PRJ-26-0001' } },
          { id: 'p-e2', timesheet_id: 'ts-prev', project_id: 'p1', work_order_id: 'wo2', entry_date: '2030-12-30', hours: 4, project: { name: 'MHPMD Package 2', code: 'PRJ-26-0001' } },
        ],
      },
    ];

    const user = userEvent.setup();
    const { unmount } = renderAt('/timesheets?week=2031-01-06');

    // State 1: table renders ABOVE timesheets-empty, and only ONE "Add row" trigger exists on the page
    const gridTable = screen.getByTestId('tsgrid-table');
    const emptyPrompt = screen.getByTestId('timesheets-empty');
    expect(gridTable.compareDocumentPosition(emptyPrompt) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Add row' })).toHaveLength(1);

    // VD-14: Copy last week shows count "(2)" when 2 rows are available from last week
    // The empty week shows the copy once, on its empty line inside the grid.
    expect(within(screen.getByTestId('timesheets-empty-actions')).getByRole('button', { name: 'Copy last week (2)' })).toBeEnabled();
    expect(screen.getAllByRole('button', { name: /^Copy last week/ })).toHaveLength(1);

    // State 2: open Add row picker -> Cancel precedes primary Add row button
    await user.click(screen.getByRole('button', { name: 'Add row' }));
    const group = (document.getElementById('timesheets-new-row') as HTMLElement);
    // The new row is a grid row in the empty line's place, not a block between the empty line and the totals.
    expect(group.tagName).toBe('TR');
    expect(screen.queryByTestId('timesheets-empty')).not.toBeInTheDocument();
    expect(within(group).getByRole('combobox', { name: 'Add a project' })).toBeInTheDocument();
    const cancelBtn = within(group).getByRole('button', { name: 'Cancel' });
    const confirmAddBtn = within(group).getByRole('button', { name: 'Add this row' });
    expect(cancelBtn.compareDocumentPosition(confirmAddBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();

    // VD-14: when last week is empty, Copy last week stays visible, disabled with its reason
    mocks.sheets = [];
    renderAt('/timesheets?week=2031-01-06');
    expect(within(screen.getByTestId('timesheets-empty-actions')).getByRole('button', { name: 'Copy last week' })).toBeDisabled();
    expect(screen.queryByTestId('timesheets-copy-last-week')).not.toBeInTheDocument();
    expect(screen.getByTestId('timesheets-copy-reason')).toHaveTextContent('Nothing to copy');
  });
});
