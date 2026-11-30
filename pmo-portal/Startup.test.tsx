import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useAuth } from './src/auth/useAuth';

const state = vi.hoisted(() => ({
  getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user' } } } }),
  bootstrap: vi.fn().mockResolvedValue({ profile: { id: 'user', org_id: 'org', full_name: 'Ready' } }),
  unsubscribe: vi.fn(),
  release: undefined as undefined | (() => void),
}));
vi.mock('./src/lib/supabase/client', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({
      single: async () => ({ data: null, error: { message: 'temporary read failure', code: '57014' } }),
    }) }) }),
    auth: {
      getSession: state.getSession,
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: state.unsubscribe } } })),
    },
  },
}));
vi.mock('./src/lib/db/shellBootstrap', () => ({ readShellBootstrap: state.bootstrap, seedShellQueries: vi.fn() }));
vi.mock('./src/lib/analytics', () => ({ trackAuthLogoutSucceeded: vi.fn() }));
vi.mock('./startupApp', async () => {
  await new Promise<void>((resolve) => { state.release = resolve; });
  return { default: function Screen() {
    const { currentUser, loading, profileErrorKind } = useAuth();
    return <main>{loading ? 'loading' : profileErrorKind ?? currentUser?.full_name ?? 'signed out'}</main>;
  } };
});
import Startup from './Startup';
beforeEach(() => vi.clearAllMocks());

it('starts the existing session and profile read while the app module is still unavailable, retaining that provider when it arrives', async () => {
  const view = render(<Startup />);
  await waitFor(() => expect(state.bootstrap).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole('main')).toBeNull();
  expect(state.getSession).toHaveBeenCalledTimes(1);
  await act(async () => { state.release?.(); });
  expect(await screen.findByText('Ready')).toBeInTheDocument();
  expect(state.getSession).toHaveBeenCalledTimes(1);
  expect(state.bootstrap).toHaveBeenCalledTimes(1);
  expect(state.unsubscribe).not.toHaveBeenCalled();
  view.unmount();
  expect(state.unsubscribe).toHaveBeenCalledTimes(1);
});

it('retains the existing profile load error for the app to render', async () => {
  state.bootstrap.mockResolvedValueOnce(null);
  render(<Startup />);
  expect(await screen.findByText('load_error')).toBeInTheDocument();
});

it('settles signed out when the existing session refresh rejects', async () => {
  state.getSession.mockRejectedValueOnce(new Error('expired refresh token'));
  render(<Startup />);
  expect(await screen.findByText('signed out')).toBeInTheDocument();
  expect(state.bootstrap).not.toHaveBeenCalled();
});
