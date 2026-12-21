import { act, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';

const state = vi.hoisted(() => ({
  getSession: vi.fn().mockResolvedValue({ data: { session: { user: { id: 'user' } } } }),
  bootstrap: vi.fn().mockResolvedValue({ profile: { id: 'user', org_id: 'org', full_name: 'Ready' } }),
  unsubscribe: vi.fn(),
  seed: vi.fn((client: { setQueryData: (key: string[], value: string) => void }, boot: { profile: { id: string } }) => client.setQueryData(["startup-identity"], boot.profile.id)),
  authChange: null as null | ((event: string, session: { user: { id: string } } | null) => void),
  rendered: [] as string[],
  release: undefined as undefined | (() => void),
}));
vi.mock('./src/lib/supabase/client', () => ({
  supabase: {
    from: () => ({ select: () => ({ eq: () => ({
      single: async () => ({ data: null, error: { message: 'temporary read failure', code: '57014' } }),
    }) }) }),
    auth: {
      getSession: state.getSession,
      onAuthStateChange: vi.fn((callback) => { state.authChange = callback; return { data: { subscription: { unsubscribe: state.unsubscribe } } }; }),
    },
  },
}));
vi.mock('./src/lib/db/shellBootstrap', () => ({ readShellBootstrap: state.bootstrap, seedShellQueries: state.seed, earlyShellBootstrap: async () => null, dropEarlyShellBootstrap: () => {} }));
vi.mock('./src/lib/analytics', () => ({ trackAuthLogoutSucceeded: vi.fn() }));
vi.mock('./src/lib/i18n/I18nProvider', () => ({ I18nProvider: ({ children }: { children: ReactNode }) => children }));
function mockAppChunk() { vi.doMock('./startupApp', async () => {
  await new Promise<void>((resolve) => { state.release = resolve; });
  const { useAuth } = await import("./src/auth/useAuth");
  return { default: function Screen() {
    const { currentUser, loading, profileErrorKind } = useAuth();
    if (currentUser) state.rendered.push(currentUser.id);
    return <main>{loading ? 'loading' : profileErrorKind ?? currentUser?.full_name ?? 'signed out'}</main>;
  } };
}); }
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  state.getSession.mockReset().mockResolvedValue({ data: { session: { user: { id: 'user' } } } });
  state.bootstrap.mockReset().mockResolvedValue({ profile: { id: 'user', org_id: 'org', full_name: 'Ready' } });
  state.authChange = null;
  state.rendered = [];
  state.release = undefined;
  mockAppChunk();
});
async function mountStartup() {
  const { default: Startup } = await import("./Startup");
  const view = render(<Startup />);
  await waitFor(() => expect(state.release).toBeTypeOf("function"));
  return view;
}

it('starts the existing session and profile read while the app module is still unavailable, retaining that provider when it arrives', async () => {
  const view = await mountStartup();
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
  await mountStartup();
  await act(async () => { state.release?.(); });
  expect(await screen.findByText('load_error')).toBeInTheDocument();
});

it('settles signed out when the existing session refresh rejects', async () => {
  state.getSession.mockRejectedValueOnce(new Error('expired refresh token'));
  await mountStartup();
  await act(async () => { state.release?.(); });
  expect(await screen.findByText('signed out')).toBeInTheDocument();
  expect(state.bootstrap).not.toHaveBeenCalled();
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

it.each(["switch", "sign out"])("discards the first user bootstrap on %s while the app and profile are pending", async (transition) => {
  const first = deferred<{ profile: { id: string; org_id: string; full_name: string } }>();
  const second = deferred<{ profile: { id: string; org_id: string; full_name: string } }>();
  state.bootstrap.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  await mountStartup();
  await waitFor(() => expect(state.bootstrap).toHaveBeenCalledTimes(1));
  expect(screen.queryByRole("main")).toBeNull();
  const nextSession = transition === "switch" ? { user: { id: "second" } } : null;
  await act(async () => { state.authChange?.(nextSession ? "SIGNED_IN" : "SIGNED_OUT", nextSession); });
  if (nextSession) await waitFor(() => expect(state.bootstrap).toHaveBeenCalledTimes(2));
  const { queryClient } = await import("./src/lib/queryClient");
  await act(async () => { first.resolve({ profile: { id: "user", org_id: "first-org", full_name: "First user" } }); });
  expect(state.seed).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(["startup-identity"])).toBeUndefined();
  await act(async () => { state.release?.(); });
  expect(screen.queryByText("First user")).toBeNull();
  if (nextSession) {
    await act(async () => { second.resolve({ profile: { id: "second", org_id: "second-org", full_name: "Second user" } }); });
    expect(await screen.findByText("Second user")).toBeInTheDocument();
    expect(queryClient.getQueryData(["startup-identity"])).toBe("second");
    expect(state.seed).toHaveBeenCalledTimes(1);
  } else {
    expect(await screen.findByText("signed out")).toBeInTheDocument();
    expect(state.seed).not.toHaveBeenCalled();
  }
  expect(state.rendered).not.toContain("user");
});
