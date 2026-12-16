import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const row = (id: string, code: string, description: string | null) => ({ id, code, name: 'Steel pipe', description, unit_id: 'u1' });
const h = vi.hoisted(() => ({
  searches: [] as Array<{ input: { search: string; tagIds?: string[]; excludeIds?: string[] }; enabled: boolean }>,
  fetchNextPage: vi.fn(),
  refetch: vi.fn(),
  hasNextPage: false,
  emptyCatalogue: false,
  request: vi.fn(),
  isError: false,
  byIds: [] as unknown[],
  byIdsCalls: [] as string[][],
  byIdsState: { isError: false, isPending: false, isFetching: false, refetch: vi.fn() },
  unitsState: { data: [{ id: 'u1', code: 'm' }] as unknown, isPending: false, isError: false, refetch: vi.fn() },
}));
vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: { requestMissingMaterial: (i: unknown) => h.request(i) } } } }));
vi.mock('@/src/hooks/useStock', () => ({
  useStockUnits: () => h.unitsState,
  // The server holds three pipes; only the page matching the typed text comes back.
  useStockItemSearch: (input: { search: string; tagIds?: string[]; excludeIds?: string[] }, enabled: boolean) => {
    h.searches.push({ input, enabled });
    const all = [row('i1', 'PIP-01', '2 in galvanised'), row('i2', 'PIP-02', '4 in black'), row('i3', 'PIP-03', '6 in galvanised')];
    const rows = h.emptyCatalogue ? [] : all.filter((r) => !input.search || `${r.code} ${r.name} ${r.description}`.toLowerCase().includes(input.search.toLowerCase()));
    return { data: { pages: [{ rows, total: rows.length }] }, isPending: false, isError: h.isError, isFetching: false, isFetchingNextPage: false, hasNextPage: h.hasNextPage, fetchNextPage: h.fetchNextPage, refetch: h.refetch };
  },
  useStockItemsByIds: (ids: string[]) => { h.byIdsCalls.push(ids); return { data: ids.length && !h.byIdsState.isPending && !h.byIdsState.isError ? h.byIds : undefined, ...h.byIdsState }; },
}));

import { MaterialItemCombobox, materialItemOption } from './MaterialItemCombobox';

beforeEach(() => {
  h.searches.length = 0; h.byIdsCalls.length = 0; h.byIds = []; h.hasNextPage = false; h.isError = false; h.emptyCatalogue = false; vi.clearAllMocks(); h.request.mockReset();
  h.byIdsState = { isError: false, isPending: false, isFetching: false, refetch: vi.fn() };
  h.unitsState = { data: [{ id: 'u1', code: 'm' }], isPending: false, isError: false, refetch: vi.fn() };
});

describe('MaterialItemCombobox (server search)', () => {
  it('keeps an authorised saved label while its identity read fails, and retries without changing the id', async () => {
    h.byIdsState.isError = true;
    const onChange = vi.fn();
    render(<MaterialItemCombobox label="Item" value="i2" selectedLabel="Steel pipe · PIP-02 · 4 in black" onChange={onChange} />);
    expect(screen.getByRole('combobox', { name: 'Item' })).toHaveTextContent('Steel pipe · PIP-02 · 4 in black');
    await userEvent.click(screen.getByRole('button', { name: 'Retry saved item' }));
    expect(h.byIdsState.refetch).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
  });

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

  describe('a saved item that is not shown yet', () => {
    it('says it is loading, not an endless ellipsis', () => {
      h.byIdsState = { ...h.byIdsState, isPending: true, isFetching: true };
      render(<MaterialItemCombobox label="Item" value="i2" onChange={vi.fn()} />);
      const trigger = screen.getByRole('combobox', { name: /item/i });
      expect(trigger).toHaveTextContent(/loading item/i);
      expect(trigger.textContent?.trim()).not.toBe('…');
    });

    it('says it could not be loaded, keeps the saved id and offers one guarded Retry', async () => {
      const onChange = vi.fn();
      h.byIdsState = { ...h.byIdsState, isError: true };
      const view = render(<MaterialItemCombobox label="Item" value="i2" onChange={onChange} />);
      expect(screen.getByRole('combobox', { name: /item/i })).toHaveTextContent(/could not be loaded/i);
      await userEvent.click(screen.getByRole('button', { name: /try again|retry/i }));
      expect(h.byIdsState.refetch).toHaveBeenCalledTimes(1);
      expect(onChange).not.toHaveBeenCalled();
      // while the retry runs, a second tap does not start another read
      h.byIdsState = { ...h.byIdsState, isError: true, isFetching: true };
      view.rerender(<MaterialItemCombobox label="Item" value="i2" onChange={onChange} />);
      expect(screen.getByRole('button', { name: /try again|retry|loading/i })).toHaveAttribute('aria-disabled', 'true');
      await userEvent.click(screen.getByRole('button', { name: /retry/i }));
      expect(h.byIdsState.refetch).toHaveBeenCalledTimes(1);
    });

    it('says the item is no longer available when the read succeeded without it, and offers no Retry', () => {
      h.byIds = [];
      render(<MaterialItemCombobox label="Item" value="i2" onChange={vi.fn()} />);
      expect(screen.getByRole('combobox', { name: /item/i })).toHaveTextContent(/no longer available/i);
      expect(screen.queryByRole('button', { name: /try again|retry/i })).toBeNull();
    });
  });

  describe('the unit is part of the identity', () => {
    it('does not offer items without a unit while units load: the list says loading', async () => {
      h.unitsState = { ...h.unitsState, data: undefined, isPending: true };
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
      expect(screen.queryByRole('option')).toBeNull();
    });

    it('a failed unit read is an error with its own Retry, not a list that silently drops the unit', async () => {
      h.unitsState = { ...h.unitsState, data: undefined, isError: true };
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(screen.queryByRole('option')).toBeNull();
      await userEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));
      expect(h.unitsState.refetch).toHaveBeenCalled();
    });

    it('a saved item whose unit is still loading keeps a marker where the unit goes', () => {
      h.byIds = [row('i2', 'PIP-02', '4 in black')];
      h.unitsState = { ...h.unitsState, data: undefined, isPending: true };
      render(<MaterialItemCombobox label="Item" value="i2" onChange={vi.fn()} />);
      expect(screen.getByTitle(/PIP-02 · …/)).toBeInTheDocument();
    });
  });

  describe('eligibility that is empty or not known yet', () => {
    it('a confirmed empty tag set is an empty result, never loading and never an unrestricted search', async () => {
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} scope={{ tagIds: [], status: 'ready' }} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(await screen.findByText(/no items are eligible/i)).toBeInTheDocument();
      expect(screen.queryByRole('option')).toBeNull();
      expect(h.searches.every((s) => Array.isArray(s.input.tagIds) && s.input.tagIds.length === 0)).toBe(true);
    });

    it('while the eligibility is still loading the list says loading and the search is not asked', async () => {
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} scope={{ tagIds: [], status: 'loading' }} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(await screen.findByTestId('combo-loading')).toBeInTheDocument();
      expect(screen.queryByText(/no items are eligible/i)).toBeNull();
      expect(h.searches.every((s) => s.enabled === false || s.input.tagIds?.length === 0)).toBe(true);
    });

    it('a failed eligibility read is an error and its Retry runs the parent retry', async () => {
      const onRetry = vi.fn();
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} scope={{ tagIds: [], status: 'error', onRetry }} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      await userEvent.click(await screen.findByRole('button', { name: /retry|try again/i }));
      expect(onRetry).toHaveBeenCalled();
    });
  });

  describe('a missing material (#3564)', () => {
    it('a search with no match names the search and offers a permitted creator the Materials screen in a new tab, without touching the value', async () => {
      const onChange = vi.fn();
      render(<MaterialItemCombobox label="Item" value={null} onChange={onChange} mayAddMaterial />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      await userEvent.type(await screen.findByRole('combobox', { name: /search/i }), 'zzz');
      expect(await screen.findByText(/No item matches "zzz"/)).toBeInTheDocument();
      const link = screen.getByTestId('material-add-link');
      expect(link).toHaveAttribute('href', '/stock/materials');
      expect(link).toHaveAttribute('target', '_blank');
      expect(onChange).not.toHaveBeenCalled();
    });

    it('an empty catalogue is told apart from no match', async () => {
      h.emptyCatalogue = true;
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(await screen.findByText(/No items have been added yet/)).toBeInTheDocument();
    });

    it('someone who may not add materials sees no add link, only who to ask, and keeps the form', async () => {
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      await userEvent.type(await screen.findByRole('combobox', { name: /search/i }), 'zzz');
      expect(await screen.findByTestId('material-ask-help')).toHaveTextContent('This form stays as it is');
      expect(screen.queryByTestId('material-add-link')).toBeNull();
    });

    it('a failed lookup is an error with Retry, not an empty result', async () => {
      h.isError = true;
      render(<MaterialItemCombobox label="Item" value={null} onChange={vi.fn()} />);
      await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
      expect(await screen.findByRole('button', { name: /retry|try again/i })).toBeInTheDocument();
      expect(screen.queryByTestId('material-missing-help')).toBeNull();
    });

    describe('asking the catalogue maintainers (owner decision 16 Dec)', () => {
      const search = async (onChange = vi.fn(), mayAddMaterial = false) => {
        render(<MaterialItemCombobox label="Item" value={null} onChange={onChange} mayAddMaterial={mayAddMaterial} />);
        await userEvent.click(screen.getByRole('combobox', { name: /item/i }));
        await userEvent.type(await screen.findByRole('combobox', { name: /search/i }), 'zzz');
        return onChange;
      };

      it('someone who may not add materials can ask for the searched one; the form value is untouched and nothing is created', async () => {
        h.request.mockResolvedValue(2);
        const onChange = await search();
        await userEvent.click(await screen.findByRole('button', { name: /Ask for "zzz" to be added/ }));
        expect(await screen.findByTestId('material-request-sent')).toHaveTextContent('This form stays as it is');
        expect(h.request).toHaveBeenCalledTimes(1);
        expect(h.request.mock.calls[0][0]).toMatchObject({ name: 'zzz', returnPath: window.location.pathname + window.location.search });
        expect(onChange).not.toHaveBeenCalled();
      });

      it('a failed send says so and the retry is the same request, so the maintainers are told once', async () => {
        h.request.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(1);
        await search();
        await userEvent.click(await screen.findByRole('button', { name: /Ask for "zzz"/ }));
        expect(await screen.findByTestId('material-request-error')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /Ask for "zzz"/ }));
        await screen.findByTestId('material-request-sent');
        expect(h.request.mock.calls[1][0].requestId).toBe(h.request.mock.calls[0][0].requestId);
      });

      it('an organisation where nobody may add materials says so instead of pretending it was sent', async () => {
        h.request.mockRejectedValue(Object.assign(new Error('nobody in this organisation can add materials'), { code: 'not-found' }));
        await search();
        await userEvent.click(await screen.findByRole('button', { name: /Ask for "zzz"/ }));
        expect(await screen.findByTestId('material-request-error')).toHaveTextContent('Nobody in your organisation can add materials yet');
        expect(screen.queryByTestId('material-request-sent')).toBeNull();
      });

      it('a permitted creator gets the Materials link and no request button', async () => {
        await search(vi.fn(), true);
        await screen.findByTestId('material-add-link');
        expect(screen.queryByRole('button', { name: /Ask for/ })).toBeNull();
        expect(h.request).not.toHaveBeenCalled();
      });
    });
  });
});
