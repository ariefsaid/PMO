import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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

// The shipped entry mounts Startup (providers + lazy app chunk); the router reads the URL when
// that chunk loads, so each test loads a fresh module graph after it sets the URL.
async function mountShippedStack() {
  vi.resetModules();
  const { default: Startup } = await import('./Startup');
  const view = render(<Startup />);
  // Let the app chunk's first transform finish inside act, as the browser's preload would.
  await act(async () => { await import('./startupApp'); });
  return view;
}

beforeEach(() => { vi.clearAllMocks(); });

afterEach(() => {
  cleanup();
  window.history.pushState({}, '', '/');
});

describe('Real application root: unauthenticated guard', () => {
  it('AC-AUTH-001 unauthenticated visit to / redirects to /login', async () => {
    window.history.pushState({}, '', '/');
    await mountShippedStack();
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });

  it('AC-AUTH-002 deep-link to a protected route redirects to /login when logged out', async () => {
    window.history.pushState({}, '', '/projects/40000000-0000-0000-0000-000000000001');
    await mountShippedStack();
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeVisible();
    await waitFor(() => expect(window.location.pathname).toBe('/login'));
  });
});
