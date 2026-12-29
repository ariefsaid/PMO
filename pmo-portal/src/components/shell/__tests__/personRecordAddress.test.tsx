import { render, screen } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it } from 'vitest';
import { appRouteConfig } from '@/appRoutes';
import { breadcrumbForPath, recordLabelForPath } from '../routeMatch';

describe('#3856 a person record belongs to People', () => {
  it('reads People > the name, with People linked', () => {
    const label = recordLabelForPath('/people/p1', { people: [{ id: 'p1', name: 'Sinta Wibowo' }] });
    const crumbs = breadcrumbForPath('/people/p1', label);
    expect(crumbs.map((c) => c.label)).toEqual(['People', 'Sinta Wibowo']);
    expect(crumbs[0].href).toBe('/people');
  });

  it('keeps the old address working by redirect, with its search and hash', async () => {
    const old = appRouteConfig.find((r) => r.path === '/equipment/people/:personId')!;
    const router = createMemoryRouter([old, { path: '/people/:personId', element: <p>Person page</p> }], { initialEntries: ['/equipment/people/p1?from=mail#documents'] });
    render(<RouterProvider router={router} />);
    expect(await screen.findByText('Person page')).toBeInTheDocument();
    expect(router.state.location).toMatchObject({ pathname: '/people/p1', search: '?from=mail', hash: '#documents' });
  });
});
