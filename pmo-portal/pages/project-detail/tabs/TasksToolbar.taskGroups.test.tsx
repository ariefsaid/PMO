/** AC-TGM-010 (#2679): the Tasks header offers "Task groups" only when the tab passes the manager
 *  handler; Add group offers each structure the role may create (#2807). */
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { TasksHeaderMenus } from './TasksToolbar';

const t = ((_key: string, defaultValue?: string) => defaultValue ?? _key) as never;

const baseProps = () => ({
  t,
  toolbarMenuOpen: false,
  setToolbarMenuOpen: vi.fn(),
  showArchived: false,
  setShowArchived: vi.fn(),
  onClearSelection: vi.fn(),
  integrationsRef: { current: null },
});

const openMore = async () => userEvent.click(screen.getByRole('button', { name: 'More task options' }));

describe('TasksHeaderMenus', () => {
  it('offers the archived disclosure and the ClickUp setup link to everyone', async () => {
    render(<TasksHeaderMenus {...baseProps()} />);
    await openMore();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show archived' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'ClickUp list and sync' })).toBeInTheDocument();
  });

  it('offers "Task groups" only when the tab passes the manager handler', async () => {
    render(<TasksHeaderMenus {...baseProps()} />);
    await openMore();
    expect(screen.queryByRole('menuitem', { name: 'Task groups' })).toBeNull();
  });

  it('opens the task-group manager for a manager', async () => {
    const onManageTaskGroups = vi.fn();
    render(<TasksHeaderMenus {...baseProps()} onManageTaskGroups={onManageTaskGroups} />);
    await openMore();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Task groups' }));
    expect(onManageTaskGroups).toHaveBeenCalled();
  });

  it('offers Add group only for the structures the role may create', async () => {
    render(<TasksHeaderMenus {...baseProps()} onNewPhase={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add group' }));
    expect(screen.getByRole('menuitem', { name: 'Phase' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Task group' })).toBeNull();
  });

  it('hides Add group when the role may create neither', () => {
    render(<TasksHeaderMenus {...baseProps()} />);
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull();
  });
});
