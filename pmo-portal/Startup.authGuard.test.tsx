import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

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
    from: vi.fn(() => ({ select: () => ({ eq: () => ({ single: vi.fn().mockResolvedValue({ data: null, error: null }) }) }) })),
  },
}));

// Route-code downloads have their own preload tests; keep this proof about the real auth/router boundary.
vi.mock('./App', async (importOriginal) => ({
  ...await importOriginal<typeof import('./App')>(),
  preloadForPath: vi.fn(),
}));
import Startup from './Startup';

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('Early startup: unauthenticated guard', () => {
  it('the early startup boundary sends a signed-out deep link to the existing login page', async () => {
    window.history.pushState({}, '', '/projects');
    render(<Startup />);
    await act(async () => { await import('./startupApp'); });
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });

});
