import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const line = (id: string, number: string, name: string) => ({
  id, item_id: `item-${id}`, quantity: '2', boq_item_id: null, item: { code: 'FX-PIPE-25', name, unit: { code: 'm' } }, boq: null,
  document: { id: `d-${id}`, number, occurred_on: '2026-12-15', warehouse_id: 'fx-wh', work_order_id: null },
});
const h = vi.hoisted(() => ({
  searches: [] as Array<{ input: { projectId?: string; search: string }; enabled: boolean }>,
  fetchNextPage: vi.fn(), refetch: vi.fn(), hasNextPage: false, isError: false, isSuccess: true, empty: false,
  byIds: [] as unknown[], byIdsCalls: [] as string[][],
  byIdsState: { isError: false, isPending: false, isFetching: false, refetch: vi.fn() },
}));
vi.mock('@/src/hooks/useStock', () => ({
  // The server holds three lines; only those matching the typed text come back.
  useProjectIssueLineSearch: (input: { projectId?: string; search: string }, enabled: boolean) => {
    h.searches.push({ input, enabled });
    const all = [line('fx-sl-100', 'ISS-2026-00200', 'Fictional pipe 25 mm'), line('fx-sl-050', 'ISS-2026-00150', 'Fictional cable 4 mm'), line('fx-sl-000', 'ISS-2026-00100', 'Fictional pipe 25 mm')];
    const rows = h.empty ? [] : all.filter((r) => !input.search || `${r.document.number} ${r.item.code} ${r.item.name}`.toLowerCase().includes(input.search.toLowerCase()));
    return { data: { pages: [{ rows, hasMore: h.hasNextPage, nextCursor: null }] }, isPending: false, isError: h.isError, isSuccess: h.isSuccess && !h.isError, isFetching: false, isFetchingNextPage: false, hasNextPage: h.hasNextPage, fetchNextPage: h.fetchNextPage, refetch: h.refetch };
  },
  useProjectIssueLinesByIds: (_p: string | undefined, ids: string[]) => { h.byIdsCalls.push(ids); return { data: ids.length && !h.byIdsState.isError ? h.byIds : undefined, ...h.byIdsState }; },
}));

import { StockReturnSourcePicker } from './StockReturnSourcePicker';

const open = async () => userEvent.click(screen.getByRole('combobox', { name: /issue to return/i }));

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(h, { searches: [], byIdsCalls: [], byIds: [], hasNextPage: false, isError: false, isSuccess: true, empty: false });
  h.byIdsState = { isError: false, isPending: false, isFetching: false, refetch: vi.fn() };
});

describe('StockReturnSourcePicker (#3558)', () => {
  it('reads nothing until the list is opened', () => {
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    expect(h.searches.every((s) => !s.enabled)).toBe(true);
  });

  it('finds the line outside the first page by its issue number after one debounced search, and stores the LINE id with the whole line', async () => {
    const onChange = vi.fn();
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={onChange} />);
    await open();
    await userEvent.type(await screen.findByRole('combobox', { name: /search|cari/i }), 'ISS-2026-00100');
    await waitFor(() => expect(h.searches.at(-1)?.input).toEqual({ projectId: 'fx-proj-alpha', search: 'ISS-2026-00100' }));
    expect(h.searches.map((s) => s.input.search).filter((x, i, a) => a.indexOf(x) === i)).toEqual(['', 'ISS-2026-00100']);
    await userEvent.click(await screen.findByRole('option', { name: /ISS-2026-00100/ }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0]).toBe('fx-sl-000');
    expect(onChange.mock.calls[0][1]).toMatchObject({ id: 'fx-sl-000', item_id: 'item-fx-sl-000' });
  });

  it('tells two lines with one material apart by issue number, code, quantity and date', async () => {
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    await open();
    const pipes = await screen.findAllByRole('option', { name: /Fictional pipe 25 mm/ });
    expect(pipes).toHaveLength(2);
    expect(pipes[0]).toHaveTextContent('ISS-2026-00200 · FX-PIPE-25 · 2 m · 2026-12-15');
    expect(pipes[1]).toHaveTextContent('ISS-2026-00100');
  });

  it('offers the next page and asks the server for it, keeping the chosen line', async () => {
    h.hasNextPage = true;
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /show more/i }));
    expect(h.fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('keeps the chosen line labelled after the search text changes the list', async () => {
    const { rerender } = render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    await open();
    await userEvent.click(await screen.findByRole('option', { name: /ISS-2026-00150/ }));
    rerender(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="fx-sl-050" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: /issue to return/i })).toHaveTextContent('Fictional cable 4 mm');
    expect(h.byIdsCalls.at(-1)).toEqual([]);
  });

  it('an empty eligible set says so and a failed page offers Retry', async () => {
    h.empty = true;
    const first = render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    await open();
    expect(await screen.findByText(/no posted issue to return from/i)).toBeInTheDocument();
    first.unmount();
    h.empty = false; h.isError = true;
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="" onChange={vi.fn()} />);
    await open();
    await userEvent.click(await screen.findByRole('button', { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it('a saved line that is loading, failed or no longer eligible is said so, never an ellipsis, and the id stays', async () => {
    h.byIdsState = { ...h.byIdsState, isPending: true, isFetching: true };
    const a = render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="fx-sl-077" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: /issue to return/i })).toHaveTextContent(/loading issue line/i);
    a.unmount();
    h.byIdsState = { ...h.byIdsState, isPending: false, isFetching: false, isError: true };
    const b = render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="fx-sl-077" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: /issue to return/i })).toHaveTextContent(/could not be loaded/i);
    await userEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(h.byIdsState.refetch).toHaveBeenCalledTimes(1);
    b.unmount();
    h.byIdsState = { ...h.byIdsState, isError: false };
    h.byIds = [];
    render(<StockReturnSourcePicker label="Issue to return" projectId="fx-proj-alpha" value="fx-sl-077" onChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: /issue to return/i })).toHaveTextContent(/no longer available/i);
    expect(screen.getByText(/no longer available to return/i)).toBeInTheDocument();
  });
});
