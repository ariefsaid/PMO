import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BoqSearch } from './BoqSearch';

/** #3191: the project's contract line list can be searched by item code or description. */
const rows = [
  { id: 'a', item_code: 'PIPE-01', description: 'Pipe laying 12 inch' },
  { id: 'b', item_code: 'WELD-07', description: 'Butt weld' },
  { id: 'c', item_code: 'COAT-02', description: 'Pipe coating' },
];
const list = (shown: readonly (typeof rows)[number][], clear: { message: string; onClearFilters: () => void } | undefined) => (
  <div>
    <ul>{shown.map((r) => <li key={r.id}>{r.item_code}</li>)}</ul>
    {clear && <p>{clear.message}<button onClick={clear.onClearFilters}>clear</button></p>}
  </div>
);

describe('AC-WSR-010 BoqSearch', () => {
  it('narrows the list as the person types and says so when nothing matches, with a way back', async () => {
    const user = userEvent.setup();
    render(<BoqSearch rows={rows}>{list}</BoqSearch>);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await user.type(screen.getByRole('searchbox', { name: 'Search lines by code or description' }), 'pipe');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['PIPE-01', 'COAT-02']);
    await user.type(screen.getByRole('searchbox'), 'x');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    expect(screen.getByText('No lines match this search')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'clear' }));
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByRole('searchbox')).toHaveValue('');
  });
  it('matches the item code or the description, ignoring case and surrounding spaces', async () => {
    const user = userEvent.setup();
    render(<BoqSearch rows={rows}>{list}</BoqSearch>);
    const box = screen.getByRole('searchbox');
    await user.type(box, '  WELD ');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['WELD-07']);
    await user.clear(box);
    await user.type(box, 'butt');
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['WELD-07']);
  });
  it('shows no search box when the project has no lines', () => {
    render(<BoqSearch rows={[]}>{list}</BoqSearch>);
    expect(screen.queryByRole('searchbox')).toBeNull();
  });
});
