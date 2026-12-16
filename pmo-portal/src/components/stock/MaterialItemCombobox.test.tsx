import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const row = (id: string, code: string, description: string | null) => ({ id, code, name: 'Steel pipe', description, unit_id: 'u1' });
const h = vi.hoisted(() => ({
  searches: [] as Array<{ input: { search: string; tagIds?: string[]; excludeIds?: string[] }; enabled: boolean }>,
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
  hasNextPage: false,
  isError: false,
  byIds: [] as unknown[],
  byIdsCalls: [] as string[][],
}));
vi.mock('@/src/hooks/useStock', () => ({
  useStockUnits: () => ({ data: [{ id: 'u1', code: 'm' }] }),
  // The server holds three pipes; only the page matching the typed text comes back.
  useStockItemSearch: (input: { search: string; tagIds?: string[]; excludeIds?: string[] }, enabled: boolean) => {
    h.searches.push({ input, enabled });
    const all = [row('i1', 'PIP-01', '2 in galvanised'), row('i2', 'PIP-02', '4 in black'), row('i3', 'PIP-03', '6 in galvanised')];
    const rows = all.filter((r) => !input.search || `${r.code} ${r.name} ${r.description}`.toLowerCase().includes(input.search.toLowerCase()));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: h.isError, isFetching: false, isFetchingNextPage: false, hasNextPage: h.hasNextPage, fetchNextPage: h.fetchNextPage, refetch: h.refetch };
  },
  useStockItemsByIds: (ids: string[]) => { h.byIdsCalls.push(ids); return { data: ids.length ? h.byIds : [], isError: false }; },
}));

import { MaterialItemCombobox, materialItemOption } from './MaterialItemCombobox';

beforeEach(() => { h.searches.length = 0; h.byIdsCalls.length = 0; h.byIds = []; h.hasNextPage = false; h.isError = false; vi.clearAllMocks(); });

describe('MaterialItemCombobox (server search)', () => {
  it('shows the specification and unit so two pipes with one name can be told apart', () => {
    expect(materialItemOption({ id: 'i1', code: 'PIP-01', name: 'Steel pipe', description: '2 in galvanised', unit: 'm' }).sub).toBe('PIP-01 · m · 2 in galvanised');
  });

  it('reads nothing until the list is opened', () => {
    render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
    expect(h.searches.every((s) => !s.enabled)).toBe(true);
  });

  it('finds an item by a word of its specification after a debounced server search, and saves its id', async () => {
    const onChange = vi.fn();
    render(<MaterialItemCombobox label="Item" value={null} onChange={onChange} />);
    await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
    await userEvent.type(await screen.findByRole('combobox', { name: /search/i }), 'black');
    await waitFor(() => expect(h.searches.at(-1)?.input.search).toBe('black'));
    // the typing did not fire one request per key: the text moved from '' straight to the final word
    expect(h.searches.map((s) => s.input.search).filter((x, i, a) => a.indexOf(x) === i)).toEqual(['', 'black']);
    await userEvent.click(await screen.findByRole('option', { name: /4 in black/ }));
    expect(onChange).toHaveBeenCalledWith('i2');
  });

  it('passes the eligibility to the search: only the given tags, never the excluded items', async () => {
    render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} scope={{ tagIds: ['zero'], excludeIds: ['i9'] }} />);
    await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
    await waitFor(() => expect(h.searches.at(-1)).toMatchObject({ enabled: true, input: { tagIds: ['zero'], excludeIds: ['i9'] } }));
  });

  it('offers more of a long result and asks the server for the next page', async () => {
    h.hasNextPage = true;
    render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
    await userEvent.click(await screen.findByRole('button', { name: /show more/i }));
    expect(h.fetchNextPage).toHaveBeenCalled();
  });

  it('keeps the saved item\'s label from a read of that one id, not from the list', () => {
    h.byIds = [row('i2', 'PIP-02', '4 in black')];
    render(<MaterialItemCombobox label="Item" value="i2" onChange={vi.fn()} error="Put it on one line." />);
    expect(screen.getByRole('combobox', { name: /item/i })).toHaveTextContent('Steel pipe');
    expect(h.byIdsCalls.at(-1)).toEqual(['i2']);
    expect(screen.getByText('Put it on one line.')).toBeInTheDocument();
  });

  it('keeps the picked label after the search text changes', async () => {
    const { rerender } = render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
    await userEvent.click(await screen.findByRole('option', { name: /4 in black/ }));
    rerender(<MaterialItemCombobox label="Item" value="i2" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: /item/i })).toHaveTextContent('Steel pipe');
    expect(h.byIdsCalls.at(-1)).toEqual([]); // the picked label is held; no second read
  });

  it('reports a failed search with a retry', async () => {
    h.isError = true;
    render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
    await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
    await userEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));
    expect(h.refetch).toHaveBeenCalled();
  });
});
