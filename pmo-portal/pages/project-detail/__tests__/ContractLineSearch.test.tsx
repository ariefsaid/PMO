import React from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DataTable, type Column } from '@/src/components/templates/table';
import { ContractLineSearch, MatchedCode, MatchedText } from '../ContractLineSearch';

/** #3851 picture 8: one search and one page footer for a contract-line table that is already loaded. Synthetic data only. */
interface Line { id: string; code: string; text: string }
const FIELDS = { code: (line: Line) => line.code, text: (line: Line) => line.text };
const lines = (count: number): Line[] => Array.from({ length: count }, (_, i) => ({
  id: `l${i + 1}`, code: `A.${i + 1}`, text: i + 1 === 237 ? 'Rare zebra paint' : `Common work ${i + 1}`,
}));
const columns: Column<Line>[] = [
  { key: 'item', header: 'Item', size: 300, cell: (line) => <span data-testid={`row-${line.id}`}><MatchedCode value={line.code} /> <MatchedText value={line.text} /></span> },
];
const Table: React.FC<{ rows: Line[] }> = ({ rows }) => (
  <ContractLineSearch rows={rows} fields={FIELDS}>
    {(view) => (
      <>
        <div data-testid="head">{view.control}</div>
        {view.count}
        <DataTable<Line> embedded rows={view.rows} columns={columns} rowKey={(line) => line.id} accessibleName="Lines"
          recordName="lines" filteredEmpty={view.filteredEmpty} state={view.noMatch ? 'empty' : undefined} tableId="line-search-test" {...view.paging} />
      </>
    )}
  </ContractLineSearch>
);
const field = () => screen.queryByRole('searchbox', { name: 'Search by item code or description' });
const drawn = () => screen.queryAllByTestId(/^row-l/);

describe('contract-line search (#3851, picture 8)', () => {
  it('shows no search and no pages for 50 rows', () => {
    render(<Table rows={lines(50)} />);
    expect(field()).not.toBeInTheDocument();
    expect(drawn()).toHaveLength(50);
    expect(screen.queryByRole('navigation', { name: /pag/i })).not.toBeInTheDocument();
  });

  it('shows the search for 51 rows and 50 rows per page', () => {
    render(<Table rows={lines(51)} />);
    expect(field()).toBeInTheDocument();
    expect(drawn()).toHaveLength(50);
  });

  it('finds one line of 300 by a word of its description, past page 5, and by its code', async () => {
    const user = userEvent.setup();
    render(<Table rows={lines(300)} />);
    expect(screen.queryByTestId('row-l237')).not.toBeInTheDocument();
    await user.type(field()!, 'zebra');
    expect(await screen.findByTestId('row-l237')).toBeInTheDocument();
    expect(drawn()).toHaveLength(1);
    expect(screen.getByText('1 line matches of 300')).toBeInTheDocument();
    // The footer of a long list stays for a short result.
    expect(screen.getByText('Showing 1 to 1 of 1')).toBeInTheDocument();
    expect(within(screen.getByTestId('row-l237')).getByText('zebra', { selector: 'mark' })).toBeInTheDocument();

    await user.clear(field()!);
    await user.type(field()!, 'A.299');
    expect(await screen.findByTestId('row-l299')).toBeInTheDocument();
    expect(drawn()).toHaveLength(1);
  });

  it('puts the footer total at the number of matches and goes back to page 1 on a new text', async () => {
    const user = userEvent.setup();
    render(<Table rows={lines(300)} />);
    await user.click(screen.getByRole('button', { name: /next page/i }));
    await user.click(screen.getByRole('button', { name: /next page/i }));
    expect(screen.queryByTestId('row-l101')).toBeInTheDocument();
    // 'a.2' is in the codes A.2, A.20 to A.29 and A.200 to A.299: 1 + 10 + 100 = 111 lines.
    await user.type(field()!, 'a.2');
    expect(await screen.findByText('111 lines match of 300')).toBeInTheDocument();
    expect(drawn()).toHaveLength(50);
    expect(screen.getByText('Showing 1 to 50 of 111')).toBeInTheDocument();
    // Page 1 of the matches: the first match by list order is A.2 (l2), not the third page of the list.
    expect(screen.getByTestId('row-l2')).toBeInTheDocument();
    // Clearing the text is a change too: page 1 again, not the page the person left.
    await user.clear(field()!);
    expect(await screen.findByText('Showing 1 to 50 of 300')).toBeInTheDocument();
    expect(screen.getByTestId('row-l1')).toBeInTheDocument();
  });

  it('keeps the field and says so when nothing matches, and Clear search brings the list back', async () => {
    const user = userEvent.setup();
    render(<Table rows={lines(300)} />);
    await user.type(field()!, 'qqq');
    expect(await screen.findByText('No line for “qqq”')).toBeInTheDocument();
    expect(screen.getByText(/for example “A.3”/)).toBeInTheDocument();
    expect(field()).toBeInTheDocument();
    expect(drawn()).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(field()).toHaveValue('');
    expect(drawn()).toHaveLength(50);
  });

  it('ranks a code match before a description match', async () => {
    const user = userEvent.setup();
    const rows = lines(100);
    rows[90] = { id: 'l91', code: 'ZZ-9', text: 'cement A.5 mix' };
    render(<Table rows={rows} />);
    await user.type(field()!, 'a.5');
    await screen.findByText(/lines? match/);
    const order = drawn().map((cell) => cell.getAttribute('data-testid'));
    // A.5, A.50 to A.59 are code matches; the description match comes after them.
    expect(order[0]).toBe('row-l5');
    expect(order[order.length - 1]).toBe('row-l91');
  });
});
