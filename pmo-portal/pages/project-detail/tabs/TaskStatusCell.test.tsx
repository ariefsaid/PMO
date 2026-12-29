import { describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ProjectTabTask } from '@/src/lib/db/tasks';
import { IDLE_PENDING_PUSH } from '@/src/lib/adapterSeam/pendingPush';
import { TaskStatusCell } from './TaskStatusCell';

const task = { id: 't1', name: 'Pull cable', status: 'To Do' } as ProjectTabTask;
const cell = (props: Partial<React.ComponentProps<typeof TaskStatusCell>> = {}) => (
  <><TaskStatusCell task={task} editable disabled={false} pendingPush={IDLE_PENDING_PUSH} onChange={vi.fn()} {...props} /><button type="button">Other</button></>
);
const statusButton = () => screen.getByRole('button', { name: /^Status for Pull cable/ });
const open = async () => {
  await userEvent.click(statusButton());
  return screen.findByRole('combobox', { name: 'Status for Pull cable' });
};

describe('TaskStatusCell keeps the keyboard on the status control (#2084)', () => {
  it('returns focus to the status button after a change', async () => {
    const onChange = vi.fn();
    render(cell({ onChange }));
    await userEvent.selectOptions(await open(), 'Done');
    expect(onChange).toHaveBeenCalledWith(task, 'Done');
    expect(statusButton()).toHaveFocus();
  });

  it('returns focus to the status button after Esc', async () => {
    render(cell());
    await open();
    await userEvent.keyboard('{Escape}');
    expect(statusButton()).toHaveFocus();
  });

  it('returns focus once the save ends, because a disabled button loses it', async () => {
    const { rerender } = render(cell());
    await userEvent.selectOptions(await open(), 'Done');
    rerender(cell({ disabled: true }));
    act(() => statusButton().blur()); // jsdom keeps focus on a disabled button; a browser drops it
    rerender(cell({ disabled: false }));
    expect(statusButton()).toHaveFocus();
  });

  it('does not take focus from a control the person moved to during the save', async () => {
    const { rerender } = render(cell());
    await userEvent.selectOptions(await open(), 'Done');
    rerender(cell({ disabled: true }));
    act(() => screen.getByRole('button', { name: 'Other' }).focus());
    rerender(cell({ disabled: false }));
    expect(screen.getByRole('button', { name: 'Other' })).toHaveFocus();
  });

  it('leaves focus alone when the person tabs out of the list', async () => {
    render(cell());
    await open();
    await userEvent.tab();
    expect(statusButton()).not.toHaveFocus();
  });
});
