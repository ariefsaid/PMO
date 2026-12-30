import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

/**
 * R2 (ux/1110): the My Tasks queue (open/completed) and search box are URL-owned like the
 * `due=week` drill, so a filtered view survives drilling into a task and pressing Back,
 * or a refresh.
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

vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));

import MyTasks from '../MyTasks';

const seed = [
  { id: 'open', name: 'Prepare the agenda', status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
  { id: 'done', name: 'Send last week notes', status: 'Done', assignee_id: 'u-self', project_id: 'p1', project_name: 'North project', start_date: null, end_date: null },
  { id: 'specs', name: 'Review design specs', status: 'In Progress', assignee_id: 'u-self', project_id: 'p1', project_name: 'Northwind ERP', start_date: null, end_date: null },
];

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="location-probe" data-search={location.search} />;
};

const renderMyTasks = (initialEntry = '/my-tasks') =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ImpersonationProvider realRole="Engineer">
      <MemoryRouter initialEntries={[initialEntry]}>
        <ToastProvider>
          <LocationProbe />
          <MyTasks />
        </ToastProvider>
      </MemoryRouter>
    </ImpersonationProvider></QueryClientProvider>,
  );

beforeEach(() => {
  tasksState.data = seed;
  tasksState.isPending = false;
  tasksState.isError = false;
});

describe('R2 — the My Tasks queue and search live in the URL', () => {
  it('keeps a shared second-page address while tasks are loading', () => {
    tasksState.data = null;
    tasksState.isPending = true;
    renderMyTasks('/my-tasks?page=2');
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?page=2');
  });

  it('a refresh of ?queue=completed reopens the completed queue', () => {
    renderMyTasks('/my-tasks?queue=completed');
    expect(screen.getByRole('button', { name: /^Completed/ })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Send last week notes')).toBeInTheDocument();
    expect(screen.queryByText('Prepare the agenda')).not.toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?queue=completed');
  });

  it('switching back to the open queue clears queue from the URL (default stays out)', async () => {
    const user = userEvent.setup();
    renderMyTasks('/my-tasks?queue=completed');
    await user.click(screen.getByRole('button', { name: 'Open tasks' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '');
    expect(screen.getByText('Prepare the agenda')).toBeInTheDocument();
  });

  it('a refresh of ?q=specs reopens with the search box filled and the list narrowed', () => {
    renderMyTasks('/my-tasks?q=specs');
    const search = screen.getByRole('searchbox', { name: 'Search your tasks' }) as HTMLInputElement;
    expect(search).toHaveValue('specs');
    expect(screen.getByText('Review design specs')).toBeInTheDocument();
    expect(screen.queryByText('Prepare the agenda')).not.toBeInTheDocument();
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=specs');
  });

  it('typing in the search box writes the query into the URL', async () => {
    const user = userEvent.setup();
    renderMyTasks('/my-tasks');
    const search = screen.getByRole('searchbox', { name: 'Search your tasks' });
    await user.type(search, 'agenda');
    await waitFor(() => expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '?q=agenda'));
  });
});

describe('#2078 the My Tasks filters live in the URL', () => {
  it('a shared link reopens project, status and priority together', () => {
    tasksState.data = [
      { ...seed[0], id: 'a', name: 'Pour slab', priority: 'High' },
      { ...seed[0], id: 'b', name: 'Order rebar', priority: 'Low' },
      { ...seed[0], id: 'c', name: 'Other project work', project_id: 'p2', project_name: 'South', priority: 'High' },
      { ...seed[2], id: 'd', name: 'Started already', priority: 'High' },
    ];
    renderMyTasks('/my-tasks?project=p1&status=To+Do&priority=High');
    expect(screen.getByText('Pour slab')).toBeInTheDocument();
    for (const hidden of ['Order rebar', 'Other project work', 'Started already']) expect(screen.queryByText(hidden)).not.toBeInTheDocument();
  });

  it('unknown values show every open task, and Clear all filters empties the address', async () => {
    const user = userEvent.setup();
    renderMyTasks('/my-tasks?project=gone&status=Nope&priority=Huge&q=agenda');
    expect(screen.getByText('Prepare the agenda')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear all filters' }));
    expect(screen.getByTestId('location-probe')).toHaveAttribute('data-search', '');
    expect(screen.getByText('Review design specs')).toBeInTheDocument();
  });
});
