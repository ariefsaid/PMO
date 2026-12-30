import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

/**
 * AC-IFW-TASKS-01 — My Tasks renders tasks ordered by urgency within a project group:
 *   - Overdue tasks (end_date in past + status != Done) sort FIRST and carry a "N days overdue" flag.
 *   - Done tasks sink BELOW open ones regardless of created_at order.
 *
 * Lens-D regression invariant: overdue ordering and the overdue flag are stable.
 */

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

const { tasksState } = vi.hoisted(() => ({
  tasksState: {
    data: null as Array<Record<string, unknown>> | null,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage(tasksState, input),
  useMyTaskMutations: () => ({
    updateStatus: { mutate: vi.fn(), isPending: false },
  }),
}));

const PAST_DATE = '2024-01-01'; // safely in the past
const FUTURE_DATE = '2099-12-31'; // safely in the future

/** Three tasks for one project — server order: Done first (top), then future, then overdue. */
const tasksForProject = [
  {
    id: 't-done',
    project_id: 'p-1',
    project_name: 'Solar Phase 1',
    name: 'Done Task',
    status: 'Done',
    start_date: null,
    end_date: PAST_DATE,
  },
  {
    id: 't-future',
    project_id: 'p-1',
    project_name: 'Solar Phase 1',
    name: 'Future Task',
    status: 'To Do',
    start_date: null,
    end_date: FUTURE_DATE,
  },
  {
    id: 't-overdue',
    project_id: 'p-1',
    project_name: 'Solar Phase 1',
    name: 'Overdue Task',
    status: 'To Do',
    start_date: null,
    end_date: PAST_DATE,
  },
];

const renderMyTasks = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImpersonationProvider realRole="Engineer">
      <MemoryRouter>
        <ToastProvider>
          {/* Import lazily after mock is set */}
          <MyTasksComponent />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider></QueryClientProvider>,
  );

// Import after mock declaration
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));

import MyTasksComponent from '../MyTasks';

beforeEach(() => {
  tasksState.data = [...tasksForProject];
  tasksState.isPending = false;
  tasksState.isError = false;
  tasksState.refetch.mockClear();
});

describe('MyTasks — urgency ordering + overdue flag (AC-IFW-TASKS-01)', () => {
  it('AC-IFW-TASKS-01: overdue task sorts before future task within a project group', () => {
    renderMyTasks();
    // Both tasks are within the "Solar Phase 1" group
    const overdueEl = screen.getByText('Overdue Task');
    const futureEl = screen.getByText('Future Task');
    // compareDocumentPosition: 4 = FOLLOWING, 2 = PRECEDING
    // Overdue Task should appear BEFORE Future Task in DOM
    const order = overdueEl.compareDocumentPosition(futureEl);
    // 4 (DOCUMENT_POSITION_FOLLOWING) means futureEl is after overdueEl
    expect(order & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('AC-IFW-TASKS-01: completed tasks stay out of the default open queue and remain reachable', async () => {
    const user = userEvent.setup();
    renderMyTasks();
    expect(screen.queryByText('Done Task')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Completed/ }));
    expect(screen.getByText('Done Task')).toBeInTheDocument();
    expect(screen.queryByText('Overdue Task')).not.toBeInTheDocument();
  });

  it('AC-IFW-TASKS-01: overdue task carries a "N days overdue" flag', () => {
    renderMyTasks();
    // The row label is the shared overdue text ("N days overdue"), not the task name "Overdue Task"
    const overdueFlag = screen.getByTestId('my-task-late-status-t-overdue');
    expect(overdueFlag).toHaveTextContent(/^[\d,]+ days? overdue$/i);
  });

  it('AC-IFW-TASKS-01: Done task does NOT carry an overdue flag even with past end_date', () => {
    renderMyTasks();
    // Only one overdue flag should appear, not two
    expect(screen.getAllByText(/^[\d,]+ days? overdue$/i)).toHaveLength(1);
    expect(screen.queryByTestId('my-task-late-status-t-done')).not.toBeInTheDocument();
  });

  it('AC-IFW-TASKS-01: Future task does NOT carry an overdue flag', () => {
    // Render only the future (non-overdue) task
    tasksState.data = [
      {
        id: 't-future',
        project_id: 'p-1',
        project_name: 'Solar Phase 1',
        name: 'Future Task',
        status: 'To Do',
        start_date: null,
        end_date: FUTURE_DATE,
      },
    ];
    renderMyTasks();
    expect(screen.queryByText(/^[\d,]+ days? overdue$/i)).not.toBeInTheDocument();
  });
});
