import React, { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { SettingsSaveAction, SettingsSaveProvider } from './SettingsSave';
import { SettingsChangedMark } from './SettingsChangedMark';
import { useSettingsSaveEntry } from './settingsSaveContext';

const toast = vi.hoisted(() => vi.fn());
vi.mock('@/src/components/blocks/Toast', () => ({ useOptionalToast: () => ({ toast }) }));

function Setting({ write }: { write: (value: string) => Promise<void> }) {
  const [value, setValue] = useState('');
  const [saved, setSaved] = useState('');
  useSettingsSaveEntry({ dirty: value !== saved, reset: () => setValue(saved), save: async () => { await write(value); setSaved(value); } });
  return <label>Field<input value={value} onChange={(e) => setValue(e.target.value)} /></label>;
}
const mount = (write: (value: string) => Promise<void>, sectionName = 'Work order import and opening balances') =>
  render(<MemoryRouter><SettingsSaveProvider administration sectionName={sectionName}><Setting write={write} /><SettingsSaveAction /></SettingsSaveProvider></MemoryRouter>);

describe('Administration save bar states', () => {
  it('shows the changed mark as a dot and plain text, not a chip', () => {
    const { container } = render(<SettingsChangedMark changed />);
    expect(screen.getByText('Changed')).toBeInTheDocument();
    expect(container.querySelector('[data-slot="status-badge"]')).toBeNull();
    expect(container.querySelector('[aria-hidden="true"].rounded-full')).not.toBeNull();
  });

  it('names the saved section on a second toast line', async () => {
    mount(vi.fn().mockResolvedValue(undefined));
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith('Changes saved', 'Work order import and opening balances', 'success'));
  });

  it('locks both buttons and shows a busy Save button while saving', async () => {
    let release: () => void = () => {};
    mount(() => new Promise<void>((resolve) => { release = resolve; }));
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const save = await screen.findByRole('button', { name: 'Saving…' });
    expect(save).toBeDisabled();
    expect(save).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
    release();
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Saving…' })).toBeNull());
  });

  it('keeps the bar on a partial failure with a warning icon beside the message', async () => {
    mount(vi.fn().mockRejectedValue(new Error('no')));
    fireEvent.change(screen.getByLabelText('Field'), { target: { value: 'a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Some changes were not saved. Try again.');
    expect(alert.querySelector('svg')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeInTheDocument();
    // The failure line replaces the count line, as drawn.
    expect(screen.queryByText(/unsaved change/)).toBeNull();
  });
});
