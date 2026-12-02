import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { createBrowserRouter } from 'react-router';
import { RequireAuth } from './src/auth/RequireAuth';
import { supabase } from './src/lib/supabase/client';
import { listProjectIdentity } from './src/lib/db/projects';

const reads = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn(), render: vi.fn() }));
vi.mock('@/src/hooks/useResolvedLocale', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/hooks/useResolvedLocale')>(),
  useOrgDefaultsReady: () => true,
}));

vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null } }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signInWithPassword: vi.fn(),
      signInWithOtp: vi.fn(),
      signInWithOAuth: vi.fn(),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from: reads.from.mockImplementation(() => ({ select: () => ({ order: () => ({ range: async () => ({ data: [], error: null }) }) }) })),
    rpc: reads.rpc,
  },
}));

// Route-code downloads have their own preload tests; keep this proof about the real auth/router boundary.
vi.mock('./App', async (importOriginal) => ({
  ...await importOriginal<typeof import('./App')>(),
  preloadForPath: vi.fn(),
  createAppRouter: () => createBrowserRouter([
    { path: '/login', element: <h1>Sign in</h1> },
    { element: <RequireAuth />, children: [{ path: '/projects', element: <ProtectedProjects /> }] },
  ]),
}));
import Startup from './Startup';

function ProtectedProjects() {
  reads.render();
  useEffect(() => { void listProjectIdentity(); }, []);
  return <main>Protected projects</main>;
}

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('Early startup: unauthenticated guard', () => {
  it('the early startup boundary sends a signed-out deep link to the existing login page', async () => {
    window.history.pushState({}, '', '/projects');
    const seen: string[] = [];
    const observer = new MutationObserver(() => { seen.push(document.body.textContent ?? ''); });
    observer.observe(document.body, { childList: true, subtree: true });
    render(<Startup />);
    await act(async () => { await import('./startupApp'); });
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
    observer.disconnect();
    expect(reads.render).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalled();
    expect(supabase.rpc).not.toHaveBeenCalled();
    expect(seen.some((text) => text.includes('Protected projects'))).toBe(false);
  });

});
