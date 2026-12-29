import React from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ItemPicker } from './ItemPicker';

const h = vi.hoisted(() => ({
  items: { data: [] as unknown[], error: null as unknown } as { data: unknown[]; error: unknown; refetch?: () => void },
  request: vi.fn(),
}));

vi.mock('@/src/lib/repositories', () => ({ repositories: { stock: { master: { requestMissingMaterial: (i: unknown) => h.request(i) } } } }));
vi.mock('@/src/hooks/useStock', () => ({ useStockItems: () => h.items }));

describe('ItemPicker empty state', () => {
  beforeEach(() => {
    h.items = { data: [], error: null };
  });

  it('tells the user why no item can be selected and where to add one', async () => {
    const user = userEvent.setup();
    render(<ItemPicker label="Stock item" value={null} onChange={() => {}} />);

    await user.click(screen.getByRole('combobox', { name: 'Stock item' }));

    expect(await screen.findByText('No stock items yet: add one in Stock setup.')).toBeInTheDocument();
  });
});

describe('ItemPicker missing item help (#2793)', () => {
  const cement = { id: 'i1', code: 'CEM', name: 'Cement 50kg', archived_at: null };
  beforeEach(() => {
    h.items = { data: [cement], error: null };
    h.request.mockReset().mockResolvedValue(2);
  });
  const search = async (text: string, props: Partial<React.ComponentProps<typeof ItemPicker>> = {}) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(<ItemPicker label="Item" value={null} onChange={onChange} {...props} />);
    await user.click(screen.getByRole('combobox', { name: 'Item' }));
    await user.type(await screen.findByRole('combobox', { name: /search/i }), text);
    return { user, onChange };
  };
  const mayNot = { mayAddMaterial: false, requestContext: 'Receive goods' };

  it('a person who may not add items reads what to do and can ask for the searched item, for this form', async () => {
    const { user, onChange } = await search('PVC pipe', mayNot);
    expect(await screen.findByText('No item matches "PVC pipe".')).toBeInTheDocument();
    expect(screen.getByTestId('material-ask-help')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /as a new item/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Ask for "PVC pipe" to be added' }));
    expect(await screen.findByTestId('material-request-sent')).toHaveTextContent('This form stays as it is');
    expect(h.request).toHaveBeenCalledTimes(1);
    expect(h.request.mock.calls[0][0]).toMatchObject({ name: 'PVC pipe', context: 'Receive goods' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: /search/i })).toHaveValue('PVC pipe');
  });

  it('a second tap while the request is on its way sends nothing more', async () => {
    let finish = (_people: number) => {};
    h.request.mockReturnValue(new Promise<number>((resolve) => { finish = resolve; }));
    const { user } = await search('PVC pipe', mayNot);
    const ask = await screen.findByRole('button', { name: /Ask for "PVC pipe"/ });
    await user.click(ask);
    await user.click(ask);
    expect(h.request).toHaveBeenCalledTimes(1);
    finish(1);
    expect(await screen.findByTestId('material-request-sent')).toBeInTheDocument();
  });

  it('another typed name is another request, and a reply for the first name never says the second was sent', async () => {
    let finish = (_people: number) => {};
    h.request.mockReturnValueOnce(new Promise<number>((resolve) => { finish = resolve; }));
    const { user } = await search('PVC pipe', mayNot);
    await user.click(await screen.findByRole('button', { name: /Ask for "PVC pipe"/ }));
    await user.type(screen.getByRole('combobox', { name: /search/i }), 's');
    finish(1);
    await user.click(await screen.findByRole('button', { name: 'Ask for "PVC pipes" to be added' }));
    await waitFor(() => expect(h.request).toHaveBeenCalledTimes(2));
    expect(h.request.mock.calls[1][0].name).toBe('PVC pipes');
    expect(h.request.mock.calls[1][0].requestId).not.toBe(h.request.mock.calls[0][0].requestId);
  });

  it('says when nobody may add items, and a failed send can be tried again as the same request', async () => {
    h.request.mockRejectedValueOnce(Object.assign(new Error('nobody'), { code: 'P0002' })).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user } = await search('PVC pipe', mayNot);
    const ask = () => user.click(screen.getByRole('button', { name: /Ask for "PVC pipe"/ }));
    await ask();
    expect(await screen.findByTestId('material-request-error')).toHaveTextContent('Nobody in your organisation can add materials yet');
    await ask();
    await waitFor(() => expect(screen.getByTestId('material-request-error')).not.toHaveTextContent('Nobody'));
    await ask();
    expect(await screen.findByTestId('material-request-sent')).toBeInTheDocument();
    expect(new Set(h.request.mock.calls.map(([i]) => i.requestId)).size).toBe(1);
  });

  it.each(['z', 'z'.repeat(201)])('offers no request for a name the server refuses for its length', async (name) => {
    const user = userEvent.setup();
    render(<ItemPicker label="Item" value={null} onChange={() => {}} {...mayNot} />);
    await user.click(screen.getByRole('combobox', { name: 'Item' }));
    await user.click(await screen.findByRole('combobox', { name: /search/i }));
    await user.paste(name);
    expect(await screen.findByTestId('material-ask-help')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ask for/ })).toBeNull();
  });

  it('a person who may add items gets one button that closes the list and hands over the typed name', async () => {
    const onAddNew = vi.fn();
    const { user } = await search(' PVC pipe ', { mayAddMaterial: true, onAddNew, requestContext: 'Receive goods' });
    const add = await screen.findByRole('button', { name: 'Add "PVC pipe" as a new item' });
    expect(screen.queryByTestId('material-add-link')).toBeNull();
    expect(screen.queryByRole('button', { name: /Ask for/ })).toBeNull();
    await user.click(add);
    expect(onAddNew).toHaveBeenCalledTimes(1);
    expect(onAddNew).toHaveBeenCalledWith('PVC pipe');
    await waitFor(() => expect(screen.queryByRole('combobox', { name: /search/i })).toBeNull());
    expect(screen.getByRole('combobox', { name: 'Item' })).toBeEnabled();
  });

  it('reads the list again when it is reopened after a search that found nothing, so an item added meanwhile is found; never otherwise', async () => {
    const refetch = vi.fn();
    h.items = { data: [cement], error: null, refetch };
    const { user } = await search('PVC pipe', mayNot);
    await screen.findByTestId('material-missing-help');
    expect(refetch).not.toHaveBeenCalled();
    const reopen = async () => {
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('combobox', { name: /search/i })).toBeNull());
      await user.click(screen.getByRole('combobox', { name: 'Item' }));
      await screen.findByRole('combobox', { name: /search/i });
    };
    await reopen();
    expect(refetch).toHaveBeenCalledTimes(1);
    await reopen();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it('shows nothing extra on the screens that do not ask for the help', async () => {
    await search('PVC pipe');
    expect(await screen.findByText(/matches “PVC pipe”/)).toBeInTheDocument();
    expect(screen.queryByTestId('material-missing-help')).toBeNull();
  });

  it('keeps the empty catalogue message while nothing is typed', async () => {
    h.items = { data: [], error: null };
    const user = userEvent.setup();
    render(<ItemPicker label="Item" value={null} onChange={() => {}} {...mayNot} />);
    await user.click(screen.getByRole('combobox', { name: 'Item' }));
    expect(await screen.findByText('No stock items yet: add one in Stock setup.')).toBeInTheDocument();
    expect(screen.queryByTestId('material-missing-help')).toBeNull();
  });
});
