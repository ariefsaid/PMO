import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, act } from '@testing-library/react';

// When the device copy (#3021, ADR-0129) is restored and when it is wiped, driven by real auth events.
const persistence = vi.hoisted(() => ({
  start: vi.fn(async (..._args: unknown[]) => undefined),
  stop: vi.fn(async () => undefined),
}));
vi.mock('@/src/lib/queryPersistence', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/src/lib/queryPersistence')>(),
  startQueryPersistence: persistence.start,
  stopQueryPersistence: persistence.stop,
}));

const state = vi.hoisted(() => ({
  session: null as unknown,
  profiles: {} as Record<string, unknown>,
  authChange: null as null | ((event: string, session: unknown) => void),
}));
vi.mock('@/src/lib/db/shellBootstrap', () => ({ readShellBootstrap: async () => null, seedShellQueries: () => undefined }));
vi.mock('@/src/lib/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: vi.fn(() => Promise.resolve({ data: { session: state.session } })),
      onAuthStateChange: vi.fn((cb: (event: string, session: unknown) => void) => {
        state.authChange = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn().mockResolvedValue({ error: null }),
    },
    from: () => ({ select: () => ({ eq: (_c: string, id: string) => ({ single: async () => ({ data: state.profiles[id] ?? null, error: null }) }) }) }),
  },
}));

import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';
import { queryClient } from '@/src/lib/queryClient';

const profile = (id: string, org: string, role = 'Project Manager') => ({ id, org_id: org, full_name: id, role, built_in_role: role === 'Finance' ? 'finance' : 'project_manager' });
let signOut: () => Promise<void> = async () => undefined;
const Probe = () => { const auth = useAuth(); signOut = auth.signOut; return <div data-testid="who">{auth.currentUser?.id ?? 'none'}</div>; };
const session = (id: string) => ({ user: { id } });

beforeEach(() => {
  persistence.start.mockClear();
  persistence.stop.mockClear();
  state.profiles = { a: profile('a', 'org-1'), b: profile('b', 'org-1') };
  state.session = session('a');
  state.authChange = null;
});

async function signedInAs(id: string) {
  render(<AuthProvider><Probe /></AuthProvider>);
  await waitFor(() => expect(screen.getByTestId('who').textContent).toBe(id));
}

describe('AC-PQC-009 device copy follows the signed-in person', () => {
  it('a reload restores the copy for the person and organisation before the screens get the profile, and wipes nothing', async () => {
    await signedInAs('a');
    expect(persistence.start).toHaveBeenCalledWith(queryClient, 'a', 'org-1', 'Project Manager', 'project_manager');
    expect(persistence.stop).not.toHaveBeenCalled();
  });

  it('sign-out (or a session that ends) wipes the copy', async () => {
    await signedInAs('a');
    await act(async () => { state.authChange?.('SIGNED_OUT', null); });
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('none'));
    expect(persistence.stop).toHaveBeenCalled();
  });

  it('another person signing in wipes the first person\'s copy before starting their own', async () => {
    await signedInAs('a');
    await act(async () => { state.authChange?.('SIGNED_IN', session('b')); });
    await waitFor(() => expect(screen.getByTestId('who').textContent).toBe('b'));
    const stopAt = persistence.stop.mock.invocationCallOrder[0];
    const startB = persistence.start.mock.calls.findIndex((c) => c[1] === 'b');
    expect(stopAt).toBeLessThan(persistence.start.mock.invocationCallOrder[startB]);
  });

  it('a move to another organisation wipes the copy and starts one for the new organisation', async () => {
    await signedInAs('a');
    state.profiles.a = profile('a', 'org-2');
    await act(async () => { state.authChange?.('USER_UPDATED', session('a')); });
    await waitFor(() => expect(persistence.start).toHaveBeenCalledWith(queryClient, 'a', 'org-2', 'Project Manager', 'project_manager'));
    expect(persistence.stop).toHaveBeenCalled();
  });

  it('a role change starts a copy under the new role (which deletes the old one)', async () => {
    await signedInAs('a');
    state.profiles.a = profile('a', 'org-1', 'Finance');
    await act(async () => { state.authChange?.('USER_UPDATED', session('a')); });
    await waitFor(() => expect(persistence.start).toHaveBeenCalledWith(queryClient, 'a', 'org-1', 'Finance', 'finance'));
  });

  it('signing out deletes the copy before the sign-out call is made', async () => {
    await signedInAs('a');
    const { supabase } = await import('@/src/lib/supabase/client');
    let wiped = false;
    persistence.stop.mockImplementationOnce(async () => { await Promise.resolve(); wiped = true; });
    vi.mocked(supabase.auth.signOut).mockImplementationOnce(async () => { expect(wiped).toBe(true); return { error: null }; });
    await act(async () => { await signOut(); });
    expect(wiped).toBe(true);
    expect(supabase.auth.signOut).toHaveBeenCalled();
  });

  it('opening the app with no session wipes any copy left on the device', async () => {
    state.session = null;
    render(<AuthProvider><Probe /></AuthProvider>);
    await waitFor(() => expect(persistence.stop).toHaveBeenCalled());
    expect(persistence.start).not.toHaveBeenCalled();
  });
});
