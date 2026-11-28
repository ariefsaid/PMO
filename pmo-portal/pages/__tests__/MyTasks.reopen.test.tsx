/**
 * N10 (#3088): opening My tasks costs main-thread time, not reads. On the 50x organisation a reopen inside the
 * fresh window makes zero reads and still blocks the page while a 180-250 row queue is built and laid out in one
 * commit. The first screenful is drawn at once and the rest in idle slices until every row is in the page (find-in-page,
 * Tab and screen readers still reach all of them); a row below the first screen skips layout and paint until it nears
 * the viewport.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React from 'react';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/ui';

vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'u-self', org_id: 'org-1' }, role: 'Engineer' }),
}));

const h = vi.hoisted(() => ({ tasks: { data: [] as Array<Record<string, unknown>>, isPending: false, isError: false, refetch: vi.fn() } }));
vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasks: () => h.tasks,
  useMyTaskMutations: () => ({ updateStatus: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: () => ({ data: undefined }) }));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({ useTaskSourceIssues: () => ({ data: undefined }) }));

import MyTasks from '../MyTasks';

const queue = (n: number) => Array.from({ length: n }, (_, i) => ({
  id: `t${i + 1}`, name: `Task ${i + 1}`, status: 'To Do', assignee_id: 'u-self', project_id: 'p1', project_name: 'Northwind ERP',
  start_date: null, end_date: null, priority: null, archived_at: null,
}));

const renderPage = () => render(
  <QueryClientProvider client={new QueryClient()}>
    <ImpersonationProvider realRole="Engineer">
      <MemoryRouter><ToastProvider><MyTasks /></ToastProvider></MemoryRouter>
    </ImpersonationProvider>
  </QueryClientProvider>,
);

describe('My tasks long queue', () => {
  it('N10: a long queue draws its first screenful at once, then the rest until every row is in the page', async () => {
    h.tasks.data = queue(50);
    renderPage();
    const first = screen.getAllByTestId(/^my-task-row-/).length;
    expect(first).toBeGreaterThan(0);
    expect(first).toBeLessThan(50);
    await waitFor(() => expect(screen.getAllByTestId(/^my-task-row-/)).toHaveLength(50), { timeout: 50_000 });
    expect(screen.getByRole('link', { name: 'Task 50' })).toBeInTheDocument();
  }, 60_000);

  it('N10: a short queue is drawn whole at once', () => {
    h.tasks.data = queue(10);
    renderPage();
    expect(screen.getAllByTestId(/^my-task-row-/)).toHaveLength(10);
  });

  it('N10: every task row skips layout and paint until it nears the viewport', () => {
    h.tasks.data = queue(10);
    renderPage();
    for (const r of screen.getAllByTestId(/^my-task-row-/)) expect(r.className).toContain('[content-visibility:auto]');
  });
});
