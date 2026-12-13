import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { Table } from './table';

it('can keep an existing scroll region while preserving table semantics and row actions', async () => {
  const open = vi.fn();
  render(<div role="region" aria-label="Entries" tabIndex={0}>
    <Table containerClassName="contents" aria-label="Entries">
      <thead><tr><th scope="col">Name</th><th scope="col">Action</th></tr></thead>
      <tbody><tr><td>Example</td><td><button onClick={open}>Open</button></td></tr></tbody>
    </Table>
  </div>);
  const region = screen.getByRole('region', { name: 'Entries' });
  const table = within(region).getByRole('table', { name: 'Entries' });
  expect(table.parentElement).toHaveClass('contents');
  expect(within(table).getByRole('row', { name: 'Example Open' })).toBeInTheDocument();
  await userEvent.click(within(table).getByRole('button', { name: 'Open' }));
  expect(open).toHaveBeenCalledOnce();
});
