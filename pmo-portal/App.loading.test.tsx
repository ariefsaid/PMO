import { lazy } from 'react';
import { createMemoryRouter, Link, matchRoutes } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { AuthContext } from './src/auth/AuthContext';
import { signedOutAuth } from './test/signedOutTestAuth';
import { makeTestQueryClient } from './test/testQueryClient';
import { LIGHT_ROUTE_PATHS } from './src/components/shell/lightPages';
import { createAppRouter, RoutedApp } from './App';
import { appRouteConfig } from './appRoutes';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it('keeps navigation usable through a slow route transition and discards a superseded chunk', async () => {
  vi.useFakeTimers();
  // Exercise the shipped root layout with just the destination module held.
  const app = createAppRouter();
  const layout = app.routes[0].element;
  app.dispose();
  let release!: () => void;
  const Slow = lazy(() => new Promise<{ default: () => React.JSX.Element }>((resolve) => {
    release = () => resolve({ default: () => <h1>Late</h1> });
  }));
  const router = createMemoryRouter([{ element: layout, children: [
    { path: '/', element: <nav><Link to="/slow">Slow</Link><Link to="/fast">Fast</Link></nav> },
    { path: '/slow', element: <Slow /> },
    { path: '/fast', element: <h1>Fast result</h1> },
  ] }]);
  render(<AuthContext.Provider value={signedOutAuth()}><QueryClientProvider client={makeTestQueryClient()}>
    <RoutedApp router={router} />
  </QueryClientProvider></AuthContext.Provider>);
  const slow = screen.getByRole('link', { name: 'Slow' });
  slow.focus();
  await act(async () => slow.click());
  await advance(190);
  expect(screen.queryByRole('status', { name: 'Loading page' })).toBeNull();
  await advance(20);
  const feedback = screen.getByRole('status', { name: 'Loading page' });
  expect(feedback).toHaveTextContent('Loading page');
  const progressSegment = feedback.querySelector('[aria-hidden="true"] > div');
  expect(progressSegment).toHaveClass('w-1/3');
  expect(progressSegment).not.toHaveClass('motion-reduce:w-full');
  expect(slow).toHaveFocus();
  await advance(4800);
  expect(screen.getByRole('status', { name: 'Loading page' })).toHaveTextContent('Still loading this page');
  await act(async () => screen.getByRole('link', { name: 'Fast' }).click());
  expect(screen.getByRole('heading')).toHaveTextContent('Fast result');
  expect(screen.queryByRole('status', { name: 'Loading page' })).toBeNull();
  await act(async () => release());
  await advance(5100);
  expect(screen.getByRole('heading')).toHaveTextContent('Fast result');
  expect(screen.queryByRole('status', { name: 'Loading page' })).toBeNull();
  router.dispose();
});

it('routes every registered address through the root layout exercised above', () => {
  const router = createAppRouter();
  try {
    const [layout] = router.routes;
    // New top-level trees bypass the layout. Add an explicit equivalent before allowing one.
    expect(router.routes).toHaveLength(1);
    const outsideShell = [
      '/login', '/terms', '/privacy', '/reset-password', '/update-password', '/oauth/consent',
    ];
    const addresses = [
      ...outsideShell, ...LIGHT_ROUTE_PATHS, ...appRouteConfig.map(({ path }) => path!), '/a-missing-page',
    ];
    for (const path of addresses) {
      const url = path === '*' ? '/unknown' : path.replace(/:[\w]+\??/g, 'sample');
      const matches = matchRoutes(router.routes, url);
      expect(matches?.[0].route, path).toBe(layout);
      expect(matches?.at(-1)?.route.path, path).toBe(outsideShell.includes(path) ? path : '/*');

      if (appRouteConfig.some((route) => route.path === path)) {
        const innerMatches = matchRoutes(appRouteConfig, url);
        expect(innerMatches?.at(-1)?.route, path).toBe(appRouteConfig.find((route) => route.path === path));
      }
    }
  } finally {
    router.dispose();
  }
});
