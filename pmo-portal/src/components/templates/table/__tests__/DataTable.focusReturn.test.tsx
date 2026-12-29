import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '../DataTable';
import { Drawer } from '../../Drawer';

interface Row { id: string; name: string; amount: number }
const rows: Row[] = [{ id: 'r1', name: 'Synthetic tower', amount: 420 }, { id: 'r2', name: 'Synthetic bridge', amount: 99 }];
const columns: Column<Row>[] = [
  { key: 'name', header: 'Project', cell: (row) => row.name, kind: 'primary' },
  { key: 'amount', header: 'Amount', cell: (row) => row.amount, align: 'num' },
];

function Screen({ engine, marked }: { engine: 'grid' | 'table'; marked: boolean }) {
  const [open, setOpen] = useState<Row | null>(null);
  return (
    <>
      <DataTable<Row> engine={engine} rows={rows} columns={columns} rowKey={(row) => row.id} rowLabel={(row) => `Open ${row.name}`}
        onActivate={setOpen} selectedKey={marked ? open?.id ?? null : undefined} />
      {open && <Drawer open title={open.name} onClose={() => setOpen(null)}><button type="button">Inside</button></Drawer>}
    </>
  );
}

afterEach(() => vi.unstubAllGlobals());

// #3887: after the details close, the keyboard goes on from the row that opened them.
describe.each(['grid', 'table'] as const)('closing the details of a row (%s)', (engine) => {
  it.each([
    ['keyboard', false], ['keyboard', true], ['mouse on another cell', false], ['mouse on another cell', true],
  ] as const)('returns the focus to the row, opened by %s (row marked: %s)', async (how, marked) => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width'), media: query, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(), addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    const user = userEvent.setup();
    render(<Screen engine={engine} marked={marked} />);
    if (how === 'keyboard') {
      screen.getByRole('button', { name: 'Open Synthetic bridge' }).focus();
      await user.keyboard('{Enter}');
    } else await user.click(screen.getByText('99'));
    const panel = await screen.findByRole('dialog', { name: 'Synthetic bridge' });
    await waitFor(() => expect(panel).toContainElement(document.activeElement as HTMLElement));
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Open Synthetic bridge' })).toHaveFocus());
  });
});
