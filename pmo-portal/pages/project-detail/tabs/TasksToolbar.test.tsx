/**
 * The Tasks tab's bulk selection bar (#3278): what a selection offers, and that an action only
 * applies once it has a value. The bar is the block's `bulkBar` slot, so it is tested on its own.
 * The split Create (#3194) is the block's primaryAction, so it is tested on its own too.
 */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { TasksBulkBar, TasksCreateAction } from './TasksToolbar';

const t = ((_key: string, defaultValue?: string) => defaultValue ?? _key) as never;

const baseProps = () => ({
  t,
  selectedCount: 2,
  canBulkStatus: true,
  canBulkEdit: true,
  canBulkArchive: true,
  bulkAction: null as 'status' | 'assignee' | 'due' | 'archive' | null,
  setBulkAction: vi.fn(),
  canApplyBulk: true,
  bulkStatus: '' as const,
  setBulkStatus: vi.fn(),
  bulkAssignee: '',
  setBulkAssignee: vi.fn(),
  bulkDueDate: '',
  setBulkDueDate: vi.fn(),
  bulkClearDueDate: false,
  setBulkClearDueDate: vi.fn(),
  bulkPending: false,
  onApplyBulk: vi.fn(),
  onClearSelection: vi.fn(),
  selectedActiveCount: 2,
  assignableProfiles: [{ id: 'u1', full_name: 'Sam Member' }] as never,
});

describe('TasksBulkBar — bulk reassign picker (#3551)', () => {
  const people = [
    { id: 'u1', full_name: 'Sam Member', email: 'sam@corp.example', role: 'Engineer', built_in_role: null, status: 'active' },
    { id: 'u2', full_name: 'Tata Still', email: null, role: 'Finance', built_in_role: null, status: 'active' },
    { id: 'u3', full_name: 'Noor Gone', email: 'noor@corp.example', role: 'Engineer', built_in_role: null, status: 'disabled' },
  ];
  it('offers a searchable person list, keeps Unassigned reachable, and leaves out people who have left', async () => {
    render(<TasksBulkBar {...baseProps()} bulkAction="assignee" assignableProfiles={people as never} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee for selected tasks' }));
    expect(await screen.findByRole('option', { name: /Sam Member/ })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Unassigned' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Noor Gone/ })).not.toBeInTheDocument();
    await userEvent.type(await screen.findByRole('combobox', { name: /^(search|cari) /i }), 'sam@corp.example');
    expect(screen.getByRole('option', { name: /Sam Member/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Tata Still/ })).not.toBeInTheDocument();
  });

  it('writes the chosen person id, the Unassigned sentinel, and a clear as three separate values', async () => {
    const props = baseProps();
    const view = render(<TasksBulkBar {...props} bulkAction="assignee" assignableProfiles={people as never} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee for selected tasks' }));
    await userEvent.click(await screen.findByRole('option', { name: /Sam Member/ }));
    expect(props.setBulkAssignee).toHaveBeenLastCalledWith('u1');
    view.rerender(<TasksBulkBar {...props} bulkAction="assignee" assignableProfiles={people as never} bulkAssignee="u1" />);
    expect(screen.getByRole('combobox', { name: 'Assignee for selected tasks' })).toHaveTextContent('Sam Member');
    await userEvent.click(screen.getByRole('combobox', { name: 'Assignee for selected tasks' }));
    await userEvent.click(await screen.findByRole('option', { name: 'Unassigned' }));
    expect(props.setBulkAssignee).toHaveBeenLastCalledWith('__unassigned__');
    view.rerender(<TasksBulkBar {...props} bulkAction="assignee" assignableProfiles={people as never} bulkAssignee="__unassigned__" />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear person' }));
    expect(props.setBulkAssignee).toHaveBeenLastCalledWith('');
  });

  it('shows a loading picker while the people read is pending', () => {
    render(<TasksBulkBar {...baseProps()} bulkAction="assignee" peopleStatus="loading" />);
    expect(screen.getByRole('combobox', { name: 'Assignee for selected tasks' })).toHaveTextContent('Loading people…');
  });
});

describe('TasksBulkBar — bulk due date (#2431, #2497)', () => {
  it('takes a typed date through the shared date field, never the browser date control', async () => {
    const props = baseProps();
    render(<TasksBulkBar {...props} bulkAction="due" />);
    const field = screen.getByLabelText('Due date for selected tasks');
    expect(field).toHaveAttribute('type', 'text');
    expect(screen.getByRole('button', { name: 'Open calendar' })).toBeEnabled();
    await userEvent.type(field, '16 Nov 2026{Enter}');
    expect(props.setBulkDueDate).toHaveBeenLastCalledWith('2026-11-16');
    expect(props.setBulkClearDueDate).toHaveBeenLastCalledWith(false);
  });

  it('shows the chosen date in words, and locks the field and its calendar while the date is cleared', () => {
    const { rerender } = render(<TasksBulkBar {...baseProps()} bulkAction="due" bulkDueDate="2025-11-16" />);
    expect(screen.getByLabelText('Due date for selected tasks')).toHaveValue('16 Nov 2025');
    rerender(<TasksBulkBar {...baseProps()} bulkAction="due" bulkClearDueDate />);
    expect(screen.getByLabelText('Due date for selected tasks')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Open calendar' })).toBeDisabled();
  });
});

describe('TasksBulkBar', () => {
  it('renders nothing without a selection', () => {
    const { container } = render(<TasksBulkBar {...baseProps()} selectedCount={0} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('says how many are selected and offers only the actions the selection allows', () => {
    render(<TasksBulkBar {...baseProps()} canBulkStatus={false} canBulkArchive={false} />);
    expect(screen.getByText('2 selected')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change status' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Archive' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reassign' })).toBeInTheDocument();
  });

  it('asks for a value before applying: Apply stays disabled until a status is chosen', async () => {
    const props = baseProps();
    const { rerender } = render(<TasksBulkBar {...props} bulkAction="status" />);
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    rerender(<TasksBulkBar {...props} bulkAction="status" bulkStatus="Done" />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply' }));
    expect(props.onApplyBulk).toHaveBeenCalled();
  });

  it('clears the selection through its own control', async () => {
    const props = baseProps();
    render(<TasksBulkBar {...props} />);
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(props.onClearSelection).toHaveBeenCalled();
  });

  it('says how many active tasks an archive would touch', () => {
    render(<TasksBulkBar {...baseProps()} bulkAction="archive" selectedActiveCount={1} />);
    expect(screen.getByText('Archive 1 active selected tasks.')).toBeInTheDocument();
  });
});

describe('TasksCreateAction — split Create (#3194)', () => {
  it('AC-TTPL-017 the main part of Create opens the task form', async () => {
    const onNewTask = vi.fn();
    render(<TasksCreateAction canCreate onNewTask={onNewTask} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create new task' }));
    expect(onNewTask).toHaveBeenCalled();
  });

  it('AC-TTPL-017 without the apply right the Create menu offers only Create task', async () => {
    const onNewTask = vi.fn();
    render(<TasksCreateAction canCreate onNewTask={onNewTask} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create options' }));
    expect(await screen.findByRole('menuitem', { name: 'Create task' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Create from template' })).toBeNull();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Create task' }));
    expect(onNewTask).toHaveBeenCalled();
  });

  it('AC-TTPL-017 with the apply right the Create menu also offers Create from template', async () => {
    const onCreateFromTemplate = vi.fn();
    render(<TasksCreateAction canCreate onNewTask={vi.fn()} onCreateFromTemplate={onCreateFromTemplate} />);
    await userEvent.click(screen.getByRole('button', { name: 'Create options' }));
    expect(await screen.findByRole('menuitem', { name: 'Create task' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Create from template' }));
    expect(onCreateFromTemplate).toHaveBeenCalled();
  });

  it('AC-TTPL-017 with neither right there is no Create button', () => {
    render(<TasksCreateAction canCreate={false} onNewTask={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Create new task' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Create options' })).toBeNull();
  });
});
