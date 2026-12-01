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
