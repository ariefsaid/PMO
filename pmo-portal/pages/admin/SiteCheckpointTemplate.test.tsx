import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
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

describe('#2750 a background refetch never discards typed checkpoints', () => {
  const standalone = () => <ToastProvider><SiteCheckpointTemplate /></ToastProvider>;
  const saved = h.data;
  beforeEach(() => { h.allowed = true; h.failed = false; h.save.mockReset().mockResolvedValue(undefined); });
  afterEach(() => { h.data = saved; });

  it('keeps typed edits when the refetch brings a colleague\'s list', async () => {
    const user = userEvent.setup();
    const { rerender } = render(view());
    await user.type(screen.getByLabelText('Name'), ' up');
    await user.clear(screen.getByLabelText('Grace (minutes)'));
    await user.type(screen.getByLabelText('Grace (minutes)'), '15');
    h.data = [{ ...saved[0], name: 'Colleague' }, { ...saved[0], name: 'Second', marks_work_start: false }];
    rerender(view());
    expect(screen.getByLabelText('Name')).toHaveValue('Start up');
    expect(screen.getByLabelText('Grace (minutes)')).toHaveValue('15');
    expect(screen.getByRole('button', { name: 'Reload saved values' })).toBeVisible();
  });

  it('keeps what was typed while a save was running', async () => {
    const user = userEvent.setup();
    let finish = () => {};
    h.save.mockReturnValue(new Promise<void>((resolve) => { finish = () => resolve(); }));
    const { rerender } = render(standalone());
    await user.type(screen.getByLabelText('Name'), ' up');
    await user.click(screen.getByRole('button', { name: 'Save checkpoints' }));
    await user.type(screen.getByLabelText('Name'), ' late');
    h.data = [{ ...saved[0], name: 'Start up' }];
    rerender(standalone());
    await act(async () => finish());
    expect(screen.getByLabelText('Name')).toHaveValue('Start up late');
  });

  it('moves and removes with the same controls and stops at 12 checkpoints', async () => {
    const user = userEvent.setup();
    render(standalone());
    const item = (n: number) => within(screen.getByTestId(`checkpoint-item-${n}`));
    const add = screen.getByRole('button', { name: 'Add checkpoint' });
    await user.click(add);
    await user.type(item(1).getByLabelText('Name'), 'Lunch');
    expect(item(0).getByRole('button', { name: 'Move up' })).toBeDisabled();
    expect(item(1).getByRole('button', { name: 'Move down' })).toBeDisabled();
    await user.click(item(0).getByRole('button', { name: 'Move down' }));
    expect(item(0).getByLabelText('Name')).toHaveValue('Lunch');
    await user.click(item(1).getByRole('button', { name: 'Move up' }));
    expect(item(0).getByLabelText('Name')).toHaveValue('Start');
    await user.click(item(0).getByRole('button', { name: 'Remove' }));
    expect(item(0).getByLabelText('Name')).toHaveValue('Lunch');
    for (let n = 1; n < 12; n += 1) await user.click(add);
    expect(screen.getAllByLabelText('Name')).toHaveLength(12);
    expect(add).toBeDisabled();
  });
});

describe('#3546 the keyboard keeps its place in the list, and the limit is said', () => {
  const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `Point ${i + 1}`, due_time: '08:00', grace_minutes: 5, photo_required: true, marks_work_start: false }));
  let previous: typeof h.data;
  beforeEach(() => { h.allowed = true; h.failed = false; previous = h.data; });
  afterEach(() => { h.data = previous; });
  const removeIn = (row: number) => within(screen.getByTestId(`checkpoint-item-${row}`)).getByRole('button', { name: 'Remove' });
  const press = async (row: number) => { act(() => removeIn(row).focus()); await userEvent.keyboard('{Enter}'); };

  it('moves to the row that takes the place of a removed one, then to the row before the end, then to Add', async () => {
    h.data = rows(3);
    render(view());
    await press(1);
    expect(screen.getAllByLabelText('Name').map((e) => (e as HTMLInputElement).value)).toEqual(['Point 1', 'Point 3']);
    expect(removeIn(1)).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(removeIn(0)).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.queryByLabelText('Name')).toBeNull();
    expect(screen.getByRole('button', { name: 'Add checkpoint' })).toHaveFocus();
  });

  it('moves to the new row when it is the last one allowed, and says the limit', async () => {
    h.data = rows(11);
    render(view());
    expect(screen.queryByText('At most 12 checkpoints.')).not.toBeInTheDocument();
    act(() => screen.getByRole('button', { name: 'Add checkpoint' }).focus());
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Add checkpoint' })).toBeDisabled();
    expect(within(screen.getByTestId('checkpoint-item-11')).getByLabelText('Name')).toHaveFocus();
    expect(screen.getByText('At most 12 checkpoints.')).toBeInTheDocument();
  });

  it('leaves the focus on Add while more rows are allowed, and elsewhere when the list is reset', async () => {
    h.data = rows(2);
    render(view());
    const add = screen.getByRole('button', { name: 'Add checkpoint' });
    act(() => add.focus());
    await userEvent.keyboard('{Enter}');
    expect(add).toHaveFocus();
    act(() => removeIn(0).focus());
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(screen.getAllByLabelText('Name')).toHaveLength(2);
    expect(removeIn(0)).not.toHaveFocus();
    expect(removeIn(1)).not.toHaveFocus();
  });
});
