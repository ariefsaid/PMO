import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createBrowserRouter, useSearchParams } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, expect, it } from 'vitest';
import { useUrlSearchInput } from './useListWorkingSet';

afterEach(() => { window.history.replaceState(null, '', '/'); });

// The panel's code loads on demand, so the router holds the new address back while the old page stays on the screen.
let load: () => void = () => {};
const Panel = React.lazy(() => new Promise<{ default: React.FC }>((resolve) => { load = () => resolve({ default: () => <p>Panel</p> }); }));
function List() {
  const [params, setParams] = useSearchParams();
  const set = (key: string, value: string) => setParams((current) => {
    const next = new URLSearchParams(current);
    next.set(key, value);
    return next;
  }, { replace: true });
  const [text, setText] = useUrlSearchInput(params.get('q') ?? '', (q) => set('q', q), 20);
  return (
    <>
      <input aria-label="Search" value={text} onChange={(e) => setText(e.target.value)} />
      <button onClick={() => set('open', 'r1')}>Open</button>
      {params.get('open') && <Panel />}
    </>
  );
}

it('a record opened right after typing stays open when the search text settles', async () => {
  window.history.replaceState(null, '', '/list');
  const router = createBrowserRouter([{ path: '/list', element: <React.Suspense fallback={null}><List /></React.Suspense> }]);
  render(<RouterProvider router={router} />);
  fireEvent.change(await screen.findByLabelText('Search'), { target: { value: 'pipe' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Open' })); });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); }); // the text settles while the panel still loads
  await act(async () => { load(); });
  expect(await screen.findByText('Panel')).toBeInTheDocument();
  await waitFor(() => expect(new URLSearchParams(window.location.search).get('q')).toBe('pipe'));
  expect(new URLSearchParams(window.location.search).get('open')).toBe('r1');
  expect(screen.getByText('Panel')).toBeInTheDocument();
});
