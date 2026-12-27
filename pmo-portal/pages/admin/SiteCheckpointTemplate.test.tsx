import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { SettingsSaveProvider, SettingsSaveAction } from '@/src/components/admin/SettingsSave';
import SiteCheckpointTemplate from './SiteCheckpointTemplate';

const h = vi.hoisted(() => ({
  allowed: true, failed: false, save: vi.fn(), opened: undefined as unknown,
  data: [{ name: 'Start', due_time: '08:00', grace_minutes: 5, photo_required: true, marks_work_start: true }],
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.allowed }));
vi.mock('@/src/hooks/useSiteCheckpoints', () => ({
  useCheckpointList: () => ({ data: h.data, isError: h.failed, refetch: vi.fn() }),
  useSetCheckpointList: () => ({ mutateAsync: (v: { items: unknown; openedItemIds?: string[] }) => { h.opened = v.openedItemIds; return h.save(v.items); }, isPending: false }),
}));

const view = () => <ToastProvider><SettingsSaveProvider><SiteCheckpointTemplate /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>;
describe('Day checkpoints in Administration', () => {
  beforeEach(() => { h.allowed = true; h.failed = false; h.save.mockReset(); });

  it('keeps an invalid or failed draft, resets it and retries only by request', async () => {
    const user = userEvent.setup();
    const { rerender } = render(view());
    const save = screen.getByRole('button', { name: 'Save' });
    await user.click(screen.getByRole('button', { name: 'Add checkpoint' }));
    expect(save).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getAllByLabelText('Name')).toHaveLength(1);
    await user.type(screen.getByLabelText('Name'), ' up');
    h.failed = true;
    rerender(view());
    expect(save).toBeDisabled();
    h.failed = false;
    rerender(view());
    expect(screen.getByLabelText('Name')).toHaveValue('Start up');
    expect(h.save).not.toHaveBeenCalled();
    h.save.mockRejectedValueOnce(new Error('Write failed'));
    await user.click(save);
    expect(await screen.findByText('Write failed')).toBeInTheDocument();
    await user.click(save);
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(2));
    expect(h.save).toHaveBeenLastCalledWith([{ ...h.data[0], name: 'Start up' }]);
  });

  it('keeps the editor unavailable without management rights', () => {
    h.allowed = false;
    render(view());
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(h.save).not.toHaveBeenCalled();
  });
});

it('does not replace changed checkpoints and reloads the latest saved rows on request', async () => {
  h.allowed = true;
  h.save.mockClear();
  const { rerender } = render(view());
  await userEvent.type(screen.getByLabelText('Name'), ' up');
  const previous = h.data;
  try {
    h.data = [{ ...previous[0], name: 'New shift' }];
    rerender(view());
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByLabelText('Name')).toHaveValue('Start up');
    expect(h.save).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Reload saved values' }));
    expect(screen.getByLabelText('Name')).toHaveValue('New shift');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  } finally {
    h.data = previous;
  }

});

it('#3797 sends the ids of the checkpoints it opened, so a colleague\'s save is refused by the database', async () => {
  const user = userEvent.setup();
  h.allowed = true;
  h.save.mockClear();
  const previous = h.data;
  h.data = [{ id: 'c1', name: 'Start', due_time: '08:00', grace_minutes: 5, photo_required: true, marks_work_start: true }] as never;
  try {
    render(view());
    await user.type(screen.getByLabelText('Name'), ' up');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
    expect(h.opened).toEqual(['c1']);
  } finally {
    h.data = previous;
  }
});
