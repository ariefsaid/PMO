import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithQueryClient as render } from '@/test/renderWithQueryClient';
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
    await user.click(screen.getByRole('combobox', { name: /work.?order/i }));
    await user.click(await screen.findByRole('option', { name: /Site works/ }));
    expect(screen.queryByRole('checkbox', { name: /proof/i })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /create task/i }));
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ work_order_id: 'wo-1' }), []);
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
