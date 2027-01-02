import React, { useRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { createMemoryRouter, RouterProvider, useNavigate } from 'react-router';
import { useListReturn } from './useListReturn';

// React draws a router change as a transition, so for a moment the address already holds the search a person typed while the
// page still draws the older one. Opening a record in that moment must remember the address, or Back loses the search.
function List() {
  const { openRecord } = useListReturn({ list: 'companies', contentReady: true });
  const navigate = useNavigate();
  // The open action of the first drawing: what a row still holds until the page draws the new address.
  const drawnBefore = useRef(openRecord);
  return (
    <>
      <button type="button" onClick={() => navigate('/companies?type=Vendor&q=e', { replace: true })}>Search settles</button>
      <button type="button" onClick={() => drawnBefore.current('/companies/company-1')}>Open company</button>
    </>
  );
}

function Detail() {
  const { returnToList } = useListReturn({ list: 'companies' });
  return <button type="button" onClick={() => returnToList()}>Back to Companies</button>;
}

it('AC-LRC-013: a record opened before the page draws the typed search still returns to that search', async () => {
  const router = createMemoryRouter(
    [{ path: '/companies', element: <List /> }, { path: '/companies/:id', element: <Detail /> }],
    { initialEntries: ['/companies?type=Vendor'] },
  );
  render(<RouterProvider router={router} />);
  const press = (name: string) => act(async () => { screen.getByRole('button', { name }).click(); });

  await press('Search settles');
  await press('Open company');
  expect(router.state.location.pathname).toBe('/companies/company-1');
  await press('Back to Companies');

  expect(`${router.state.location.pathname}${router.state.location.search}`).toBe('/companies?type=Vendor&q=e');
});
