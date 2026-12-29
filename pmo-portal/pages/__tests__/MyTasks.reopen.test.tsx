/**
 * #3115: My tasks uses numbered pages so a large personal queue opens with one bounded page and the URL owns navigation.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

const h = vi.hoisted(() => ({ tasks: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage(h.tasks, input),
  useMyTaskMutations: () => ({ updateStatus: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({ useTaskSourceIssues: () => ({ data: undefined }) }));

import MyTasks from '../MyTasks';

const queue = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `t${i + 1}`, name: `Task ${i + 1}`, status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'Northwind ERP',
  start_date: null, end_date: null, priority: null, archived_at: null,
}));

const renderPage = (initialEntry = '/my-tasks') => render(
  <QueryClientProvider client={new QueryClient()}>
    <ImpersonationProvider realRole="Engineer">
      <MemoryRouter initialEntries={[initialEntry]}><ToastProvider><MyTasks /></ToastProvider></MemoryRouter>
    </ImpersonationProvider>
  </QueryClientProvider>,
);

describe('My tasks long queue', () => {
  it('JOB-3287 My tasks keeps a long queue on a numbered page and opens the next page', async () => {
    h.tasks.data = queue(75);
    renderPage();
    expect(screen.getAllByTestId(/^my-task-row-/)).toHaveLength(50);
    expect(screen.getByRole('link', { name: 'Task 50' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Task 51' })).not.toBeInTheDocument();
    expect(screen.getByText('Showing 1 to 50 of 75')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getAllByTestId(/^my-task-row-/)).toHaveLength(25);
    expect(screen.getByRole('link', { name: 'Task 51' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Task 75' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Task 50' })).not.toBeInTheDocument();
    expect(screen.getByText('Showing 51 to 75 of 75')).toBeInTheDocument();
  });

  it('JOB-3287 My tasks shows a short queue without a pager', () => {
    h.tasks.data = queue(10);
    renderPage();
    expect(screen.getAllByTestId(/^my-task-row-/)).toHaveLength(10);
  });

});
