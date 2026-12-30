import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/src/components/blocks/Toast';

const h = vi.hoisted(() => ({
  save: vi.fn(),
  opened: undefined as unknown,
  may: true,
  failed: false,
  data: [{ name: 'Item one', required: true, targetDays: null }, { name: 'Item two', required: false, targetDays: null }] as unknown,
}));
vi.mock('@/src/hooks/useCloseoutChecklist', () => ({
  useCloseoutTemplate: () => ({ data: h.failed ? undefined : h.data, isError: h.failed, refetch: vi.fn() }),
  useSaveCloseoutTemplate: () => ({ mutateAsync: (v: { items: unknown; openedItemIds?: string[] }) => { h.opened = v.openedItemIds; return h.save(v.items); }, isPending: false }),
}));
vi.mock('@/src/auth/usePermission', () => ({ usePermission: () => () => h.may }));
import WorkOrderCloseoutTemplate from './WorkOrderCloseoutTemplate';

const setup = () => render(<ToastProvider><WorkOrderCloseoutTemplate /></ToastProvider>);
/** One item's fieldset, so a field is addressed where it lives rather than by its position across the whole form. */
const itemField = (n: number) => within(screen.getByRole('group', { name: `Item ${n}` }));
beforeEach(() => {
  h.may = true; h.failed = false;
  h.data = [{ name: 'Item one', required: true, targetDays: null }, { name: 'Item two', required: false, targetDays: null }];
  h.save.mockReset().mockResolvedValue(2);
  h.opened = undefined;
});

describe('#3797 the editor sends the list it opened', () => {
  const save = async () => {
    const user = userEvent.setup(); setup();
    await user.type(itemField(1).getByRole('textbox', { name: 'Item name' }), '!');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalled());
  };
  it('sends the ids of the items it opened, so a colleague\'s save is refused by the database', async () => {
    h.data = [{ id: 'i1', name: 'Item one', required: true, targetDays: null }, { id: 'i2', name: 'Item two', required: false, targetDays: null }];
    await save();
    expect(h.opened).toEqual(['i1', 'i2']);
  });
  it('an opened list with no items is still sent as empty', async () => {
    h.data = [{ id: 'i1', name: 'Item one', required: true, targetDays: null }];
    await save();
    expect(h.opened).toEqual(['i1']);
  });
});

describe('AC-WCO-001 the organisation close-out checklist editor', () => {
  it('saves the whole list in order with each required flag, trimmed', async () => {
    const user = userEvent.setup(); setup();
    await user.type(itemField(1).getByRole('textbox', { name: 'Item name' }), ' x ');
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.type(itemField(3).getByRole('textbox', { name: 'Item name' }), 'Item three');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([
      { name: 'Item one x', required: true, targetDays: null },
      { name: 'Item two', required: false, targetDays: null },
      { name: 'Item three', required: true, targetDays: null }]));
  });

  it('moves an item up and removes one', async () => {
    const user = userEvent.setup(); setup();
    await user.click(screen.getByRole('button', { name: 'Move Item two up' }));
    await user.click(screen.getByRole('button', { name: 'Remove Item one' }));
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([{ name: 'Item two', required: false, targetDays: null }]));
  });

  it('refuses an unnamed item and sends nothing', async () => {
    const user = userEvent.setup(); setup();
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(screen.getByText('Name the item.')).toBeVisible();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('disables Save until the list changes', async () => {
    setup();
    expect(screen.getByRole('button', { name: 'Save checklist' })).toBeDisabled();
    await userEvent.click(screen.getByRole('button', { name: 'Add item' }));
    expect(screen.getByRole('button', { name: 'Save checklist' })).toBeEnabled();
  });

  it('FR-WCO-031 shows a non-Admin the list without edit controls', () => {
    h.may = false; setup();
    expect(screen.getAllByRole('textbox')[0]).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save checklist' })).toBeNull();
    expect(screen.getByText('Only an Admin can change the checklist.')).toBeVisible();
  });

  it('shows a retry when the list cannot be read instead of an empty editable list', () => {
    h.failed = true; setup();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Add item' })).toBeNull();
  });

  it('surfaces a refused save', async () => {
    h.save.mockRejectedValue(new Error('Save refused'));
    const user = userEvent.setup(); setup();
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.type(itemField(3).getByRole('textbox', { name: 'Item name' }), 'Item three');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(await screen.findByText('Save refused')).toBeVisible();
  });
});

describe('AC-CTD-010 the editor takes a target in days', () => {
  it('FR-CTD-001 saves each item’s target, and a blank target stays untargeted', async () => {
    const user = userEvent.setup(); setup();
    await user.type(itemField(1).getByRole('textbox', { name: 'Target (days)' }), '5');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([
      { name: 'Item one', required: true, targetDays: 5 },
      { name: 'Item two', required: false, targetDays: null },
    ]));
  });

  it('FR-CTD-001 an existing target is shown and saved back unchanged', async () => {
    h.data = [{ name: 'Item one', required: true, targetDays: 14 }];
    const user = userEvent.setup(); setup();
    expect(itemField(1).getByRole('textbox', { name: 'Target (days)' })).toHaveValue('14');
    await user.type(itemField(1).getByRole('textbox', { name: 'Item name' }), '!');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([{ name: 'Item one!', required: true, targetDays: 14 }]));
  });

  it('refuses a target that is not a whole number of days from 1 to 365, and sends nothing', async () => {
    const user = userEvent.setup(); setup();
    await user.type(itemField(1).getByRole('textbox', { name: 'Target (days)' }), '400');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(itemField(1).getByText('Use a whole number of days from 1 to 365, or leave it blank.')).toBeVisible();
    expect(h.save).not.toHaveBeenCalled();
  });

  it('FR-CTD-001 the database’s own refusal is explained in the reader’s words', async () => {
    h.save.mockRejectedValue(Object.assign(
      new Error('COT_TARGET_DAYS: a target is a whole number of days from 1 to 365'),
      { code: '23514', details: 'item-target-invalid' },
    ));
    const user = userEvent.setup(); setup();
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    await user.type(itemField(3).getByRole('textbox', { name: 'Item name' }), 'Item three');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    expect(await screen.findByText('A target is a whole number of days from 1 to 365.')).toBeVisible();
  });
});

it('AC-WCO-040 explains who completes an item without an owner role', () => {
  setup();
  expect(itemField(1).getByText('Without an owner job role, only an Admin, Finance, or the project manager can complete this item.')).toBeVisible();
});

describe('AC-WCO-013 the editor records a dependency where one exists', () => {
  it('saves the earlier item an item waits for as its list position', async () => {
    const user = userEvent.setup(); setup();
    await user.selectOptions(itemField(2).getByRole('combobox', { name: 'Waits for' }), 'Item one');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([
      { name: 'Item one', required: true, targetDays: null },
      { name: 'Item two', required: false, targetDays: null, dependsOn: 1 },
    ]));
  });

  it('shows the item a saved dependency waits for', () => {
    h.data = [
      { name: 'Item one', required: true, targetDays: null, dependsOn: null },
      { name: 'Item two', required: false, targetDays: null, dependsOn: 1 },
    ];
    setup();
    expect(itemField(2).getByRole('combobox', { name: 'Waits for' })).toHaveDisplayValue('Item one');
    expect(itemField(1).getByRole('combobox', { name: 'Waits for' })).toHaveDisplayValue('Nothing');
  });

  it('an item offers only the items above it, and a move that breaks the dependency drops it', async () => {
    h.data = [
      { name: 'Item one', required: true, targetDays: null, dependsOn: null },
      { name: 'Item two', required: false, targetDays: null, dependsOn: 1 },
    ];
    const user = userEvent.setup(); setup();
    expect(within(itemField(1).getByRole('combobox', { name: 'Waits for' })).queryByRole('option', { name: 'Item two' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Move Item two up' }));
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await waitFor(() => expect(h.save).toHaveBeenCalledWith([
      { name: 'Item two', required: false, targetDays: null },
      { name: 'Item one', required: true, targetDays: null },
    ]));
  });
});

it('uses the section bar, blocks incomplete rows and keeps a failed checklist for retry', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const user = userEvent.setup();
  render(<ToastProvider><SettingsSaveProvider><WorkOrderCloseoutTemplate /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>);
  expect(screen.queryByRole('button', { name: 'Save checklist' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Add item' }));
  const save = screen.getByRole('button', { name: 'Save' });
  expect(save).toBeDisabled();
  expect(screen.getByText('Name the item.')).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  expect(screen.queryByRole('group', { name: 'Item 3' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'Remove Item one' }));
  h.save.mockRejectedValueOnce(new Error('Checklist failed'));
  await user.click(save);
  await waitFor(() => expect(save).toBeEnabled());
  await user.click(save);
  expect(h.save).toHaveBeenCalledTimes(2);
  expect(h.save).toHaveBeenLastCalledWith([{ name: 'Item two', required: false, targetDays: null }]);
});

it('blocks replacing a newer checklist until the administrator reloads it', async () => {
  const { SettingsSaveProvider, SettingsSaveAction } = await import('@/src/components/admin/SettingsSave');
  const view = () => <ToastProvider><SettingsSaveProvider><WorkOrderCloseoutTemplate /><SettingsSaveAction /></SettingsSaveProvider></ToastProvider>;
  const { rerender } = render(view());
  await userEvent.click(screen.getByRole('button', { name: 'Remove Item two' }));
  h.data = [{ name: 'New checklist', required: true, targetDays: null }];
  rerender(view());
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(screen.getByDisplayValue('Item one')).toBeVisible();
  expect(h.save).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: 'Reload saved values' }));
  expect(screen.getByDisplayValue('New checklist')).toBeVisible();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

describe('#2750 a background refetch never discards typed close-out items', () => {
  const standalone = () => <ToastProvider><WorkOrderCloseoutTemplate /></ToastProvider>;

  it('keeps typed edits when the refetch brings a colleague\'s list', async () => {
    const user = userEvent.setup();
    const { rerender } = render(standalone());
    await user.type(itemField(1).getByRole('textbox', { name: 'Item name' }), ' typed');
    await user.type(itemField(2).getByRole('textbox', { name: 'Target (days)' }), '7');
    h.data = [{ name: 'Colleague', required: true, targetDays: null }];
    rerender(standalone());
    expect(itemField(1).getByRole('textbox', { name: 'Item name' })).toHaveValue('Item one typed');
    expect(itemField(2).getByRole('textbox', { name: 'Target (days)' })).toHaveValue('7');
    expect(screen.getByRole('button', { name: 'Reload saved values' })).toBeVisible();
  });

  it('keeps what was typed while a save was running', async () => {
    const user = userEvent.setup();
    let finish = () => {};
    h.save.mockReturnValue(new Promise<void>((resolve) => { finish = () => resolve(); }));
    const { rerender } = render(standalone());
    const name = () => itemField(1).getByRole('textbox', { name: 'Item name' });
    await user.type(name(), ' new');
    await user.click(screen.getByRole('button', { name: 'Save checklist' }));
    await user.type(name(), ' late');
    h.data = [{ name: 'Item one new', required: true, targetDays: null }, { name: 'Item two', required: false, targetDays: null }];
    rerender(standalone());
    await act(async () => finish());
    expect(name()).toHaveValue('Item one new late');
  });

  it('stops at 20 items', async () => {
    h.data = Array.from({ length: 19 }, (_, n) => ({ name: `Item ${n}`, required: true, targetDays: null }));
    const user = userEvent.setup(); setup();
    expect(screen.queryByText('At most 20 items.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Add item' }));
    expect(screen.getByRole('button', { name: 'Add item' })).toBeDisabled();
    expect(screen.getByText('At most 20 items.')).toBeVisible();
    expect(screen.getAllByLabelText('Item name')[19]).toHaveFocus();
  });

  it('#3546 keeps the keyboard in the list after an item is removed', async () => {
    h.data = Array.from({ length: 2 }, (_, n) => ({ name: `Item ${n}`, required: true, targetDays: null }));
    setup();
    screen.getByRole('button', { name: 'Remove Item 0' }).focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Remove Item 1' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('button', { name: 'Add item' })).toHaveFocus();
  });
});
