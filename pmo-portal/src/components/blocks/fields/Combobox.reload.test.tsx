import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import { Combobox, type ComboboxOption } from './Combobox';

// AC-DSF-015: a list that changes while the picker is closed must show its new rows on the next open.
const two: ComboboxOption[] = [{ value: 'a', label: 'Worker A' }, { value: 'b', label: 'Worker B' }];
const one: ComboboxOption[] = [{ value: 'b', label: 'Worker B' }];

const Picker = ({ options }: { options: ComboboxOption[] }) => (
  <Combobox label="Worker on the roster" value={null} onChange={() => {}} loadOptions={() => Promise.resolve(options)} />
);

describe('Combobox: options that change while the picker is closed', () => {
  it('offers the new options when it opens again', async () => {
    const user = userEvent.setup();
    const view = render(<Picker options={two} />);
    const trigger = screen.getByRole('combobox', { name: 'Worker on the roster' });
    await user.click(trigger);
    expect(await screen.findByRole('option', { name: /Worker A/ })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    view.rerender(<Picker options={one} />);
    await user.click(trigger);
    expect(await screen.findByRole('option', { name: /Worker B/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Worker A/ })).not.toBeInTheDocument();
  });
});
