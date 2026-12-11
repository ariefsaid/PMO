import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

const h = vi.hoisted(() => ({ save: vi.fn(), archive: vi.fn(), may: vi.fn(() => true), list: [] as unknown[] }));
vi.mock('@/src/hooks/useTaskTemplates', () => ({
  useTaskTemplates: () => ({ data: h.list, isPending: false, isError: false }),
  useTaskTemplate: () => ({ data: undefined }),
  useSaveTaskTemplate: () => ({ save: { mutateAsync: h.save, isPending: false }, archive: { mutateAsync: h.archive, isPending: false } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may }));
vi.mock('@/src/hooks/useJobRoleOptions', () => ({
  useJobRoleOptions: () => [{ value: '', label: '' }, { value: '__manager', label: 'Managers', disabled: true }, { value: 'planner', label: 'Planner' }],
}));

import TaskTemplates from './TaskTemplates';
import { ToastProvider } from '@/src/components/ui';

const renderPage = () => render(<ToastProvider><TaskTemplates /></ToastProvider>);

beforeEach(() => { h.save.mockReset(); h.save.mockResolvedValue('t1'); h.may.mockReturnValue(true); h.list = []; });

const openNew = async () => {
  renderPage();
  await userEvent.click(screen.getAllByRole('button', { name: 'New template' })[0]);
  return screen.getByRole('dialog', { name: 'New task template' });
};
const addTasks = async (dialog: HTMLElement, names: string[]) => {
  for (const [i, name] of names.entries()) {
    if (i > 0) await userEvent.click(within(dialog).getByRole('button', { name: 'Add a task' }));
    await userEvent.type(within(dialog).getByRole('textbox', { name: `Task ${i + 1}` }), name);
  }
};
const startsAfter = async (dialog: HTMLElement, line: number, other: RegExp) => {
  const buttons = within(dialog).getAllByRole('button', { name: /starts after/i });
  await userEvent.click(buttons[line - 1]);
  await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: other }));
  await userEvent.keyboard('{Escape}');
};

describe('Administration › Task templates (#3194)', () => {
  it('shows nothing to a non-Admin', () => {
    h.may.mockReturnValue(false);
    renderPage();
    expect(screen.queryByRole('button', { name: 'New template' })).toBeNull();
  });

  it('renders the list inside the list page template, with the show filter in its toolbar', () => {
    h.list = [{ id: 't1', name: 'Site start', recordType: 'project', autoEvent: null, taskCount: 2, archivedAt: null }];
    renderPage();
    const header = screen.getByTestId('list-page-header');
    expect(within(header).getByRole('heading', { name: 'Task templates' })).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'New template' })).toBeInTheDocument();
    expect(header.parentElement).toContainElement(screen.getByText('Site start'));
    expect(header.parentElement).toContainElement(screen.getByRole('button', { name: 'Archived' }));
  });

  it('AC-TTPL-020 a subtask can only go under a main task, never under a subtask', async () => {
    const dialog = await openNew();
    await addTasks(dialog, ['Mobilise', 'Permit', 'Coat']);
    await userEvent.selectOptions(within(dialog).getAllByRole('combobox', { name: 'Subtask of' })[1], '1. Mobilise');
    // Task 1 now has a subtask, so it is offered no parent; task 3 may go under task 1 only.
    const parents = within(dialog).getAllByRole('combobox', { name: 'Subtask of' });
    expect(parents).toHaveLength(2);
    const options = within(parents[1]).getAllByRole('option').map((o) => o.textContent);
    expect(options).toContain('1. Mobilise');
    expect(options).not.toContain('2. Permit');
  });

  it('AC-TTPL-020 an order that loops is blocked with the line named, before any request', async () => {
    const dialog = await openNew();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Name/ }), 'Mobilisation');
    await addTasks(dialog, ['Mobilise', 'Coat']);
    await startsAfter(dialog, 2, /Mobilise/);
    await startsAfter(dialog, 1, /Coat/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save template' }));
    expect(within(dialog).getByText(/Task 1: this order makes a loop/)).toBeInTheDocument();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('AC-TTPL-020 owner and date choices follow what the template is about', async () => {
    const dialog = await openNew();
    const owner = () => within(within(dialog).getByRole('combobox', { name: 'Owner' })).getAllByRole('option').map((o) => o.textContent);
    expect(owner()).toContain('Responsible person');
    expect(within(dialog).getByRole('combobox', { name: 'Create the tasks' })).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'About' }), 'purchase');
    expect(owner()).toContain('Requester');
    expect(owner()).not.toContain('Responsible person');
    const anchors = within(within(dialog).getByRole('combobox', { name: 'Dates from' })).getAllByRole('option').map((o) => o.textContent);
    expect(anchors).toEqual(['No dates', 'Day applied']);
    // A purchase template has no automatic trigger.
    expect(within(dialog).queryByRole('combobox', { name: 'Create the tasks' })).toBeNull();
  });

  it('AC-TTPL-020 save sends the whole template: subtask, owners, timing and order', async () => {
    const dialog = await openNew();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Name/ }), 'Mobilisation');
    await addTasks(dialog, ['Mobilise', 'Permit', 'Coat']);
    await userEvent.selectOptions(within(dialog).getAllByRole('combobox', { name: 'Subtask of' })[1], '1. Mobilise');
    const owners = within(dialog).getAllByRole('combobox', { name: 'Owner' });
    await userEvent.selectOptions(owners[0], 'field:responsible_person');
    await userEvent.selectOptions(owners[1], 'role:planner');
    await userEvent.selectOptions(within(dialog).getAllByRole('combobox', { name: 'Dates from' })[0], 'start');
    const took = within(dialog).getByRole('textbox', { name: 'Takes (days)' });
    await userEvent.clear(took); await userEvent.type(took, '2');
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: 'Create the tasks' }), 'work_order_captured');
    await startsAfter(dialog, 3, /Mobilise/);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save template' }));
    expect(h.save).toHaveBeenCalledTimes(1);
    const { id, input } = h.save.mock.calls[0][0];
    expect(id).toBeNull();
    expect(input).toMatchObject({ name: 'Mobilisation', recordType: 'work_order', autoEvent: 'work_order_captured' });
    const [a, b, c] = input.tasks;
    expect(a).toMatchObject({ name: 'Mobilise', parentKey: null, owner: { kind: 'field', field: 'responsible_person' }, timing: { anchor: 'start', startOffsetDays: 0, durationDays: 2 } });
    expect(b).toMatchObject({ name: 'Permit', parentKey: a.key, owner: { kind: 'job_role', jobRole: 'planner' }, timing: null });
    expect(c).toMatchObject({ name: 'Coat', dependsOn: [a.key] });
  });
});
