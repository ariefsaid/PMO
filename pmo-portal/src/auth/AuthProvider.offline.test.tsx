import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import { QueryClientProvider, useMutation, useQuery } from '@tanstack/react-query';

// #3201: an open with no connection shows the app frame from the last profile this device read. The copy is display data only.
const h = vi.hoisted(() => ({
  session: null as unknown, // what the library answers
  rpc: vi.fn(),
  single: vi.fn(),
  getUser: vi.fn(),
  signOut: vi.fn(),
  onAuth: null as null | ((event: string, session: unknown) => void),
}));
vi.mock('@/src/lib/supabase/client', () => ({
  createSessionReadClient: () => ({ rpc: h.rpc }),
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: h.session } }),
      getUser: h.getUser,
      signOut: h.signOut,
      onAuthStateChange: (cb: (event: string, session: unknown) => void) => {
        h.onAuth = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      },
    },
    rpc: h.rpc,
    from: () => ({ select: () => ({ eq: () => ({ single: h.single }) }) }),
  },
}));

import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';
import { authStorageKey } from './authStorageKey';
import { LAST_PROFILE_KEY, LAST_PROFILE_MAX_AGE_MS } from './lastKnownProfile';
import { offlineFrame } from './offlineFrame';
import { queryClient } from '@/src/lib/queryClient';
import { dropEarlyShellBootstrap } from '@/src/lib/db/shellBootstrap';
import { useOrgDefaultsReady } from '@/src/hooks/useResolvedLocale';

const USER = '00000000-0000-0000-0000-0000000000a2';
const OTHER = '00000000-0000-0000-0000-0000000000b9';
const ORG = '00000000-0000-0000-0000-000000000001';
const PROFILE = { id: USER, org_id: ORG, full_name: 'Ana', role: 'Engineer', status: 'active', locale: 'id' };
const DEFAULTS = { defaultLocale: 'id', defaultNumberLocale: null, defaultTimezone: 'Asia/Jakarta' };
const BOOT = (profile: Record<string, unknown> = PROFILE) => ({ profile, org: { default_locale: 'id', default_number_locale: null, default_timezone: 'Asia/Jakarta' } });
const SESSION = (id = USER) => ({ user: { id }, access_token: 'token', refresh_token: 'refresh', expires_at: 1 });

const setOnline = (on: boolean) => vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(on);
const comeBack = async () => { setOnline(true); await act(async () => { window.dispatchEvent(new Event('online')); }); };
const keepSession = (id = USER) => localStorage.setItem(authStorageKey()!, JSON.stringify(SESSION(id)));
const keepCopy = (over: Record<string, unknown> = {}) =>
  localStorage.setItem(LAST_PROFILE_KEY, JSON.stringify({ profile: PROFILE, orgDefaults: DEFAULTS, savedAt: Date.now() - 1000, ...over }));
const copy = () => JSON.parse(localStorage.getItem(LAST_PROFILE_KEY) ?? 'null');
const networkDown = () => {
  h.rpc.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } });
  h.single.mockResolvedValue({ data: null, error: { message: 'TypeError: Failed to fetch' } });
};
const serverAnswers = (profile: Record<string, unknown> = PROFILE) => h.rpc.mockResolvedValue({ data: BOOT(profile), error: null });

const read = vi.fn(async () => 'rows');
const save = vi.fn(async () => 'saved');
let auth: ReturnType<typeof useAuth>;
let write: () => Promise<unknown>;
function Probe() {
  auth = useAuth();
  const orgReady = useOrgDefaultsReady();
  const rows = useQuery({ queryKey: ['rows'], queryFn: read, enabled: Boolean(auth.currentUser) });
  write = useMutation({ mutationFn: save }).mutateAsync as () => Promise<unknown>;
  return <p>{[auth.loading ? 'loading' : 'ready', auth.session ? 'session' : 'none', auth.currentUser?.full_name ?? '-', auth.role ?? '-', auth.profileErrorKind ?? 'ok', orgReady ? 'day' : 'no-day', rows.data ?? rows.fetchStatus].join('|')}</p>;
}
const open = () => render(<QueryClientProvider client={queryClient}><AuthProvider><Probe /></AuthProvider></QueryClientProvider>);
const FRAME = 'ready|session|Ana|Engineer|ok|day|paused';

beforeEach(() => {
  localStorage.clear();
  queryClient.clear();
  dropEarlyShellBootstrap();
  vi.clearAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  h.session = null; // offline, an expired token cannot be renewed: the library answers no session
  h.getUser.mockResolvedValue({ data: { user: { id: USER } }, error: null });
  h.signOut.mockImplementation(async () => { localStorage.removeItem(authStorageKey()!); h.onAuth?.('SIGNED_OUT', null); return { error: null }; });
  networkDown();
  keepSession();
  setOnline(false);
});
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('an open with no connection (#3201)', () => {
  it('shows the frame at once from the stored copy, asks the server nothing, and keeps every read waiting', async () => {
    keepCopy();
    open();
    expect(screen.getByText(FRAME)).toBeInTheDocument();
    // The library later reports no session, because it could not renew the token. That is not a sign-out.
    await act(async () => { h.onAuth?.('INITIAL_SESSION', null); });
    expect(screen.getByText(FRAME)).toBeInTheDocument();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(auth.session?.access_token).toBe('');
  });

  it.each([
    ['no stored copy', () => undefined],
    ['a copy of another user', () => keepCopy({ profile: { ...PROFILE, id: OTHER } })],
    ['an expired copy', () => keepCopy({ savedAt: Date.now() - LAST_PROFILE_MAX_AGE_MS })],
    ['a copy from the future', () => keepCopy({ savedAt: Date.now() + 3_600_000 })],
    ['a copy of a disabled member', () => keepCopy({ profile: { ...PROFILE, status: 'disabled' } })],
    ['a copy without the organisation day', () => keepCopy({ orgDefaults: undefined })],
    ['an unreadable copy', () => localStorage.setItem(LAST_PROFILE_KEY, '{')],
  ])('keeps the present error page with %s', async (_name, arrange) => {
    arrange();
    h.session = SESSION();
    open();
    expect(await screen.findByText(/^ready\|session\|-\|-\|load_error/)).toBeInTheDocument();
    expect(copy()).toBeNull();
  });

  it('does not open the frame from a copy when the device holds no session', async () => {
    keepCopy();
    localStorage.removeItem(authStorageKey()!);
    open();
    expect(await screen.findByText(/^ready\|none\|-/)).toBeInTheDocument();
    expect(copy()).toBeNull();
  });

  it('refuses a save at once, and does not send it later', async () => {
    keepCopy();
    open();
    await expect(act(() => write())).rejects.toThrow('Failed to fetch');
    h.session = SESSION();
    serverAnswers();
    await comeBack();
    await screen.findByText('ready|session|Ana|Engineer|ok|day|rows');
    expect(save).not.toHaveBeenCalled();
    await act(() => write());
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('a copy that expires while the frame is open closes the frame', async () => {
    vi.useFakeTimers();
    keepCopy({ savedAt: Date.now() - LAST_PROFILE_MAX_AGE_MS + 60_000 });
    open();
    expect(screen.getByText(FRAME)).toBeInTheDocument();
    await act(async () => { await vi.advanceTimersByTimeAsync(60_001); });
    expect(screen.getByText(/\|-\|-\|load_error/)).toBeInTheDocument();
    expect(copy()).toBeNull();
  });
});

describe('the connection returns (#3201)', () => {
  beforeEach(() => { keepCopy(); });

  it('reads the profile before any read or save runs, and a changed role takes effect', async () => {
    let answer!: (v: unknown) => void;
    h.rpc.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
    open();
    h.session = SESSION();
    await comeBack();
    await waitFor(() => expect(h.rpc).toHaveBeenCalledWith('shell_bootstrap'));
    expect(read).not.toHaveBeenCalled();
    await expect(act(() => write())).rejects.toThrow('Failed to fetch');
    expect(offlineFrame.isActive()).toBe(true);
    await act(async () => { answer({ data: BOOT({ ...PROFILE, role: 'Finance' }), error: null }); });
    expect(await screen.findByText('ready|session|Ana|Finance|ok|day|rows')).toBeInTheDocument();
    expect(offlineFrame.isActive()).toBe(false);
    expect(auth.session?.access_token).toBe('token');
    expect(copy().profile.role).toBe('Finance');
  });

  it('a disabled member gets the current profile and the copy is removed', async () => {
    open();
    h.session = SESSION();
    serverAnswers({ ...PROFILE, status: 'disabled' });
    await comeBack();
    await waitFor(() => expect(auth.currentUser?.status).toBe('disabled'));
    expect(copy()).toBeNull();
  });

  it.each([403, 401])('an ended session or a blocked account (%s) signs out before the profile is read', async (status) => {
    open();
    h.session = SESSION();
    h.getUser.mockResolvedValue({ data: { user: null }, error: { status, message: 'refused' } });
    await comeBack();
    expect(await screen.findByText(/^ready\|none\|-/)).toBeInTheDocument();
    expect(h.rpc).not.toHaveBeenCalled();
    expect(copy()).toBeNull();
    expect(offlineFrame.isActive()).toBe(false);
  });

  it('a member who no longer has a profile gets the "not set up" page and the copy is removed', async () => {
    open();
    h.session = SESSION();
    h.rpc.mockResolvedValue({ data: { profile: null }, error: null });
    await comeBack();
    expect(await screen.findByText(/\|-\|-\|not_provisioned/)).toBeInTheDocument();
    expect(copy()).toBeNull();
  });

  it('a failed read with a connection shows the present error page; Retry reads again', async () => {
    open();
    h.session = SESSION();
    await comeBack();
    expect(await screen.findByText(/\|-\|-\|load_error/)).toBeInTheDocument();
    expect(offlineFrame.isActive()).toBe(true);
    serverAnswers();
    await act(async () => { expect(await auth.refreshCurrentUser()).toEqual({ error: null }); });
    expect(await screen.findByText('ready|session|Ana|Engineer|ok|day|rows')).toBeInTheDocument();
  });

  it('keeps the frame when the connection is lost again during the read, and reads at the next return', async () => {
    open();
    h.session = SESSION();
    h.rpc.mockImplementation(async () => { setOnline(false); return { data: null, error: { message: 'Failed to fetch' } }; });
    await comeBack();
    await waitFor(() => expect(h.single).toHaveBeenCalled());
    expect(await screen.findByText(/^ready\|session\|Ana\|Engineer\|ok\|day\|paused/)).toBeInTheDocument();
    serverAnswers();
    await comeBack();
    expect(await screen.findByText('ready|session|Ana|Engineer|ok|day|rows')).toBeInTheDocument();
  });
});

describe('the stored copy (#3201)', () => {
  it('is written after a good read online, and an online open never uses it', async () => {
    setOnline(true);
    keepCopy({ profile: { ...PROFILE, full_name: 'Old' } });
    h.session = SESSION();
    serverAnswers();
    open();
    expect(screen.queryByText(/Old/)).toBeNull();
    await screen.findByText(/^ready\|session\|Ana/);
    expect(copy()).toMatchObject({ profile: PROFILE, orgDefaults: DEFAULTS });
  });

  it('online with a failed read keeps the present error page', async () => {
    setOnline(true);
    keepCopy();
    h.session = SESSION();
    open();
    expect(await screen.findByText(/^ready\|session\|-\|-\|load_error/)).toBeInTheDocument();
  });

  it('is removed when another user signs in, before that user\'s profile is read', async () => {
    setOnline(true);
    keepCopy();
    h.session = SESSION(OTHER);
    h.rpc.mockReturnValue(new Promise(() => undefined));
    open();
    await waitFor(() => expect(h.rpc).toHaveBeenCalled());
    expect(copy()).toBeNull();
  });

  it('is removed at sign-out', async () => {
    setOnline(true);
    h.session = SESSION();
    serverAnswers();
    open();
    await waitFor(() => expect(copy()).not.toBeNull());
    await act(() => auth.signOut());
    expect(copy()).toBeNull();
  });

  it('sign-out with no connection removes the copy, closes the frame, and ends the session when the connection returns', async () => {
    keepCopy();
    open();
    h.signOut.mockResolvedValueOnce({ error: { message: 'Failed to fetch' } });
    await act(() => auth.signOut());
    expect(copy()).toBeNull();
    expect(screen.getByText(/\|-\|-\|load_error/)).toBeInTheDocument();
    h.session = SESSION();
    await comeBack();
    expect(await screen.findByText(/^ready\|none\|-/)).toBeInTheDocument();
    expect(h.rpc).not.toHaveBeenCalled();
  });
});
