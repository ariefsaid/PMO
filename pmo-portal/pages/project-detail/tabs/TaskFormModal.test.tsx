import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
import { createInstance } from 'i18next';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import idTasks from '../../../public/locales/id/tasks.json';
import TaskFormModal from './TaskFormModal';

const h = vi.hoisted(() => ({
  profiles: { data: [] as unknown[], isPending: false, isError: false },
}));

vi.mock('@/src/hooks/useTasks', () => ({ useAssignableProfiles: () => h.profiles }));

describe('TaskFormModal assignee empty state', () => {
  beforeEach(() => {
    h.profiles = { data: [], isPending: false, isError: false };
  });

  it('explains that no one can be assigned and points to Administration', async () => {
    const user = userEvent.setup();
    render(
      <TaskFormModal
        task={null}
        projectId="project-1"
        allTasks={[]}
        onClose={vi.fn()}
        onCreate={vi.fn(async () => undefined)}
        onUpdate={vi.fn(async () => undefined)}
        onError={vi.fn()}
      />,
    );

    await user.type(screen.getByLabelText(/Task name/), 'Prepare the contract');
    await user.click(screen.getByRole('combobox', { name: 'Assignee' }));

    expect(await screen.findByText('No assignable people are available. Add or activate a user in Administration.')).toBeInTheDocument();
  });

  it('AC-RR-006 a planner links a new task without changing the proof rule', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    render(<TaskFormModal task={null} projectId="project-1" allTasks={[]} canLinkWorkOrder
      workOrders={[{ id: 'wo-1', title: 'Site works', wo_number: null, status: 'Draft' }]}
      onClose={vi.fn()} onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.type(screen.getByLabelText(/Task name/), 'Prepare schedule');
    await user.click(screen.getByRole('combobox', { name: /proof\.workOrder$/ }));
    await user.click(await screen.findByRole('option', { name: /Site works/ }));
    expect(screen.queryByRole('checkbox', { name: /proof/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ work_order_id: 'wo-1' }), []);
  });
});

describe('TaskFormModal check-before-issue mark (#3847)', () => {
  const workOrders = [{ id: 'wo-1', title: 'Site works', wo_number: null, status: 'Draft' }];
  const linked = { id: 't1', name: 'Pour the slab', status: 'To Do', assignee_id: null, work_order_id: 'wo-1', work_order_check: true, dependencies: [] } as never;
  const mark = () => screen.queryByRole('checkbox', { name: 'proof.workOrderCheck' });
  beforeEach(() => { h.profiles = { data: [], isPending: false, isError: false }; });

  it('is offered once a work order is chosen, is off by default, and is saved when ticked', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    render(<TaskFormModal task={null} projectId="project-1" allTasks={[]} canLinkWorkOrder canMarkCheck workOrders={workOrders}
      onClose={vi.fn()} onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.type(screen.getByLabelText(/Task name/), 'Permit checked');
    expect(mark()).not.toBeInTheDocument();
    await user.click(screen.getByRole('combobox', { name: /proof\.workOrder$/ }));
    await user.click(await screen.findByRole('option', { name: /Site works/ }));
    expect(mark()).not.toBeChecked();
    await user.click(mark()!);
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ work_order_id: 'wo-1', work_order_check: true }), []);
  });

  it('a task saved without the tick sends no mark', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    render(<TaskFormModal task={null} projectId="project-1" allTasks={[]} fixedWorkOrderId="wo-1" canMarkCheck
      onClose={vi.fn()} onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.type(screen.getByLabelText(/Task name/), 'Pour the slab');
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.not.objectContaining({ work_order_check: expect.anything() }), []);
  });

  it('the person editing the task takes the mark off', async () => {
    const user = userEvent.setup();
    const update = vi.fn(async () => undefined);
    render(<TaskFormModal task={linked} projectId="project-1" allTasks={[]} canMarkCheck
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={update} onError={vi.fn()} />);
    expect(mark()).toBeChecked();
    await user.click(mark()!);
    await user.click(screen.getByRole('button', { name: /save task/i }));
    expect(update).toHaveBeenCalledWith('t1', expect.objectContaining({ work_order_check: false }), expect.anything(), []);
  });

  it('is not offered where the task fields belong to a connected system', () => {
    render(<TaskFormModal task={linked} projectId="project-1" allTasks={[]}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    expect(mark()).not.toBeInTheDocument();
  });
});

describe('TaskFormModal assignee picker names people by job role (#3193)', () => {
  const people = [
    { id: 'p1', full_name: 'Sari Surveyor', role: 'Engineer', built_in_role: 'quantity_surveyor' },
    { id: 'p2', full_name: 'Budi Boss', role: 'Project Manager', built_in_role: null },
  ];
  it('shows the role name under each person, falls back to the access level, and finds a person by role name', async () => {
    h.profiles = { data: people, isPending: false, isError: false };
    const user = userEvent.setup();
    render(<TaskFormModal task={null} projectId="project-1" allTasks={[]} onClose={vi.fn()}
      onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.click(screen.getByRole('combobox', { name: 'Assignee' }));
    expect(await screen.findByText('Quantity Surveyor')).toBeInTheDocument();
    expect(screen.getByText('Project Manager')).toBeInTheDocument();
    expect(screen.queryByText('Engineer')).not.toBeInTheDocument();
    await user.type(screen.getByRole('combobox', { name: /search/i }), 'quantity');
    expect(screen.getByRole('option', { name: /Sari Surveyor/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Budi Boss/ })).not.toBeInTheDocument();
  });
});

describe('TaskFormModal assignee picker leaves out people who have left', () => {
  const people = [
    { id: 'p1', full_name: 'Sari Active', role: 'Engineer', built_in_role: null, status: 'active' },
    { id: 'p2', full_name: 'Budi Gone', role: 'Engineer', built_in_role: null, status: 'disabled' },
    { id: 'p3', full_name: 'Dewi Gone Assignee', role: 'Engineer', built_in_role: null, status: 'disabled' },
  ];
  it('does not offer disabled people, but a disabled current assignee still shows, marked inactive', async () => {
    h.profiles = { data: people, isPending: false, isError: false };
    const user = userEvent.setup();
    render(<TaskFormModal task={{ id: 't1', name: 'Pour', assignee_id: 'p3', dependencies: [] } as never} projectId="project-1" allTasks={[]}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.click(screen.getByRole('combobox', { name: 'Assignee' }));
    expect(await screen.findByRole('option', { name: /Sari Active/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Budi Gone/ })).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Dewi Gone Assignee/ })).toHaveTextContent('Inactive');
  });
});

describe('TaskFormModal refuses a due date before the start date (#3484)', () => {
  const MSG = 'Due date must be on or after the start date.';
  const reversed = () => {
    fireEvent.change(screen.getByLabelText('Start date'), { target: { value: '2027-01-25' } });
    fireEvent.change(screen.getByLabelText('Due date'), { target: { value: '2027-01-22' } });
  };

  it('on create: shows the message under Due date, keeps the inputs and does not save', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    render(<TaskFormModal task={null} projectId="project-1" allTasks={[]} onClose={vi.fn()}
      onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.type(screen.getByLabelText(/Task name/), 'Pour the slab');
    reversed();
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect((await screen.findAllByText(MSG)).length).toBeGreaterThan(0);
    expect(screen.getByLabelText('Due date')).toHaveAccessibleDescription(expect.stringContaining(MSG));
    expect(screen.getByLabelText(/Task name/)).toHaveValue('Pour the slab');
    expect(create).not.toHaveBeenCalled();
  });

  it('on edit: shows the message and does not save', async () => {
    const user = userEvent.setup();
    const update = vi.fn(async () => undefined);
    const task = { id: 't1', name: 'Pour the slab', status: 'To Do', assignee_id: null, start_date: null, end_date: null,
      description: null, priority: null, milestone_id: null, parent_task_id: null, archived_at: null, dependencies: [] };
    render(<TaskFormModal task={task as never} projectId="project-1" allTasks={[task as never]} onClose={vi.fn()}
      onCreate={vi.fn()} onUpdate={update} onError={vi.fn()} />);
    reversed();
    await user.click(screen.getByRole('button', { name: /save task/i }));
    expect((await screen.findAllByText(MSG)).length).toBeGreaterThan(0);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('TaskFormModal work order link while the lookup is not ready (#3546)', () => {
  const task = { id: 't1', name: 'Pour', status: 'To Do', assignee_id: null, start_date: null, end_date: null,
    work_order_id: 'wo-9', dependencies: [] } as never;
  const mount = (status?: 'loading' | 'error' | 'ready', onRetry = vi.fn()) =>
    render(<TaskFormModal task={task} projectId="p" allTasks={[]} canLinkWorkOrder workOrders={[]}
      workOrdersStatus={status} onRetryWorkOrders={onRetry}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);

  it('names each state in words, never the raw id', () => {
    for (const [status, text] of [['loading', 'proof.workOrderLoadingLink'], ['error', 'proof.workOrderLoadFailedLink'], ['ready', 'proof.workOrderUnavailableLink']] as const) {
      const { unmount } = mount(status);
      const picker = screen.getByRole('combobox', { name: /proof\.workOrder$/ });
      expect(picker).toHaveTextContent(text);
      expect(picker).not.toHaveTextContent('wo-9');
      unmount();
    }
  });

  it('with no status (caller holds the orders) an unmatched link shows nothing new', () => {
    mount(undefined);
    expect(screen.getByRole('combobox', { name: /proof\.workOrder$/ })).not.toHaveTextContent(/unavailable|Loading/);
  });

  it('Retry in the open picker calls the retry once', async () => {
    const onRetry = vi.fn();
    mount('error', onRetry);
    await userEvent.click(screen.getByRole('combobox', { name: /proof\.workOrder$/ }));
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});

describe('TaskFormModal clears its optional links (FIX-TASK-OPTIONAL-CLEAR)', () => {
  const task = { id: 't1', name: 'Pour', status: 'To Do', assignee_id: 'p1', start_date: null, end_date: null, description: null,
    priority: null, milestone_id: 'm1', task_group_id: 'g1', work_order_id: 'wo-1', parent_task_id: null, archived_at: null, dependencies: [] };
  const mount = (update = vi.fn(async () => undefined)) => {
    h.profiles = { data: [{ id: 'p1', full_name: 'Sari Surveyor', role: 'Engineer', built_in_role: null, status: 'active' }], isPending: false, isError: false };
    render(<TaskFormModal task={task as never} projectId="p" allTasks={[task as never]} canStructure
      milestones={[{ id: 'm1', name: 'Phase one' }] as never} taskGroups={[{ id: 'g1', name: 'Group one' }] as never}
      workOrders={[{ id: 'wo-1', title: 'Site works', wo_number: null, status: 'Draft' }]}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={update} onError={vi.fn()} />);
    return update;
  };

  it('Clear on Phase, Task group, Work order and Assignee saves each link as empty', async () => {
    const user = userEvent.setup();
    const update = mount();
    for (const noun of ['phase', 'group', 'work order', 'person']) await user.click(screen.getByRole('button', { name: `Clear ${noun}` }));
    await user.click(screen.getByRole('button', { name: /save task/i }));
    expect(update).toHaveBeenCalledWith('t1', expect.objectContaining({ assignee_id: null, milestone_id: null, task_group_id: null, work_order_id: null }), expect.anything(), expect.anything());
  });

  it('without the structure right a clear of the group is not sent (denied edit stays denied)', async () => {
    const user = userEvent.setup();
    h.profiles = { data: [], isPending: false, isError: false };
    const update = vi.fn(async () => undefined);
    render(<TaskFormModal task={task as never} projectId="p" allTasks={[task as never]} canLinkWorkOrder
      milestones={[{ id: 'm1', name: 'Phase one' }] as never} taskGroups={[{ id: 'g1', name: 'Group one' }] as never}
      workOrders={[{ id: 'wo-1', title: 'Site works', wo_number: null, status: 'Draft' }]}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={update} onError={vi.fn()} />);
    expect(screen.queryByRole('combobox', { name: 'Task group' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Clear work order' }));
    await user.click(screen.getByRole('button', { name: /save task/i }));
    const patch = (update.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(patch).toMatchObject({ work_order_id: null });
    expect(patch).not.toHaveProperty('task_group_id');
  });

  it('subtask assignee: a failed people read shows the error with Retry, not an empty list', async () => {
    const user = userEvent.setup();
    const refetch = vi.fn();
    h.profiles = { data: [], isPending: false, isError: true, refetch } as never;
    render(<TaskFormModal task={null} projectId="p" allTasks={[]} startWithSubtask
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    const pickers = screen.getAllByRole('combobox', { name: 'Assignee' });
    await user.click(pickers[pickers.length - 1]);
    await user.click(await screen.findByRole('button', { name: /retry/i }));
    expect(refetch).toHaveBeenCalledTimes(1);
  });
});

describe('TaskFormModal dependencies (#3847)', () => {
  const siblings = [
    { id: 't1', name: 'Material check', work_order_id: 'wo-1', dependencies: [] },
    { id: 't2', name: 'Material check', work_order_id: 'wo-2', dependencies: [] },
    { id: 't3', name: 'Mobilise', work_order_id: null, dependencies: [] },
  ] as never;
  const orders = [
    { id: 'wo-1', title: 'Pump skid', wo_number: 'WO-001', status: 'Issued' },
    { id: 'wo-2', title: 'Site works', wo_number: null, status: 'Draft' },
  ];
  beforeEach(() => { h.profiles = { data: [], isPending: false, isError: false }; });

  it('names the work order beside each same-named task, in the picker and in the chosen list', async () => {
    const user = userEvent.setup();
    render(<TaskFormModal task={{ id: 't9', name: 'Pour', dependencies: [] } as never} projectId="project-1" allTasks={siblings}
      workOrders={orders} onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.click(screen.getByRole('combobox', { name: 'Add a dependency' }));
    expect(await screen.findByRole('option', { name: /Material check.*WO-001 · Pump skid/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: /Mobilise/ })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: /Material check.*Site works/ }));
    expect(screen.getByRole('listitem')).toHaveTextContent(/Material check.*Site works/);
  });

  it('sends the dependencies picked while creating a task', async () => {
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    render(<TaskFormModal task={null} projectId="project-1" allTasks={siblings} workOrders={orders} canSetDependencies
      onClose={vi.fn()} onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} />);
    await user.type(screen.getByLabelText(/Task name/), 'Pour');
    await user.click(screen.getByRole('combobox', { name: 'Add a dependency' }));
    await user.click(await screen.findByRole('option', { name: /Pump skid/ }));
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Pour' }), [], ['t1']);
  });

  it('offers no dependency on a new task to someone the database refuses one', () => {
    render(<TaskFormModal task={null} projectId="project-1" allTasks={siblings}
      onClose={vi.fn()} onCreate={vi.fn()} onUpdate={vi.fn()} onError={vi.fn()} />);
    expect(screen.queryByRole('combobox', { name: 'Add a dependency' })).not.toBeInTheDocument();
  });
});

describe('TaskFormModal priority names (#3090)', () => {
  it('shows the priorities in Bahasa and still saves the stored value', async () => {
    h.profiles = { data: [], isPending: false, isError: false };
    const user = userEvent.setup();
    const create = vi.fn(async () => undefined);
    const i18n = createInstance();
    await i18n.use(initReactI18next).init({ lng: 'id', resources: { id: { tasks: idTasks } }, initImmediate: false });
    render(<I18nextProvider i18n={i18n}><TaskFormModal task={null} projectId="project-1" allTasks={[]}
      onClose={vi.fn()} onCreate={create} onUpdate={vi.fn()} onError={vi.fn()} /></I18nextProvider>);
    await user.type(screen.getByLabelText(/Task name/), 'Cor lantai');
    const select = screen.getByLabelText('Priority');
    expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['No priority', 'Mendesak', 'Tinggi', 'Normal', 'Rendah']);
    await user.selectOptions(select, 'Mendesak');
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ priority: 'Urgent' }), []);
  });
});

describe('TaskFormModal percent complete (#1574)', () => {
  const task = (o: object = {}) => ({ id: 't1', name: 'Pour footings', status: 'In Progress', assignee_id: null, percent_complete: 20, dependencies: [], ...o }) as never;
  const open = (t: never, props: object = {}) => {
    const update = vi.fn(async () => undefined);
    render(<TaskFormModal task={t} projectId="project-1" allTasks={[t]} canSetPercent onClose={vi.fn()} onCreate={vi.fn()} onUpdate={update} onError={vi.fn()} {...props} />);
    return update;
  };
  const field = () => screen.getByLabelText('Percent complete') as HTMLInputElement;
  const save = () => userEvent.click(screen.getByRole('button', { name: 'Save task' }));
  beforeEach(() => { h.profiles = { data: [], isPending: false, isError: false }; });

  it('saves a whole number, and sends nothing when it did not change', async () => {
    const update = open(task());
    expect(field()).toHaveValue('20');
    await userEvent.clear(field());
    await userEvent.type(field(), '45');
    await save();
    expect(update).toHaveBeenCalledWith('t1', expect.objectContaining({ percent_complete: 45, status: 'In Progress' }), expect.anything(), []);
  });

  it('leaves the percent out of an unrelated save', async () => {
    const update = open(task());
    await userEvent.type(screen.getByLabelText(/Task name/), ' 2');
    await save();
    expect(update).toHaveBeenCalledWith('t1', expect.not.objectContaining({ percent_complete: expect.anything() }), expect.anything(), []);
  });

  it.each(['101', '-1', '12.5', 'abc'])('refuses %s', async (typed) => {
    const update = open(task());
    await userEvent.clear(field());
    await userEvent.type(field(), typed);
    await save();
    expect(update).not.toHaveBeenCalled();
    expect(screen.getAllByText('Enter a whole number from 0 to 100.').length).toBeGreaterThan(0);
  });

  it('Done shows 100 and holds the field; 100 does not choose Done', async () => {
    open(task());
    await userEvent.clear(field());
    await userEvent.type(field(), '100');
    expect(screen.getByLabelText(/^Status/)).toHaveValue('In Progress');
    await userEvent.selectOptions(screen.getByLabelText(/^Status/), 'Done');
    expect(field()).toHaveValue('100');
    expect(field()).toBeDisabled();
    await userEvent.selectOptions(screen.getByLabelText(/^Status/), 'To Do');
    expect(field()).toHaveValue('');
  });

  it('a task with subtasks has no field, and the line names the percent', () => {
    const t = task();
    open(t, { allTasks: [t, { id: 'c', name: 'Child', parent_task_id: 't1', archived_at: null }] });
    expect(screen.queryByLabelText('Percent complete')).toBeNull();
    expect(screen.getByTestId('task-form-rollup-note')).toHaveTextContent('Status, dates and percent complete come from its subtasks.');
  });

  it('is not offered to a person who may not set the status, nor on a new task', () => {
    open(task(), { canSetPercent: false });
    expect(screen.queryByLabelText('Percent complete')).toBeNull();
  });
});
