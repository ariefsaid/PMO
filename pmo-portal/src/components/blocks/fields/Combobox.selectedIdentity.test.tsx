import { describe, it, expect } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useState } from 'react';
import { Combobox, type ComboboxOption } from './Combobox';

// #3581: two records with the same name stay distinguishable after the choice, not only in the open list.
// The field shows the chosen record's distinguishing line (code, unit, specification) under or beside its
// name, so a person who comes back to the form can see which of the similar records is saved.
const CEMENT: ComboboxOption[] = [
  { value: 'c40', label: 'Portland cement', sub: 'CEM-PC-40 · bag · Type I, 40 kg bag', wrapLabel: true },
  { value: 'c50', label: 'Portland cement', sub: 'CEM-PC-50 · bag · Type I, 50 kg bag', wrapLabel: true },
];
const PROJECTS: ComboboxOption[] = [
  { value: 'p1', label: 'Kemang Office Tower Phase 1', sub: 'KOT-1' },
  { value: 'p2', label: 'Kemang Office Tower Phase 2', sub: 'KOT-2' },
];

function Picker({ options, initial = null }: { options: ComboboxOption[]; initial?: string | null }) {
  const [value, setValue] = useState<string | null>(initial);
  return <Combobox label="Item" noun="item" value={value} onChange={(v) => setValue(v)} loadOptions={() => Promise.resolve(options)} />;
}

describe('Combobox: the chosen record keeps what tells it apart', () => {
  it('shows the specification of the chosen item in the field, so two items with one name differ', async () => {
    render(<Picker options={CEMENT} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
    await userEvent.click(await screen.findByRole('option', { name: /50 kg/ }));
    const field = screen.getByRole('combobox', { name: 'Item' });
    expect(within(field).getByText('Portland cement')).toBeVisible();
    expect(within(field).getByText('CEM-PC-50 · bag · Type I, 50 kg bag')).toBeVisible();
  });

  it('shows the code beside a chosen project name', async () => {
    render(<Picker options={PROJECTS} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
    await userEvent.click(await screen.findByRole('option', { name: /Phase 2/ }));
    expect(within(screen.getByRole('combobox', { name: 'Item' })).getByText('KOT-2')).toBeVisible();
  });

  it('cancel and return: browsing another record and pressing Escape keeps the saved choice and puts focus back on the field', async () => {
    render(<Picker options={CEMENT} initial="c50" />);
    const field = screen.getByRole('combobox', { name: 'Item' });
    await userEvent.click(field);
    await screen.findByRole('option', { name: /40 kg/ });
    await userEvent.keyboard('{ArrowDown}{ArrowUp}{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('combobox', { name: 'Item' })).toHaveFocus();
    expect(within(screen.getByRole('combobox', { name: 'Item' })).getByText(/50 kg bag/)).toBeVisible();
  });

  it('keeps the name as the first thing read, and the empty field shows only its placeholder', async () => {
    render(<Picker options={CEMENT} />);
    const field = screen.getByRole('combobox', { name: 'Item' });
    expect(field).toHaveTextContent(/^Select…$/);
    await userEvent.click(field);
    await userEvent.click(await screen.findByRole('option', { name: /40 kg/ }));
    expect(screen.getByRole('combobox', { name: 'Item' }).textContent).toMatch(/^Portland cement/);
  });
});

describe('Combobox: local search by words (#3581)', () => {
  const WORK_ORDERS: ComboboxOption[] = [
    { value: 'w1', label: 'SPK-118 · Basement slab pour' },
    { value: 'w2', label: 'SPK-121 · Level 3 slab pour' },
  ];
  it('matches every typed word in any order, across the name and its line', async () => {
    render(<Picker options={[...WORK_ORDERS, ...CEMENT]} />);
    await userEvent.click(screen.getByRole('combobox', { name: 'Item' }));
    const search = await screen.findByRole('combobox', { name: /^search /i });
    await userEvent.type(search, 'spk-118 basement');
    expect(await screen.findByRole('option', { name: /Basement/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Level 3/ })).toBeNull();
    await userEvent.clear(search);
    await userEvent.type(search, 'cement 50 kg');
    expect(await screen.findByRole('option', { name: /50 kg/ })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /40 kg/ })).toBeNull();
  });
});
