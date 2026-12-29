/** #1574: the baseline on the Timeline view: the switch, the menu, the two dialogs, the columns and the labels. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Role } from '@/src/auth/AuthContext';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AppError } from '@/src/lib/appError';

const h = vi.hoisted(() => ({
  tasks: { data: [] as unknown[], isPending: false, isError: false, refetch: vi.fn() },
  setBaseline: vi.fn(), clearBaseline: vi.fn(), role: 'Project Manager',
}));
const idle = () => ({ mutateAsync: vi.fn(), isPending: false });
vi.mock('@/src/hooks/useTasks', () => ({
  useTasks: () => h.tasks,
  useAssignableProfiles: () => ({ data: [], isPending: false, isError: false }),
  useTaskMutations: () => ({
    create: idle(), update: idle(), updateStatus: idle(), remove: idle(), addDependency: idle(), removeDependency: idle(), archive: idle(),
    setBaseline: { mutateAsync: h.setBaseline, isPending: false }, clearBaseline: { mutateAsync: h.clearBaseline, isPending: false },
  }),
}));
vi.mock('@/src/hooks/useMilestones', () => ({
  useMilestones: () => ({ data: [], isPending: false, isError: false }),
  useMilestoneMutations: () => ({ create: idle(), update: idle(), remove: idle(), setTaskMilestone: idle() }),
}));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: h.role, effectiveRole: h.role }) }));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u-1', org_id: 'org-1' }, role: h.role }) }));

import TasksTab from '../tabs/TasksTab';
import '../ProjectGantt';

const year = new Date().getFullYear();
const plan = (start: string, end: string) => ({ baseline_start: `${year}-${start}`, baseline_end: `${year}-${end}`, baseline_set_at: `${year}-02-12T04:00:00Z`, baseline_author: { full_name: 'Maya Lestari' } });
const task = (id: string, name: string, o: object = {}) => ({
  id, name, project_id: 'p1', org_id: 'org-1', status: 'To Do', assignee_id: null, milestone_id: null, parent_task_id: null, archived_at: null,
  start_date: null, end_date: null, created_at: `${year}-01-01T00:00:00Z`, assignee: null, dependencies: [], ...o,
});
const dates = (start: string, end: string) => ({ start_date: `${year}-${start}`, end_date: `${year}-${end}` });
const unplanned = [
  task('p', 'Foundation'),
  task('a', 'Survey the site', { parent_task_id: 'p', status: 'Done', ...dates('03-02', '03-05') }),
  task('b', 'Excavation', { parent_task_id: 'p', status: 'In Progress', percent_complete: 70, ...dates('03-10', '03-28') }),
  task('c', 'Column formwork', { created_at: `${year}-02-20T00:00:00Z`, ...dates('03-12', '03-23') }),
  task('n', 'Handover file'),
];
const withPlan = unplanned.map((t) => t.id === 'a' ? { ...t, ...plan('03-02', '03-05') } : t.id === 'b' ? { ...t, ...plan('03-08', '03-19') } : t);

const renderTimeline = async () => {
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/projects/p1/tasks?view=timeline']}><ToastProvider>
    <TasksTab projectId="p1" projectName="Gudang B" />
  </ToastProvider></MemoryRouter></QueryClientProvider>);
  await screen.findByRole('figure');
};
const cell = (name: string, column: string) => {
  const nameCell = [...document.querySelectorAll<HTMLElement>('[data-slot="gantt-tree-cell"]')].find((c) => within(c).queryByText(name))!;
  return nameCell.querySelector<HTMLElement>(`[data-column="${column}"]`) ?? nameCell.parentElement!.querySelector<HTMLElement>(`[data-column="${column}"]`)!;
};
const bands = () => document.querySelectorAll('[data-slot="gantt-baseline"]');
const toggle = () => screen.getByRole('switch', { name: 'Show baseline' });
const openMenu = async (entry: string) => {
  await userEvent.click(screen.getByRole('button', { name: 'Baseline' }));
  await userEvent.click(await screen.findByRole('menuitem', { name: entry }));
};

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  h.role = 'Project Manager';
  h.tasks.data = withPlan;
  h.setBaseline.mockResolvedValue(3);
  h.clearBaseline.mockResolvedValue(2);
});

describe('timeline with a baseline (#1574)', () => {
  it('draws the bands, the complete and variance columns, and says who set it and when', async () => {
    await renderTimeline();
    expect(toggle()).toBeChecked();
    expect(bands()).toHaveLength(2);
    expect(screen.getByText(/Baseline set 12 Feb by Maya Lestari/)).toBeInTheDocument();
    expect(screen.getByText('Baseline (planned)')).toBeInTheDocument();
    expect(cell('Excavation', 'complete')).toHaveTextContent('70%');
    expect(cell('Foundation', 'complete')).toHaveTextContent('85%');
    expect(cell('Excavation', 'variance')).toHaveTextContent('+9 d');
    expect(cell('Survey the site', 'variance')).toHaveTextContent('On time');
    expect(cell('Foundation', 'variance')).toHaveTextContent('+9 d');
    expect(cell('Column formwork', 'variance')).toHaveTextContent(/^$/);
    expect(screen.getAllByText('Added after baseline')).toHaveLength(1);
  });

  it('marks only the one worst task red, in the tree and beside its bar', async () => {
    await renderTimeline();
    const red = [...document.querySelectorAll('[data-testid="variance-label"][data-worst]')];
    expect(red.length).toBeGreaterThan(0);
    expect(cell('Excavation', 'variance').querySelector('[data-worst]')).toBeTruthy();
    expect(cell('Foundation', 'variance').querySelector('[data-worst]')).toBeNull();
  });

  it('the switch hides the bands and the comparison, and keeps the percent', async () => {
    await renderTimeline();
    await userEvent.click(toggle());
    expect(bands()).toHaveLength(0);
    expect(screen.queryAllByTestId('variance-label')).toHaveLength(0);
    expect(screen.queryByText('Added after baseline')).toBeNull();
    expect(cell('Excavation', 'complete')).toHaveTextContent('70%');
  });

  it('keeps the baseline start and end columns off until they are chosen in Columns', async () => {
    await renderTimeline();
    expect(document.querySelector('[data-column="baselineEnd"]')).toBeNull();
    await userEvent.click(screen.getByTestId('list-columns-button'));
    await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: 'Baseline end' }));
    expect(cell('Excavation', 'baselineEnd')).toHaveTextContent('19 Mar');
  });
});

describe('setting and clearing (#1574)', () => {
  it('names the counts and the baseline it replaces, then saves the whole project', async () => {
    await renderTimeline();
    await openMenu('Set baseline…');
    const dialog = await screen.findByRole('dialog', { name: 'Set baseline for Gudang B?' });
    expect(dialog).toHaveTextContent('This saves the start and end of 3 tasks as the plan. It replaces the baseline set on 12 Feb.');
    expect(dialog).toHaveTextContent('1 task has no dates and is left out. Later changes to the dates do not change the baseline.');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set baseline' }));
    expect(h.setBaseline).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: /Set baseline/ })).toBeNull();
  });

  it('a first baseline replaces nothing, and the held switch has no sentence for a person who can fix it', async () => {
    h.tasks.data = unplanned;
    await renderTimeline();
    expect(toggle()).not.toBeChecked();
    expect(toggle()).toBeDisabled();
    expect(screen.queryByText('No baseline set')).toBeNull();
    await openMenu('Set baseline…');
    expect(await screen.findByRole('dialog')).not.toHaveTextContent('It replaces');
  });

  it('a refusal stays in the open dialog', async () => {
    h.setBaseline.mockRejectedValue(new AppError('only an Admin or a Project Manager can set a baseline', '42501'));
    await renderTimeline();
    await openMenu('Set baseline…');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Set baseline' }));
    expect(await within(dialog).findByText('The baseline was not saved')).toBeInTheDocument();
    expect(dialog).toHaveTextContent('Only an Admin or a Project Manager can set a baseline.');
  });

  it('clear names the count', async () => {
    await renderTimeline();
    await openMenu('Clear baseline…');
    const dialog = await screen.findByRole('dialog', { name: 'Clear baseline for Gudang B?' });
    expect(dialog).toHaveTextContent('2 tasks');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Clear baseline' }));
    expect(h.clearBaseline).toHaveBeenCalledTimes(1);
  });
});

describe('who sees the menu (#1574)', () => {
  it.each(['Executive', 'Engineer', 'Finance'] as Role[])('%s sees the bands and no menu', async (role) => {
    h.role = role;
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/projects/p1/tasks?view=timeline&scope=all']}><ToastProvider><TasksTab projectId="p1" /></ToastProvider></MemoryRouter></QueryClientProvider>);
    await screen.findByRole('figure');
    expect(bands()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: 'Baseline' })).toBeNull();
  });

  it('without a baseline they get one short line', async () => {
    h.role = 'Executive';
    h.tasks.data = unplanned;
    await renderTimeline();
    expect(screen.getByText('No baseline set')).toBeInTheDocument();
    expect(toggle()).toBeDisabled();
  });

  it('the controls belong to the Timeline only', async () => {
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={['/projects/p1/tasks?view=board']}><ToastProvider><TasksTab projectId="p1" /></ToastProvider></MemoryRouter></QueryClientProvider>);
    expect(await screen.findAllByText('Excavation')).not.toHaveLength(0);
    expect(screen.queryByRole('switch', { name: 'Show baseline' })).toBeNull();
  });
});
