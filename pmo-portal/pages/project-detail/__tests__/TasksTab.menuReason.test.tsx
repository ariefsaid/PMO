/** #3845: a task menu with fewer actions than a delivery role gets says why, in every view that shows the menu. */
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { BahasaProvider } from '@/test/bahasa';

const h = vi.hoisted(() => ({
  tasks: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  mutation: { mutateAsync: vi.fn(), isPending: false },
  role: 'Engineer' as string,
  route: 'internal' as string,
}));
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => h.tasks,
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => ({ create: h.mutation, update: h.mutation, updateStatus: h.mutation, remove: h.mutation, addDependency: h.mutation, removeDependency: h.mutation, archive: h.mutation }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false, refetch: vi.fn() }),
  useMilestoneMutations: () => ({ create: h.mutation, update: h.mutation, remove: h.mutation, setTaskMilestone: h.mutation }),
}));
vi.mock('@/src/hooks/useOwnershipCacheSync', async (original) => ({ ...await original<object>(), useTaskRouteState: () => h.route }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role as Role, effectiveRole: h.role as Role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'me', org_id: 'org-1' }, role: h.role }) }));

import TasksTab from '../tabs/TasksTab';

const task = (created_by: string | null) => ({
  id: 't1', project_id: 'p1', name: 'Survey the site', status: 'To Do', assignee_id: 'me', created_by, start_date: '2026-06-10', end_date: '2026-06-20',
  org_id: 'org-1', created_at: '2026-01-01T00:00:00Z', assignee: { id: 'me', full_name: 'Dana Engineer' }, dependencies: [],
});
const openMenu = async (view: string, locale: 'en' | 'id' = 'en') => {
  render(
    <BahasaProvider locale={locale} namespaces={['tasks', 'ui']}>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[`/projects/p1/tasks?view=${view}`]}><ToastProvider><TasksTab projectId="p1" /></ToastProvider></MemoryRouter>
      </QueryClientProvider>
    </BahasaProvider>,
  );
  await userEvent.click((await screen.findAllByRole('button', { name: locale === 'en' ? 'Row actions' : 'Tindakan baris' }))[0]);
  return screen.findByRole('menu');
};

// The timeline loads on demand. Its first load belongs to the setup, not to the time a test waits for the menu.
beforeAll(() => import('../ProjectGantt'));
beforeEach(() => { h.role = 'Engineer'; h.route = 'internal'; h.tasks.data = [task('someone')]; });

describe('the task menu says why it holds fewer actions (#3845)', () => {
  it.each(['list', 'board', 'timeline'])('someone else\'s task, in the %s view', async (view) => {
    expect(await openMenu(view)).toHaveAccessibleDescription('Edit is for tasks you created.');
    expect(screen.queryByRole('menuitem', { name: 'Edit' })).toBeNull();
  });

  it.each([
    ['others', 'internal', 'someone', 'Edit is for tasks you created.', 'Ubah hanya untuk tugas buatan Anda.'],
    ['a task with no creator', 'internal', null, 'This task was created by the app.', 'Tugas ini dibuat otomatis oleh aplikasi.'],
    ['a ClickUp task', 'external', 'me', 'This task is owned by ClickUp. Change it there.', 'Tugas ini dimiliki ClickUp. Ubah di sana.'],
  ] as const)('%s, in both languages', async (_label, route, createdBy, en, id) => {
    h.route = route; h.tasks.data = [task(createdBy)];
    expect(await openMenu('list')).toHaveAccessibleDescription(en);
    cleanup();
    expect(await openMenu('list', 'id')).toHaveAccessibleDescription(id);
  });

  it('the creator sees no reason', async () => {
    h.tasks.data = [task('me')];
    expect(await openMenu('list')).not.toHaveAttribute('aria-describedby');
    expect(screen.getByRole('menuitem', { name: 'Edit' })).toBeInTheDocument();
  });

  it.each(['internal', 'external'])('a delivery role never sees one (%s)', async (route) => {
    h.role = 'Project Manager'; h.route = route; h.tasks.data = [task(null)];
    expect(await openMenu('list')).not.toHaveAttribute('aria-describedby');
  });
});
