import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import React from 'react';
import { DataTable, type Column } from '@/src/components/templates/table';
import type { ProjectWithRefs } from '@/src/lib/db/projects';
import { ProjectTreeDetail, ProjectTreeToggle } from './ProjectTree';
import { ProjectTreeContext, useProjectTree } from './projectTreeState';
await import('./ProjectTreePanel');

const tasksBox = vi.hoisted(() => ({ data: [] as unknown[] | undefined, isPending: false, isError: false, isFetching: false, refetch: vi.fn(), calls: [] as string[] }));
const desktop = vi.hoisted(() => ({ value: true }));
vi.mock('@/src/hooks/useTasks', () => ({ useTasks: (id: string) => { tasksBox.calls.push(id); return tasksBox; } }));
vi.mock('@/src/hooks/useOrgToday', () => ({ useOrgToday: () => '2026-12-23' }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => desktop.value }));

const task = (id: string, parent: string | null, over: Record<string, unknown> = {}) => ({
  id, name: id, parent_task_id: parent, status: 'To Do', start_date: null, end_date: '2027-01-10', archived_at: null, assignee: null, ...over,
});
const projects = [{ id: 'p1', name: 'Jetty' }, { id: 'p2', name: 'Silo' }] as unknown as ProjectWithRefs[];
const columns: Column<ProjectWithRefs>[] = [{ key: 'name', header: 'Project', cell: (p) => p.name }];
const toggle = (p: ProjectWithRefs) => <ProjectTreeToggle project={p} />;
const detail = (p: ProjectWithRefs, card: boolean) => <ProjectTreeDetail project={p} card={card} />;
const onActivate = vi.fn();
const rowKey = (p: ProjectWithRefs) => p.id;

const List: React.FC<{ groupBy?: (p: ProjectWithRefs) => string }> = ({ groupBy }) => {
  const tree = useProjectTree();
  return <ProjectTreeContext.Provider value={tree}>
    <DataTable rows={projects} columns={columns} rowKey={rowKey} engine="grid" onActivate={onActivate} rowLabel={(p) => `Open ${p.name}`}
      groupBy={groupBy} rowExpander={toggle} rowDetail={detail} openRowIds={tree.openIds} />
  </ProjectTreeContext.Provider>;
};
const show = (props = {}) => render(<MemoryRouter><List {...props} /></MemoryRouter>);
const open = async (name = 'Jetty') => userEvent.click(screen.getByRole('button', { name: `Show tasks of ${name}` }));

beforeEach(() => {
  Object.assign(tasksBox, { data: [
    task('Civil', null), task('Piling', 'Civil', { status: 'In Progress' }), task('Pile A', 'Piling', { status: 'Blocked' }),
    task('Pile B', 'Piling', { end_date: '2026-12-20' }), task('Survey', null, { status: 'Done' }), task('Old', null, { archived_at: '2026-01-01' }),
  ], isPending: false, isError: false, calls: [] });
  onActivate.mockClear();
  desktop.value = true;
});

describe.each([['desktop row', true], ['phone card', false]])('QA PMO-013: a project shows its task tree in the list, %s', (_, isDesktop) => {
  beforeEach(() => { desktop.value = isDesktop; });

  it('starts closed and reads no task until a person opens a row', async () => {
    show();
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(tasksBox.calls).toEqual([]);
    await open();
    const panel = await screen.findByRole('region', { name: 'Tasks of Jetty' });
    expect(await within(panel).findByRole('link', { name: /Pile A/ })).toHaveAttribute('href', '/projects/p1/tasks?open=Pile%20A');
    expect(new Set(tasksBox.calls)).toEqual(new Set(['p1']));
    expect(within(panel).getByText('5 tasks')).toBeInTheDocument();
    expect(within(panel).getByText('1 late')).toBeInTheDocument();
    expect(within(panel).getByText('1 blocked')).toBeInTheDocument();
    expect(within(panel).queryByText('Old')).not.toBeInTheDocument();
    expect(within(panel).getByRole('link', { name: 'View all tasks' })).toHaveAttribute('href', '/projects/p1/tasks');
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('folds a parent, and Escape closes the panel and returns focus to its button', async () => {
    show();
    await open();
    await userEvent.click(await screen.findByRole('button', { name: 'Fold subtasks of Piling' }));
    expect(screen.queryByRole('link', { name: /Pile A/ })).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Show tasks of Jetty' })).toHaveFocus();
    expect(onActivate).not.toHaveBeenCalled();
  });

  it('limits a long project and says how many tasks there are', async () => {
    tasksBox.data = Array.from({ length: 30 }, (_u, i) => task(`T${i}`, null));
    show();
    await open();
    expect(await screen.findByText(`Showing ${isDesktop ? 25 : 15} of 30 tasks`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View all 30 tasks' })).toBeInTheDocument();
  });

  it('says when a project has no tasks, and lets a person retry a failed read', async () => {
    tasksBox.data = [];
    const view = show();
    await open();
    expect(await screen.findByText(/No tasks in this project yet/)).toBeInTheDocument();
    view.unmount();
    Object.assign(tasksBox, { data: undefined, isError: true });
    show();
    await open();
    expect(await screen.findByText(/Tasks could not be loaded/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
    expect(tasksBox.refetch).toHaveBeenCalled();
  });
});

it('QA PMO-013: an open group draws no empty row, and a row in a group still opens', async () => {
  show({ groupBy: () => 'Active' });
  const before = screen.getAllByRole('row').length;
  expect(before).toBe(4); // header, group, two projects
  await open('Silo');
  expect(await screen.findByRole('region', { name: 'Tasks of Silo' })).toBeInTheDocument();
});
