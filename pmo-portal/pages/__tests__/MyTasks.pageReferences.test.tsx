import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ImpersonationProvider } from '@/src/auth/impersonation';
import { ToastProvider } from '@/src/components/blocks/Toast';
import React from 'react';
import type { MyTasksPageInput } from '@/src/lib/db/tasks';
import { mockMyTasksPage } from '@/pages/__tests__/myTasksPage';

const h = vi.hoisted(() => ({ source: [] as string[][], linked: [] as string[][] }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'o1' }, role: 'Engineer' }) }));
vi.mock('@/src/hooks/useMyTasks', () => ({
  useMyTasksPage: (input: MyTasksPageInput) => mockMyTasksPage({ data: Array.from({ length: 120 }, (_, i) => ({
    id: `t${i}`, name: `Task ${i}`, status: 'To Do', assignee_id: 'u1', project_id: null, project_name: null,
    start_date: null, end_date: null, priority: null, archived_at: null, expense_claim_id: `claim${i}`,
  })), isPending: false, isError: false, refetch: vi.fn() }, input),
  useMyTaskMutations: () => ({ updateStatus: { mutate: vi.fn(), isPending: false } }),
}));
vi.mock('@/src/hooks/useTaskSourceIssues', () => ({ useTaskSourceIssues: (ids: string[]) => { h.source.push(ids); return { data: new Map() }; } }));
vi.mock('@/src/hooks/useTaskLinkedRecords', () => ({ useTaskLinkedRecords: (ids: string[]) => { h.linked.push(ids); return { data: new Map() }; } }));
vi.mock('../my-tasks/MyTasksDrawerHost', () => ({ MyTasksDrawerHost: () => null }));
import MyTasks from '../MyTasks';

describe('My Tasks page reference reads', () => {
  it('requests references only for the visible page plus an explicitly opened task', () => {
    render(<QueryClientProvider client={new QueryClient()}><ImpersonationProvider realRole="Engineer">
      <MemoryRouter initialEntries={['/my-tasks?page=2&open=t5']}><ToastProvider><MyTasks /></ToastProvider></MemoryRouter>
    </ImpersonationProvider></QueryClientProvider>);
    expect(screen.getByText('Task 50')).toBeInTheDocument();
    expect(h.source.at(-1)).toEqual([...Array.from({ length: 50 }, (_, i) => `t${i + 50}`), 't5']);
    expect(h.linked.at(-1)).toEqual(Array.from({ length: 50 }, (_, i) => `t${i + 50}`));
  });
});
