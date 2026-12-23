/**
 * #3707 — a manager drags a task to its place in the List and on the Board.
 * jsdom cannot drive the dnd-kit sensors, so the drop goes through the seams the gesture modules expose
 * (TaskListDnd's onDrop, BoardDnd's onReorder). The pointer path itself is proven in the browser test JOB-3707.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { listState, profilesState, milestoneState, mutations, seam } = vi.hoisted(() => ({
  listState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  profilesState: { data: [] as unknown[], isPending: false, isError: false },
  milestoneState: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false }, createTree: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false }, moveBranch: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false }, remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false }, removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  },
  seam: {
    list: null as null | { placeOf: (id: string) => string | undefined; savingId?: string | null; onDrop: (id: string, a: string, e: 'before' | 'after') => void },
    board: null as null | { onReorder?: (id: string, a: string, e: 'before' | 'after') => void },
  },
}));

vi.mock('@/src/hooks/useTasks', () => ({ useTasks: () => listState, useAssignableProfiles: () => profilesState, useTaskMutations: () => mutations }));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestoneState,
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false }, update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false }, setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));
let realRole: Role = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole, effectiveRole: realRole }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: realRole === 'Engineer' ? 'eng-1' : 'pm-1', org_id: 'org-1' }, role: realRole }) }));
const reorder = vi.hoisted(() => vi.fn());
vi.mock('@/src/hooks/useReorderTasks', () => ({ useReorderTasks: () => ({ mutateAsync: reorder, isPending: false }) }));
vi.mock('../tabs/TaskListDnd', () => ({
  TaskListDnd: (p: { children: React.ReactNode; placeOf: never; onDrop: never }) => { seam.list = p; return <>{p.children}</>; },
  DragGrip: () => <span data-testid="task-drag-grip" />,
  BlockedHeading: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  RowPressHandle: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/src/components/kanban/BoardDnd', () => ({
  BoardDnd: (p: { children: React.ReactNode; onReorder?: never }) => { seam.board = p; return <>{p.children}</>; },
  DroppableColumn: ({ children, testId }: { children: (s: undefined) => React.ReactNode; testId?: string }) => <div data-testid={testId}>{children(undefined)}</div>,
  DraggableCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

import TasksTab from '../tabs/TasksTab';
import { clearOwnershipCache, setTaskOwnership, setProjectBindings } from '@/src/lib/adapterSeam/ownershipCache';

const t = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id, project_id: 'p1', milestone_id: null, name, status: 'To Do', assignee_id: null, start_date: null, end_date: null,
  org_id: 'org-1', created_at: '2026-01-01T00:00:00Z', assignee: null, dependencies: [], parent_task_id: null, sort_order: null, ...extra,
});
const renderTab = (url = '/projects/p1/tasks?scope=all') => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[url]}><ToastProvider><TasksTab projectId="p1" /></ToastProvider></MemoryRouter>
  </QueryClientProvider>,
);
const phone = (on: boolean) => {
  window.matchMedia = ((query: string) => ({
    matches: on ? query.includes('max-width: 767px') : query.includes('min-width'), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn(),
  })) as unknown as typeof window.matchMedia;
};

beforeEach(() => {
  clearOwnershipCache(); setTaskOwnership([]); setProjectBindings([]);
  localStorage.clear();
  seam.list = null; seam.board = null;
  profilesState.data = [{ id: 'pm-1', full_name: 'Pat Manager', role: 'Project Manager' }];
  milestoneState.data = [];
  Object.values(mutations).forEach((m) => { m.mutateAsync.mockReset().mockResolvedValue(undefined); });
  reorder.mockReset().mockResolvedValue(3);
  realRole = 'Project Manager';
  phone(false);
  listState.data = [t('a', 'First', { sort_order: 1 }), t('b', 'Second', { sort_order: 2 }), t('c', 'Third', { sort_order: 3 })];
});

describe('TasksTab — drag a task to its place (#3707)', () => {
  it('REQ-01: a drop in the List saves the new order', async () => {
    renderTab();
    expect(screen.getAllByTestId('task-drag-grip')).toHaveLength(3);
    await act(async () => { seam.list!.onDrop('c', 'a', 'before'); });
    expect(reorder).toHaveBeenCalledWith(['c', 'a', 'b']);
  });

  it('REQ-02: a drop between two cards of a Board column saves the new order', async () => {
    renderTab('/projects/p1/tasks?view=board&scope=all');
    await act(async () => { seam.board!.onReorder!('c', 'a', 'before'); });
    expect(reorder).toHaveBeenCalledWith(['c', 'a', 'b']);
  });

  it('REQ-06, REQ-07: a refused save shows the reason and leaves the list as it was', async () => {
    reorder.mockRejectedValue(new Error('Row level security refused the write'));
    renderTab();
    await act(async () => { seam.list!.onDrop('c', 'a', 'before'); });
    expect((await screen.findAllByText('The order was not saved')).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Row level security refused the write\. The task is back where it was\./).length).toBeGreaterThan(0);
    const names = within(screen.getByRole('table', { name: 'Project tasks' })).getAllByRole('button', { name: /^Open task/ }).map((b) => b.textContent);
    expect(names).toEqual(['First', 'Second', 'Third']);
  });

  it('REQ-08: a drop outside its own place sends nothing', async () => {
    milestoneState.data = [{ id: 'm1', name: 'Phase 1', sort_order: 1, target_date: null, effective_pct: 0 }];
    listState.data = [t('a', 'First', { sort_order: 1 }), t('b', 'Second', { sort_order: 2, milestone_id: 'm1' })];
    renderTab();
    expect(seam.list!.placeOf('a')).not.toEqual(seam.list!.placeOf('b'));
    await act(async () => { seam.list!.onDrop('a', 'b', 'after'); });
    expect(reorder).not.toHaveBeenCalled();
  });

  it('REQ-10: an Engineer is offered no drag', () => {
    realRole = 'Engineer';
    renderTab();
    expect(screen.queryByTestId('task-drag-grip')).toBeNull();
    expect(seam.list?.onDrop).toBeUndefined();
  });

  it('REQ-12: a project whose tasks live in an outside tool is offered no drag', () => {
    setTaskOwnership([{ domain: 'tasks', externalTier: 'clickup' }]);
    setProjectBindings([{ projectId: 'p1', externalTier: 'clickup' }]);
    renderTab();
    expect(screen.queryByTestId('task-drag-grip')).toBeNull();
  });

  it('REQ-11, REQ-17: a real column sort turns drag off, names the column and the button returns to the manual order', async () => {
    listState.data = [t('a', 'First', { end_date: '2026-03-01' }), t('b', 'Second', { end_date: '2026-02-01' })];
    renderTab();
    expect(screen.queryByTestId('task-drag-sort-notice')).toBeNull();
    const table = screen.getByRole('table', { name: 'Project tasks' });
    await userEvent.click(within(table).getByRole('button', { name: /^Due/ }));
    const notice = await screen.findByTestId('task-drag-sort-notice');
    expect(notice).toHaveTextContent('Dragging is off because the list is sorted by Due.');
    await act(async () => { seam.list!.onDrop('b', 'a', 'before'); });
    expect(reorder).not.toHaveBeenCalled();
    await userEvent.click(within(notice).getByRole('button', { name: 'Use manual order' }));
    await waitFor(() => expect(screen.queryByTestId('task-drag-sort-notice')).toBeNull());
  });

  it('REQ-02: a sort of the List does not stop a drop on the Board', async () => {
    listState.data = [t('a', 'First', { end_date: '2026-02-01' }), t('b', 'Second', { end_date: '2026-03-01' })];
    renderTab();
    await userEvent.click(within(screen.getByRole('table', { name: 'Project tasks' })).getByRole('button', { name: /^Due/ }));
    await screen.findByTestId('task-drag-sort-notice');
    await userEvent.click(screen.getByRole('button', { name: /^board$/i }));
    await act(async () => { seam.board!.onReorder!('b', 'a', 'before'); });
    expect(reorder).toHaveBeenCalledWith(['b', 'a']);
  });

  it('offers no second reorder while the first one is being saved', async () => {
    let finish!: () => void;
    reorder.mockReturnValue(new Promise<void>((resolve) => { finish = resolve; }));
    renderTab('/projects/p1/tasks?view=board&scope=all');
    await act(async () => { seam.board!.onReorder!('c', 'a', 'before'); });
    expect(seam.board!.onReorder).toBeUndefined();
    await act(async () => { finish(); });
    expect(seam.board!.onReorder).toBeDefined();
  });

  it('announces the new position to screen readers after a save', async () => {
    renderTab();
    await act(async () => { seam.list!.onDrop('c', 'a', 'before'); });
    await waitFor(() => expect(screen.getByTestId('task-drop-announcement')).toHaveTextContent('Third moved to position 1 of 3.'));
  });

  it('REQ-06: the row of a refused save shows the soft danger surface', async () => {
    reorder.mockRejectedValue(new Error('refused'));
    renderTab();
    await act(async () => { seam.list!.onDrop('c', 'a', 'before'); });
    await waitFor(() => expect(screen.getByText('Third').closest('tr')).toHaveAttribute('data-row-status', 'dirty'));
  });

  it('REQ-16: the phone hint shows until it is closed, then stays closed for that person', async () => {
    phone(true);
    const first = renderTab();
    expect(screen.getByText('Press and hold a task, then drag.')).toBeInTheDocument();
    expect(screen.queryByTestId('task-drag-grip')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Close hint' }));
    expect(screen.queryByText('Press and hold a task, then drag.')).toBeNull();
    first.unmount();
    renderTab();
    expect(screen.queryByText('Press and hold a task, then drag.')).toBeNull();
  });

  it('REQ-16: a closed hint stays closed when the project\'s task tool is known only after the first draw', async () => {
    phone(true);
    localStorage.setItem('pmo.taskDragHint.pm-1', '1');
    clearOwnershipCache();
    renderTab();
    await act(async () => { setTaskOwnership([]); setProjectBindings([]); });
    await waitFor(() => expect(seam.list).not.toBeNull());
    expect(screen.queryByText('Press and hold a task, then drag.')).toBeNull();
  });

  it('REQ-16: a first finished drag also closes the hint', async () => {
    phone(true);
    renderTab();
    await act(async () => { seam.list!.onDrop('c', 'a', 'before'); });
    await waitFor(() => expect(screen.queryByText('Press and hold a task, then drag.')).toBeNull());
  });
});
