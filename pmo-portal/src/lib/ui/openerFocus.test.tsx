import { afterEach, expect, it } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { useEffect, useRef } from 'react';
import { MemoryRouter, Navigate, Route, Routes, useNavigate } from 'react-router';
import { useOpenerFocusReturn } from './openerFocus';

// #3591: leaving a screen through a control and coming back (Cancel, Back) puts focus on that
// control again; when it no longer exists, focus goes to the page heading, never to a stranger.
afterEach(cleanup);

function Shell({ children }: { children: React.ReactNode }) {
  useOpenerFocusReturn();
  return <>{children}</>;
}

function List({ withButton = true, autofocusSearch = false }: { withButton?: boolean; autofocusSearch?: boolean }) {
  const navigate = useNavigate();
  const search = useRef<HTMLInputElement>(null);
  useEffect(() => { if (autofocusSearch) search.current?.focus(); }, [autofocusSearch]);
  return (
    <main>
      <h1>Expense claims</h1>
      <input ref={search} aria-label="Search claims" />
      <button type="button" onClick={() => navigate('/elsewhere')}>Other</button>
      {withButton && <button type="button" onClick={() => navigate('/claims/new')}>New claim</button>}
      <button type="button" onClick={() => navigate('/claims/redirect')}>Redirected claim</button>
    </main>
  );
}

function Create() {
  const navigate = useNavigate();
  return (
    <main>
      <h1>New claim</h1>
      <button type="button" onClick={() => navigate('/claims')}>Cancel</button>
      <button type="button" onClick={() => navigate('/elsewhere')}>Somewhere else</button>
    </main>
  );
}

function Elsewhere() {
  const navigate = useNavigate();
  return <main><h1>Elsewhere</h1><button type="button" onClick={() => navigate('/claims')}>Claims</button></main>;
}

function renderApp(list: React.ReactElement, initial = '/claims') {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Shell>
        <Routes>
          <Route path="/claims" element={list} />
          <Route path="/claims/new" element={<Create />} />
          <Route path="/elsewhere" element={<Elsewhere />} />
          <Route path="/claims/redirect" element={<Navigate to="/claims/new" replace />} />
        </Routes>
      </Shell>
    </MemoryRouter>,
  );
}

it('returns focus to the control that left the screen after Cancel', async () => {
  const user = userEvent.setup();
  renderApp(<List />);
  await user.click(screen.getByRole('button', { name: 'New claim' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'New claim' })).toHaveFocus());
});

it('returns focus by keyboard too', async () => {
  const user = userEvent.setup();
  renderApp(<List />);
  screen.getByRole('button', { name: 'New claim' }).focus();
  await user.keyboard('{Enter}');
  (await screen.findByRole('button', { name: 'Cancel' })).focus();
  await user.keyboard('{Enter}');
  await waitFor(() => expect(screen.getByRole('button', { name: 'New claim' })).toHaveFocus());
});

it('focuses the page heading when the control no longer exists', async () => {
  const user = userEvent.setup();
  let showButton = true;
  function Toggling() { return <List withButton={showButton} />; }
  renderApp(<Toggling />);
  await user.click(screen.getByRole('button', { name: 'New claim' }));
  showButton = false;
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  const heading = await screen.findByRole('heading', { name: 'Expense claims' });
  await waitFor(() => expect(heading).toHaveFocus(), { timeout: 4000 });
  expect(screen.queryByRole('button', { name: 'New claim' })).toBeNull();
});

it('never moves focus the screen already placed', async () => {
  const user = userEvent.setup();
  let autofocus = false;
  function Autofocusing() { return <List autofocusSearch={autofocus} />; }
  renderApp(<Autofocusing />);
  await user.click(screen.getByRole('button', { name: 'New claim' }));
  autofocus = true;
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  const search = await screen.findByRole('textbox', { name: 'Search claims' });
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(search).toHaveFocus();
});

it('does nothing when the person arrives from a screen this one did not open', async () => {
  const user = userEvent.setup();
  renderApp(<List />);
  await user.click(screen.getByRole('button', { name: 'New claim' }));
  await user.click(await screen.findByRole('button', { name: 'Somewhere else' }));
  await user.click(await screen.findByRole('button', { name: 'Claims' }));
  await screen.findByRole('heading', { name: 'Expense claims' });
  await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(screen.getByRole('button', { name: 'New claim' })).not.toHaveFocus();
});

it('follows a redirect the opened screen makes, so Back still returns focus', async () => {
  const user = userEvent.setup();
  renderApp(<List />);
  await user.click(screen.getByRole('button', { name: 'Redirected claim' }));
  await user.click(await screen.findByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.getByRole('button', { name: 'Redirected claim' })).toHaveFocus());
});
