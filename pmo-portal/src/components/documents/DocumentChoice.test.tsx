import { describe, expect, it, vi } from 'vitest';
import React, { useState } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DocumentChoice } from './DocumentChoice';
import { optionNames, pickOption } from '@/src/test/pickCombobox';

const DOCS: React.ComponentProps<typeof DocumentChoice>['documents'] = [
  { id: 'd1', title: 'Signed BAST', code: 'DOC-01', status: 'Issued', revision: 'A' },
  { id: 'd2', title: 'Signed BAST', code: 'DOC-02', status: 'Approved', revision: null },
];
const Harness: React.FC<{ spy: (v: string) => void; optional?: boolean }> = ({ spy, optional }) => {
  const [v, setV] = useState('');
  return <DocumentChoice label="Evidence" documents={DOCS} value={v} optional={optional} onChange={(x) => { setV(x); spy(x); }} />;
};

describe('DocumentChoice (#3551)', () => {
  it('tells two documents with one title apart by code, status and revision', async () => {
    render(<Harness spy={vi.fn()} />);
    const names = await optionNames(screen.getByRole('combobox', { name: /Evidence/ }));
    expect(names[0]).toMatch(/Signed BAST.*DOC-01.*rev A/);
    expect(names[1]).toMatch(/Signed BAST.*DOC-02/);
  });
  it('searches by code and stores the document id, not the label', async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} />);
    await userEvent.click(screen.getByRole('combobox', { name: /Evidence/ }));
    await userEvent.type(await screen.findByPlaceholderText(/search/i), 'DOC-02');
    await waitFor(() => expect(screen.queryByRole('option', { name: /DOC-01/ })).not.toBeInTheDocument());
    await userEvent.click(await screen.findByRole('option', { name: /DOC-02/ }));
    expect(spy).toHaveBeenCalledWith('d2');
  });
  it('an optional choice can be cleared back to none', async () => {
    const spy = vi.fn();
    render(<Harness spy={spy} optional />);
    await pickOption(screen.getByRole('combobox', { name: /Evidence/ }), /DOC-01/);
    await userEvent.click(screen.getByRole('button', { name: /clear/i }));
    expect(spy).toHaveBeenLastCalledWith('');
  });
});
