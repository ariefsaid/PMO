import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

const { tasksState } = vi.hoisted(() => ({
  tasksState: {
    data: [] as Array<Record<string, unknown>>,
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage(tasksState, input),
  useMyTaskMutations: () => ({ updateStatus: { mutate: vi.fn(), isPending: false } }),
}));

vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

import MyTasks from '../MyTasks';

const renderMyTasks = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImpersonationProvider realRole="Engineer">
    <MemoryRouter>
      <ToastProvider>
        <MyTasks />
      </ToastProvider>
    </MemoryRouter>
  </ImpersonationProvider></QueryClientProvider>,
);

beforeEach(() => {
  tasksState.data = [
    { id: 'oldest', project_id: 'p1', project_name: 'Alpha', name: 'Oldest task', status: 'To Do', start_date: null, end_date: '2024-01-01' },
    { id: 'second', project_id: 'p1', project_name: 'Alpha', name: 'Second task', status: 'In Progress', start_date: null, end_date: '2025-01-01' },
    { id: 'third', project_id: 'p1', project_name: 'Alpha', name: 'Third task', status: 'To Do', start_date: null, end_date: '2026-01-01' },
  ];
  tasksState.isPending = false;
  tasksState.isError = false;
});

describe('screen rules: My Tasks hierarchy and overdue emphasis', () => {
  // Words ruling (docs/ux/screen-rules.md): a task past its due date is "overdue" everywhere;
  // "late" is reserved for phases. Deliberate change from the merge-249b442ad "N days late" rows.
  it('uses a waiting surface with a key figure and one emphasized overdue row', () => {
    renderMyTasks();

    // Judging my-tasks #4: the place is called "My Tasks" in the rail and the breadcrumb, so its
    // heading says the same — one place, one name.
    expect(screen.getByRole('heading', { level: 1, name: 'My Tasks' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Open tasks' })).toHaveTextContent('Open');
    const waiting = screen.getByTestId('my-tasks-waiting-summary');
    expect(waiting).toHaveClass('bg-waiting-surface');
    expect(within(waiting).getByTestId('my-tasks-open-count')).toHaveClass('text-metric');
    expect(within(waiting).getByTestId('my-tasks-overdue-count')).toHaveClass('bg-hl-badge-danger', 'text-hl-badge-danger-ink');
    expect(within(waiting).getByTestId('my-tasks-overdue-count')).toHaveTextContent('3');

    const overdueRows = screen.getAllByTestId(/^my-task-late-status-/);
    expect(overdueRows).toHaveLength(3);
    expect(overdueRows.filter((row) => row.classList.contains('text-destructive-text'))).toHaveLength(1);
    expect(screen.getByTestId('my-task-late-status-second')).toHaveTextContent(/days overdue/);
    expect(screen.getByTestId('my-task-late-status-second')).not.toHaveTextContent(/\blate\b/);
  });
});
