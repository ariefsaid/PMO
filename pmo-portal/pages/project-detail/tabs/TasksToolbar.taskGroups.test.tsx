/** AC-TGM-010 (#2679): the Tasks header offers "Task groups" only when the tab passes the manager
 *  handler; Add group offers each structure the role may create (#2807). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { TasksHeaderMenus } from './TasksToolbar';

const width = vi.hoisted(() => ({ desktop: true }));
vi.mock('@/src/hooks/useIsDesktop', () => ({ useIsDesktop: () => width.desktop }));
beforeEach(() => { width.desktop = true; });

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

/** The menu is controlled by the tab, so the test owns the open state the tab would own. */
const Harness: React.FC<Omit<React.ComponentProps<typeof TasksHeaderMenus>, 'toolbarMenuOpen' | 'setToolbarMenuOpen'>> = (props) => {
  const [open, setOpen] = useState(false);
  return <TasksHeaderMenus {...props} toolbarMenuOpen={open} setToolbarMenuOpen={setOpen} />;
};

const openMore = async () => userEvent.click(screen.getByRole('button', { name: 'More task options' }));

describe('TasksHeaderMenus', () => {
  it('offers the archived disclosure and the ClickUp setup link to everyone', async () => {
    render(<Harness {...baseProps()} />);
    await openMore();
    expect(screen.getByRole('menuitemcheckbox', { name: 'Show archived' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'ClickUp list and sync' })).toBeInTheDocument();
  });

  it('offers "Task groups" only when the tab passes the manager handler', async () => {
    render(<Harness {...baseProps()} />);
    await openMore();
    expect(screen.queryByRole('menuitem', { name: 'Task groups' })).toBeNull();
  });

  it('opens the task-group manager for a manager', async () => {
    const onManageTaskGroups = vi.fn();
    render(<Harness {...baseProps()} onManageTaskGroups={onManageTaskGroups} />);
    await openMore();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Task groups' }));
    expect(onManageTaskGroups).toHaveBeenCalled();
  });

  it('offers Add group only for the structures the role may create', async () => {
    render(<Harness {...baseProps()} onNewPhase={() => undefined} />);
    await userEvent.click(screen.getByRole('button', { name: 'Add group' }));
    expect(screen.getByRole('menuitem', { name: 'Phase' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Task group' })).toBeNull();
  });

  it('on a phone offers Add group inside the more menu', async () => {
    width.desktop = false;
    const onNewPhase = vi.fn();
    render(<Harness {...baseProps()} onNewGroup={vi.fn()} onNewPhase={onNewPhase} />);
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull();
    await openMore();
    expect(screen.getByRole('menuitem', { name: 'Task group' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('menuitem', { name: 'Phase' }));
    expect(onNewPhase).toHaveBeenCalled();
  });

  it('hides Add group when the role may create neither', () => {
    render(<Harness {...baseProps()} />);
    expect(screen.queryByRole('button', { name: 'Add group' })).toBeNull();
  });
});
