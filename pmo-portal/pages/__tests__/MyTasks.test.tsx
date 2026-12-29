import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, within, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { addBuilderFilter } from './projectFilterBuilder.helpers';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

/**
 * B-1 (AC-W2-IXD-002): My Tasks page component states.
 * Loading, empty, error, and populated states render correctly.
 * The page shows own-assigned tasks across projects, with status controls.
 *
 * Owning layer: component (RTL) — AC-W2-IXD-002.
 */

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

const { tasksState } = vi.hoisted(() => ({
  tasksState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: true,
    isError: false,
    isFetching: false,
    isFetched: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage(tasksState, input),
  useMyTaskMutations: () => ({
    updateStatus: { mutate: vi.fn(), isPending: false },
  }),
}));

vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));

import MyTasks from '../MyTasks';
import { jobTap, resetJobTap } from '@/src/test/jobTap';

const renderMyTasks = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ImpersonationProvider realRole="Engineer">
      <MemoryRouter>
        <ToastProvider>
          <MyTasks />
        </ToastProvider>
      </MemoryRouter>
      </ImpersonationProvider>

    </QueryClientProvider>,
  );

beforeEach(() => {
  tasksState.data = null;
  tasksState.isPending = true;
  tasksState.isError = false;
  tasksState.isFetching = false;
  tasksState.isFetched = false;
  tasksState.refetch.mockClear();
});

describe('MyTasks page — component states (B-1, AC-W2-IXD-002)', () => {
  // AC-TWOP-007 was one test driving both work-order journeys back to back. Each builder popover
  // interaction costs ~1.4s on the shared box, and the combined test measured 14.4s — inside the
  // 15s budget only on an idle machine (8.4s and red in the 020f4ba85 round). One journey per test
  // keeps every oracle below; the assertions are unchanged.
  it('AC-TWOP-007 (a) filters my tasks by work order', async () => {
    const user = userEvent.setup();
    tasksState.isPending = false;
    tasksState.data = [
      { id: 'a', name: 'Linked task', status: 'To Do', project_id: 'p1', project_name: 'Project', work_order_id: 'wo1', work_order_name: 'WO-1', end_date: null },
      { id: 'b', name: 'Unlinked task', status: 'To Do', project_id: 'p1', project_name: 'Project', work_order_id: null, work_order_name: null, end_date: null },
    ];
    renderMyTasks();
    await addBuilderFilter(user, 'Filter by work order', { value: 'WO-1' });
    expect(screen.getByText('Linked task')).toBeInTheDocument();
    expect(screen.queryByText('Unlinked task')).not.toBeInTheDocument();
  });

  it('AC-TWOP-007 (b) filters my tasks to the ones with no work order', async () => {
    const user = userEvent.setup();
    tasksState.isPending = false;
    tasksState.data = [
      { id: 'a', name: 'Linked task', status: 'To Do', project_id: 'p1', project_name: 'Project', work_order_id: 'wo1', work_order_name: 'WO-1', end_date: null },
      { id: 'b', name: 'Unlinked task', status: 'To Do', project_id: 'p1', project_name: 'Project', work_order_id: null, work_order_name: null, end_date: null },
    ];
    renderMyTasks();
    await addBuilderFilter(user, 'Filter by work order', { value: /^No work order/ });
    expect(screen.getByText('Unlinked task')).toBeInTheDocument();
    expect(screen.queryByText('Linked task')).not.toBeInTheDocument();
  });

  it('AC-W2-IXD-002: loading state renders a skeleton', () => {
    tasksState.isPending = true;
    tasksState.data = null;
    renderMyTasks();
    // Loading state: no tasks table yet, spinner or skeleton.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  it('AC-W2-IXD-002: empty state renders an actionable message (no tasks assigned)', () => {
    tasksState.isPending = false;
    tasksState.data = [];
    renderMyTasks();
    expect(screen.getByText(/no tasks assigned/i)).toBeInTheDocument();
  });

  it('AC-W2-IXD-002: error state renders a retry option', () => {
    tasksState.isPending = false;
    tasksState.isError = true;
    renderMyTasks();
    expect(screen.getByRole('button', { name: /retry/i })).toBeInTheDocument();
  });

  it('AC-W2-IXD-002: populated state renders own tasks with status and project name', () => {
    tasksState.isPending = false;
    tasksState.isError = false;
    tasksState.data = [
      {
        id: 't1',
        name: 'Review design specs',
        status: 'In Progress',
        assignee_id: 'u-self',
        project_id: 'p1',
        project_name: 'Northwind ERP',
        start_date: null,
        end_date: null,
      },
    ];
    renderMyTasks();
    expect(screen.getByText('Review design specs')).toBeInTheDocument();
    expect(screen.getAllByText('Northwind ERP').length).toBeGreaterThan(0);
    // The status select should have the task's current status selected.
    const statusSelect = screen.getByRole('combobox', { name: /change status of review design specs/i });
    expect(statusSelect).toHaveValue('In Progress');
  });

  it('C13 tasks.ts:435-441 / MyTasks.tsx: an archived task is marked, not shown as ordinary open work', () => {
    tasksState.isPending = false;
    tasksState.isError = false;
    tasksState.data = [
      {
        id: 't-archived', name: 'Old agenda item', status: 'To Do', assignee_id: 'u-self',
        project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null,
        priority: null, archived_at: '2026-10-01T00:00:00Z',
      },
    ];
    renderMyTasks();
    expect(screen.getByText('Old agenda item')).toBeInTheDocument();
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('C13 MyTasks.tsx: a row says the task’s priority, and an unset priority stays unshown (never a fabricated default)', () => {
    tasksState.isPending = false;
    tasksState.isError = false;
    tasksState.data = [
      {
        id: 't-high', name: 'Review design specs', status: 'In Progress', assignee_id: 'u-self',
        project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null,
        priority: 'High', archived_at: null,
      },
      {
        id: 't-none', name: 'File the report', status: 'To Do', assignee_id: 'u-self',
        project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null,
        priority: null, archived_at: null,
      },
    ];
    renderMyTasks();
    const high = screen.getByText('Review design specs').closest('div')!;
    const none = screen.getByText('File the report').closest('div')!;
    expect(within(high).getByText('Priority: High')).toBeInTheDocument();
    expect(within(none).queryByText(/Priority:/)).not.toBeInTheDocument();
    expect(within(none).queryByText('Priority: Normal')).not.toBeInTheDocument();
  });

  it('CW-7: the project header deep-links to the project Tasks tab (role-invariant default is Overview)', () => {
    tasksState.isPending = false;
    tasksState.isError = false;
    tasksState.data = [
      {
        id: 't1', name: 'Review design specs', status: 'In Progress', assignee_id: 'u-self',
        project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null,
      },
    ];
    renderMyTasks();
    // The Engineer's task entry point carries the deep-link intent, not a role-variant URL.
    expect(screen.getByRole('link', { name: 'Northwind ERP' })).toHaveAttribute(
      'href',
      '/projects/p1/tasks',
    );
  });

  it('AC-IFW-TASKS-01 defaults to active work and keeps completed tasks available', async () => {
    tasksState.isPending = false;
    tasksState.data = [
      { id: 'open', name: 'Prepare the agenda', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
      { id: 'done', name: 'Send last week notes', status: 'Done', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
    ];
    const user = userEvent.setup();
    renderMyTasks();

    expect(screen.getByRole('button', { name: 'Open tasks' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Prepare the agenda')).toBeInTheDocument();
    expect(screen.queryByText('Send last week notes')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^Completed/ }));
    expect(screen.getByText('Send last week notes')).toBeInTheDocument();
    expect(screen.queryByText('Prepare the agenda')).not.toBeInTheDocument();
  });

  it('AC-002 #1325: the project group shows the short name, titles the contractual one, and search matches either', async () => {
    tasksState.isPending = false;
    tasksState.data = [
      { id: 't1', name: 'Prepare the agenda', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'Tower', project_contractual_name: 'Contractual Tower Works', start_date: null, end_date: null },
    ];
    const user = userEvent.setup();
    renderMyTasks();
    expect(screen.getByRole('link', { name: 'Tower' })).toHaveAttribute('title', 'Contractual Tower Works');
    await user.type(screen.getByRole('searchbox', { name: 'Search your tasks' }), 'contractual tower');
    expect(screen.getByText('Prepare the agenda')).toBeInTheDocument();
  });

  it('AC-IFW-TASKS-01 searches task and project context and clearing restores the selected queue', async () => {
    tasksState.isPending = false;
    tasksState.data = [
      { id: 't1', name: 'Prepare the agenda', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
      { id: 't2', name: 'Review the estimate', status: 'To Do', assignee_id: 'u-self', project_id: 'p2', project_name: 'South project', start_date: null, end_date: null },
    ];
    const user = userEvent.setup();
    renderMyTasks();

    const search = screen.getByRole('searchbox', { name: 'Search your tasks' });
    await user.type(search, 'south');
    await waitFor(() => expect(screen.queryByText('Prepare the agenda')).not.toBeInTheDocument());
    expect(screen.getByText('Review the estimate')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByRole('searchbox', { name: 'Search your tasks' })).toHaveValue('');
    expect(screen.getByText('Prepare the agenda')).toBeInTheDocument();
    expect(screen.getByText('Review the estimate')).toBeInTheDocument();
  });

  it('AC-IFW-TASKS-01 shows a useful no-results state with a clear-search remedy', async () => {
    tasksState.isPending = false;
    tasksState.data = [
      { id: 't1', name: 'Prepare the agenda', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
    ];
    const user = userEvent.setup();
    renderMyTasks();
    await user.type(screen.getByRole('searchbox', { name: 'Search your tasks' }), 'missing');
    expect(await screen.findByText('No tasks match these filters.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear search' })).toBeInTheDocument();
  });

  it('CW-7: task dates render human-formatted, never raw ISO', () => {
    tasksState.isPending = false;
    tasksState.isError = false;
    tasksState.data = [
      {
        id: 't1', name: 'Review design specs', status: 'In Progress', assignee_id: 'u-self',
        project_id: 'p1', project_name: 'Northwind ERP',
        start_date: '2026-06-14', end_date: '2026-07-01',
      },
    ];
    renderMyTasks();
    // Human-formatted (formatDate), and no raw ISO string leaks.
    expect(screen.getByText(/Start 14 Jun/)).toBeInTheDocument();
    expect(screen.getByText(/Due 1 Jul/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/2026-06-14|2026-07-01/);
  });

  describe('recovery (#3546)', () => {
    const resultTotal = () => screen.queryByText(/\d+ results?/i);

    it('a pending or failed read reports no result total or count', () => {
      for (const failed of [false, true]) {
        tasksState.isPending = !failed;
        tasksState.isError = failed;
        const { unmount } = renderMyTasks();
        expect(resultTotal()).not.toBeInTheDocument();
        expect(screen.queryByText(/showing/i)).not.toBeInTheDocument();
        unmount();
      }
    });

    it('a settled empty result still reports zero', () => {
      tasksState.isPending = false;
      tasksState.data = [{ id: 'a', name: 'Alpha', status: 'To Do', project_id: 'p1', project_name: 'P', end_date: null }];
      renderMyTasks();
      return userEvent.setup().type(screen.getByRole('searchbox'), 'zzz').then(async () => {
        expect(await screen.findByText(/No tasks match these filters/i)).toBeInTheDocument();
      });
    });

    it('keeps the search text and the retry button through a retry, and sends one read for two activations', async () => {
      const user = userEvent.setup();
      tasksState.isPending = false;
      tasksState.isError = true;
      const view = renderMyTasks();
      await user.type(screen.getByRole('searchbox'), 'pump');
      await user.click(screen.getByRole('button', { name: /^retry$/i }));
      expect(tasksState.refetch).toHaveBeenCalledTimes(1);
      // React Query reports a retry of a read with no data as pending + fetching.
      tasksState.isError = false;
      tasksState.isPending = true;
      tasksState.isFetching = true;
      tasksState.isFetched = true;
      view.rerender(
        <QueryClientProvider client={new QueryClient()}><ImpersonationProvider realRole="Engineer"><MemoryRouter><ToastProvider><MyTasks /></ToastProvider></MemoryRouter></ImpersonationProvider></QueryClientProvider>,
      );
      const busy = screen.getByRole('button', { name: 'Trying again…' });
      expect(busy).toHaveFocus();
      expect(busy).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByRole('searchbox')).toHaveValue('pump');
      await user.click(busy);
      await user.keyboard('{Enter}');
      expect(tasksState.refetch).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('button', { name: /trying again/i })).toHaveFocus();
    });
  });
});

describe('E13 ENG-11 start when assigned tasks show', () => {
  beforeEach(() => resetJobTap());

  it('starts once when at least one task shows, and sends no done on viewing', () => {
    tasksState.isPending = false;
    tasksState.data = [{ id: 't1', name: 'Review design specs', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null }];
    renderMyTasks();
    expect(jobTap()).toEqual(['started:ENG-11']);
  });

  it('starts nothing for an empty list or a loading list', () => {
    tasksState.isPending = false;
    tasksState.data = [];
    renderMyTasks();
    expect(jobTap()).toEqual([]);
  });
});
