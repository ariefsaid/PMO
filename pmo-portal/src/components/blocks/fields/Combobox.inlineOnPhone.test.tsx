import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { Combobox, type ComboboxOption } from './Combobox';

// A phone's open list sits in the page flow under its field, so the field below stays in view; wider screens float it.
const OPTIONS: ComboboxOption[] = [{ value: 'a', label: 'Alpha' }, { value: 'b', label: 'Beta' }];
const Picker = ({ inline }: { inline?: boolean }) => {
  const [value, setValue] = useState<string | null>(null);
  return <Combobox label="Project" noun="project" value={value} onChange={setValue} loadOptions={() => Promise.resolve(OPTIONS)} inlineOnPhone={inline} />;
};
const phone = (narrow: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
  matches: narrow, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), onchange: null, dispatchEvent: vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());

describe('Combobox inlineOnPhone', () => {
  it('opens the list inside the page flow on a phone, and the choice still works', async () => {
    phone(true);
    render(<Picker inline />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    const host = screen.getByTestId('combobox-inline-host');
    await userEvent.click(await within(host).findByRole('option', { name: 'Beta' }));
    expect(within(screen.getByRole('combobox', { name: 'Project' })).getByText('Beta')).toBeVisible();
  });

  it('floats the list as before above the phone width, or without the option', async () => {
    phone(false);
    render(<Picker inline />);
    expect(screen.queryByTestId('combobox-inline-host')).toBeNull();
    await userEvent.click(screen.getByRole('combobox', { name: 'Project' }));
    expect(await screen.findByRole('option', { name: 'Alpha' })).toBeVisible();
  });

  it('a phone picker that does not ask keeps the floating list', async () => {
    phone(true);
    render(<Picker />);
    expect(screen.queryByTestId('combobox-inline-host')).toBeNull();
  });
});
