import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from '@/src/components/admin/SettingsSave';

const h = vi.hoisted(() => ({ detail: vi.fn(), guardedSave: vi.fn(), guardedArchive: vi.fn(), save: vi.fn(), archive: vi.fn(), may: vi.fn(() => true), list: [] as unknown[] }));
vi.mock('@/src/hooks/useTaskTemplates', () => ({
  useTaskTemplates: () => ({ data: h.list, isPending: false, isError: false }),
  useTaskTemplate: (id: string | null) => ({ data: id ? h.detail() : undefined, refetch: async () => ({ data: h.detail() }) }),
  useSaveTaskTemplate: () => ({ saveIfUnchanged: { mutateAsync: h.guardedSave }, archiveIfUnchanged: { mutateAsync: h.guardedArchive }, save: { mutateAsync: h.save, isPending: false }, archive: { mutateAsync: h.archive, isPending: false } }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => h.may }));
vi.mock('@/src/hooks/useJobRoleOptions', () => ({
  useJobRoleOptions: () => [{ value: '', label: '' }, { value: '__manager', label: 'Managers', disabled: true }, { value: 'planner', label: 'Planner' }],
}));

import TaskTemplates from './TaskTemplates';
import { ToastProvider } from '@/src/components/blocks/Toast';

const renderPage = () => render(<ToastProvider><TaskTemplates /></ToastProvider>);

beforeEach(() => { h.detail.mockReset(); h.guardedSave.mockReset(); h.guardedArchive.mockReset(); h.archive.mockReset(); h.save.mockReset(); h.save.mockResolvedValue('t1'); h.may.mockReturnValue(true); h.list = []; });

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

  it('renders the list inside the list page template under the one Administration title, with the show filter in its toolbar', () => {
    h.list = [{ id: 't1', name: 'Site start', recordType: 'project', autoEvent: null, taskCount: 2, archivedAt: null }];
    renderPage();
    expect(screen.queryByTestId('list-page-header')).toBeNull();
    expect(screen.getByRole('button', { name: 'New template' })).toBeInTheDocument();
    const card = screen.getByText('Site start').closest('[data-slot="card"]') as HTMLElement;
    expect(card).toContainElement(screen.getByRole('button', { name: 'Archived' }));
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

  it('saves the tasks in the order they were moved to (#2989)', async () => {
    const dialog = await openNew();
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Name/ }), 'Mobilisation');
    await addTasks(dialog, ['Mobilise', 'Permit', 'Coat']);
    expect(within(dialog).getByRole('button', { name: 'Move task 1 up' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Move task 3 down' })).toBeDisabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move task 3 up' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move task 1 down' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save template' }));
    expect(h.save.mock.calls[0][0].input.tasks.map((task: { name: string }) => task.name)).toEqual(['Coat', 'Mobilise', 'Permit']);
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

describe('Task templates in the Administration save bar', () => {
  const page = () => <MemoryRouter><ToastProvider><SettingsSaveProvider administration>
    <TaskTemplates /><SettingsSaveAction />
  </SettingsSaveProvider></ToastProvider></MemoryRouter>;
  const stage = async (name: string) => {
    await userEvent.click(screen.getAllByRole('button', { name: 'New template' })[0]);
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByRole('textbox', { name: /^Name/ }), name);
    await addTasks(dialog, ['Mobilise']);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Apply change' }));
  };
  const save = () => screen.getByRole('button', { name: 'Save changes' });
  const existing = { id: 't1', name: 'Site start', recordType: 'project', autoEvent: null, archivedAt: null,
    tasks: [{ key: 'a', name: 'Mobilise', description: null, parentKey: null, owner: { kind: 'none' }, timing: null, dependsOn: [] }] };

  it('keeps new templates local through reset, access loss and a partial retry', async () => {
    const view = render(page());
    await stage('Discard');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.queryByText(/Discard/)).toBeNull();
    await stage('First');
    expect(screen.getByText('Changed')).toBeVisible();
    await stage('Second');
    expect(h.save).not.toHaveBeenCalled();
    h.may.mockReturnValue(false);
    view.rerender(page());
    expect(save()).toBeDisabled();
    expect(screen.queryByText(/First/)).toBeNull();
    h.may.mockReturnValue(true);
    view.rerender(page());
    h.save.mockResolvedValueOnce('t1').mockRejectedValueOnce(new Error('TTPL_INVALID'));
    await userEvent.click(save());
    await screen.findByText(/Some changes were not saved/);
    expect(screen.queryByText(/First/)).toBeNull();
    await userEvent.click(save());
    expect(h.save.mock.calls.map(([v]) => v.input.name)).toEqual(['First', 'Second', 'Second']);
  });

  it('compares the original task details again before applying edits', async () => {
    h.list = [{ ...existing, taskCount: 1 }];
    h.detail.mockReturnValue(existing);
    render(page());
    await userEvent.click(screen.getByRole('button', { name: 'Site start' }));
    const dialog = within(screen.getByRole('dialog'));
    await userEvent.type(dialog.getByRole('textbox', { name: /^Name/ }), ' updated');
    await userEvent.click(dialog.getByRole('button', { name: 'Apply change' }));
    expect(h.save).not.toHaveBeenCalled();
    h.detail.mockReturnValue({ ...existing, tasks: [{ ...existing.tasks[0], name: 'Changed' }] });
    await userEvent.click(save());
    await screen.findByText(/This row changed/);
    expect(h.save).not.toHaveBeenCalled();
  });

  it('retains the proposal when a competing write wins after the last refresh', async () => {
    h.list = [{ ...existing, taskCount: 1 }];
    h.detail.mockReturnValue(existing);
    h.guardedSave.mockRejectedValueOnce(new Error('TTPL_CONFLICT'));
    render(page());
    await userEvent.click(screen.getByRole('button', { name: 'Site start' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), ' edited');
    await userEvent.click(screen.getByRole('button', { name: 'Apply change' }));
    await userEvent.click(save());
    expect(h.guardedSave).toHaveBeenCalledWith({ before: existing, input: expect.objectContaining({ name: 'Site start edited' }) });
    await screen.findByText(/This row changed/);
    expect(screen.getByRole('button', { name: 'Site start edited' })).toBeDisabled();
    expect(save()).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.queryByText(/This row changed/)).toBeNull();
  });

  it('restores the staged edit when undoing a later archive', async () => {
    h.list = [{ ...existing, taskCount: 1 }];
    h.detail.mockReturnValue(existing);
    render(page());
    await userEvent.click(screen.getByRole('button', { name: 'Site start' }));
    await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), ' edited');
    await userEvent.click(screen.getByRole('button', { name: 'Apply change' }));
    await userEvent.click(screen.getByRole('button', { name: 'Site start edited' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Archive' }).at(-1)!);
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await userEvent.click(save());
    expect(h.archive).not.toHaveBeenCalled();
    expect(h.save).not.toHaveBeenCalled();
    expect(h.guardedSave).toHaveBeenCalledWith({ before: existing, input: expect.objectContaining({ name: 'Site start edited' }) });
  });

  it.each([true, false])('pauses the open editor across permission loss (already staged %s)', async staged => {
    const view = render(page());
    if (staged) {
      await stage('First');
      await userEvent.click(screen.getByRole('button', { name: 'First' }));
    } else await userEvent.click(screen.getAllByRole('button', { name: 'New template' })[0]);
    await userEvent.type(screen.getByRole('textbox', { name: /^Name/ }), 'Updated');
    h.may.mockReturnValue(false);
    view.rerender(page());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(save()).toBeDisabled();
    h.may.mockReturnValue(true);
    view.rerender(page());
    expect(screen.getByRole('textbox', { name: /^Name/ })).toHaveValue(staged ? 'FirstUpdated' : 'Updated');
    expect(h.save).not.toHaveBeenCalled();
  });

  it('keeps an archive reversible until the section is saved', async () => {
    h.list = [{ ...existing, taskCount: 1 }];
    h.detail.mockReturnValue(existing);
    render(page());
    await userEvent.click(screen.getByRole('button', { name: 'Site start' }));
    await userEvent.click(screen.getByRole('button', { name: 'Archive' }));
    await userEvent.click(screen.getAllByRole('button', { name: 'Archive' }).at(-1)!);
    expect(h.archive).not.toHaveBeenCalled();
    await userEvent.click(save());
    expect(h.archive).not.toHaveBeenCalled();
    expect(h.guardedArchive).toHaveBeenCalledWith(existing);
  });
});
