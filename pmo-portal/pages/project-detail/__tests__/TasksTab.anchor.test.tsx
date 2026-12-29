/**
 * AC-JR-T25: TasksTab anchor scroll-into-view + transient highlight.
 *
 * When the URL hash is `#task-<id>`, TasksTab should:
 * 1. Render an id=`task-<id>` anchor on the matching task row.
 * 2. Call scrollIntoView() on the element after mount.
 * 3. Apply a transient highlight class that removes itself after the animation.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import React from 'react';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// ── Mocks ─────────────────────────────────────────────────────────────────────

const { listState, milestoneState, mutations } = vi.hoisted(() => ({
  listState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  milestoneState: {
    data: [] as unknown[],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  },
  mutations: {
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    updateStatus: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    addDependency: { mutateAsync: vi.fn(), isPending: false },
    removeDependency: { mutateAsync: vi.fn(), isPending: false },
    archive: { mutateAsync: vi.fn(), isPending: false },
  },
}));

vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => listState,
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => mutations,
}));

vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => milestoneState,
  useMilestoneMutations: () => ({
    create: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
    remove: { mutateAsync: vi.fn(), isPending: false },
    setTaskMilestone: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

let realRole: Role = 'Project Manager';
vi.mock('@/src/auth/impersonation', () => ({
  useEffectiveRole: () => ({ realRole, effectiveRole: realRole }),
}));
vi.mock('@/src/auth/useAuth', () => ({
  useAuth: () => ({ currentUser: { id: 'pm-1', org_id: 'org-1' }, role: realRole }),
}));

import TasksTab from '../tabs/TasksTab';

const seed = [
  {
    id: 'task-aaa',
    project_id: 'p1',
    name: 'Survey the site',
    status: 'To Do' as const,
    assignee_id: null,
    start_date: null,
    end_date: null,
    org_id: 'org-1',
    milestone_id: null,
    created_at: '2026-01-01T00:00:00Z',
    assignee: null,
    dependencies: [],
  },
  {
    id: 'task-bbb',
    project_id: 'p1',
    name: 'Mobilise crew',
    status: 'In Progress' as const,
    assignee_id: null,
    start_date: null,
    end_date: null,
    org_id: 'org-1',
    milestone_id: null,
    created_at: '2026-02-01T00:00:00Z',
    assignee: null,
    dependencies: [],
  },
];

const RedirectedTaskProbe = () => {
  const { id } = useParams<{ id: string }>();
  return <div data-testid="redirected-task-page">{id}</div>;
};

// Render with optional hash fragment
const renderTab = (hash = '') => {
  realRole = 'Project Manager';
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[`/projects/p1/tasks${hash}`]}>
        <Routes>
          <Route
            path="/projects/:projectId/tasks"
            element={
              <ToastProvider>
                <TasksTab projectId="p1" />
              </ToastProvider>
            }
          />
          <Route path="/tasks/:id" element={<RedirectedTaskProbe />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  listState.data = seed;
  listState.isPending = false;
  listState.isError = false;
  milestoneState.data = [];
  milestoneState.isPending = false;
  milestoneState.isError = false;
  realRole = 'Project Manager';
  Object.values(mutations).forEach((m) => {
    m.mutateAsync.mockReset();
    m.mutateAsync.mockResolvedValue(undefined);
    m.isPending = false;
  });
});

// ── AC-JR-T25: anchor id on task rows ─────────────────────────────────────────

describe('AC-JR-T25: TasksTab renders id=task-<id> anchor on each task row', () => {
  it('AC-JR-T25: each task row element has id="task-<taskId>"', () => {
    renderTab();
    // The task row (or its wrapper) must have an id so the hash anchor works
    expect(document.getElementById('task-task-aaa')).toBeInTheDocument();
    expect(document.getElementById('task-task-bbb')).toBeInTheDocument();
  });

  it('AC-JR-T25: anchor id is present even without a hash in the URL', () => {
    renderTab();
    // Anchors must always be present so back-navigation from MyTasks always works
    const el = document.getElementById('task-task-aaa');
    expect(el).not.toBeNull();
  });
});

// ── #3281: legacy #task-<id> URLs redirect to /tasks/:id ─────────────────────

describe('#3281: when URL has #task-<id>, TasksTab redirects to /tasks/:id', () => {
  it('redirects /projects/p1/tasks#task-task-aaa to /tasks/task-aaa', async () => {
    renderTab('#task-task-aaa');
    expect(await screen.findByTestId('redirected-task-page')).toHaveTextContent('task-aaa');
  });

  it('redirects even when the saved view is ?view=board#task-task-aaa', async () => {
    renderTab('?view=board#task-task-aaa');
    expect(await screen.findByTestId('redirected-task-page')).toHaveTextContent('task-aaa');
  });
});

describe('#3541 first content of the Tasks tab', () => {
  it.each([
    ['slow', { data: undefined, isPending: true, isError: false }, 'pending'],
    ['empty', { data: [], isPending: false, isError: false }, 'ready'],
    ['failed', { data: undefined, isPending: false, isError: true }, undefined],
  ])('%s task read', (_name, read, expected) => {
    Object.assign(listState, read);
    renderTab();
    expect(document.querySelector('[data-first-content]')?.getAttribute('data-first-content')).toBe(expected);
  });
});
