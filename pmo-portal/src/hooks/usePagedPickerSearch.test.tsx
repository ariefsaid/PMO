import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { expect, it, vi } from 'vitest';
import { Combobox } from '@/src/components/blocks/fields';
import { usePagedPickerSearch } from './usePagedPickerSearch';

const result = (id: string, name: string) => ({ rows: [{ id, name }], hasMore: false });
type Read = (query: string, offset: number) => Promise<ReturnType<typeof result>>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function Picker({ scope, read }: { scope: string; read: Read }) {
  const { rows, ...search } = usePagedPickerSearch(['picker-test', scope], true, read);
  const [draft, setDraft] = useState('Draft note');

  return (
    <>
      <label>Note <input value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
      <Combobox
        label="Person"
        value="saved"
        selectedOption={{ value: 'saved', label: 'Saved person' }}
        onChange={() => {}}
        serverSearch={{ ...search, options: rows.map(({ id, name }) => ({ value: id, label: name })) }}
      />
    </>
  );
}

it('starts one retry, shows loading, and keeps results with their own scope and query', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const pending = deferred<ReturnType<typeof result>>();
  const firstRead = vi.fn<Read>()
    .mockResolvedValueOnce(result('cached', 'Cached person'))
    .mockRejectedValueOnce(new Error('Refresh failed'))
    .mockReturnValue(pending.promise);
  const currentRead = vi.fn<Read>().mockResolvedValue(result('current', 'Current person'));
  const user = userEvent.setup();
  const view = render(<Picker scope="first" read={firstRead} />, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });

  const note = screen.getByRole('textbox', { name: 'Note' });
  await user.type(note, ' edited');
  const picker = screen.getByRole('combobox', { name: 'Person' });
  await user.click(picker);
  expect(await screen.findByRole('option', { name: 'Cached person' })).toBeInTheDocument();

  // A failed refresh leaves cached data, so a cancelling refetch would start a second request.
  await act(async () => { await client.invalidateQueries({ queryKey: ['picker-test', 'first'] }); });
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(firstRead).toHaveBeenCalledTimes(2);
  act(() => {
    fireEvent.click(retry);
    fireEvent.click(retry);
  });
  expect(await screen.findByTestId('combo-loading')).toHaveAttribute('aria-busy', 'true');
  expect(screen.queryByRole('button', { name: 'Retry' })).toBeNull();
  expect(firstRead).toHaveBeenCalledTimes(3);
  expect(picker).toHaveTextContent('Saved person');
  expect(note).toHaveValue('Draft note edited');

  await user.type(screen.getByRole('combobox', { name: /^search /i }), 'Current');
  view.rerender(<Picker scope="current" read={currentRead} />);
  expect(await screen.findByRole('option', { name: 'Current person' })).toBeInTheDocument();
  expect(currentRead).toHaveBeenCalledWith('Current', 0);

  await act(async () => { pending.resolve(result('earlier', 'Earlier person')); });
  await waitFor(() => expect(client.getQueryState(['picker-test', 'first', ''])?.fetchStatus).toBe('idle'));
  expect(screen.queryByRole('option', { name: 'Earlier person' })).toBeNull();
  expect(screen.getByRole('option', { name: 'Current person' })).toBeInTheDocument();
  expect(picker).toHaveTextContent('Saved person');
  expect(note).toHaveValue('Draft note edited');
});
