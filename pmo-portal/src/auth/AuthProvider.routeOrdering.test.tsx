import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

type TestSession = { user: { id: string }; access_token: string };
const state = vi.hoisted(() => ({
  rpc: vi.fn(), from: vi.fn(), scopedClient: vi.fn(),
  session: null as TestSession | null,
  authChange: undefined as undefined | ((event: string, session: TestSession | null) => void),
}));
const reads = vi.hoisted(() => ({ earlyList: vi.fn(), earlyDetail: vi.fn(), list: vi.fn(), detail: vi.fn() }));
vi.mock('@/src/lib/repositories/projects', () => ({
  sessionProjectReads: { list: reads.earlyList, getWithRefs: reads.earlyDetail },
  projectRepository: { list: reads.list, getWithRefs: reads.detail },
}));
vi.mock('@/src/lib/supabase/client', () => ({
  createSessionReadClient: state.scopedClient,
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: state.session } }),
      onAuthStateChange: (callback: typeof state.authChange) => { state.authChange = callback; return { data: { subscription: { unsubscribe() {} } } }; },
    },
    rpc: state.rpc,
    from: state.from,
  },
}));

import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';
import { queryClient } from '@/src/lib/queryClient';

const sessionFor = (id: string): TestSession => ({ user: { id }, access_token: `${btoa('{}')}.${btoa(JSON.stringify({ sub: id }))}.x` });
const profile = (id = 'user-1', orgId: string | null = 'org-1') => ({ id, org_id: orgId, role: 'Admin' });
const result = (value: unknown) => ({ data: value, error: null });
const row = (id: string, org_id = 'org-1') => ({ id, org_id });

function Screen() {
  const { currentUser, loading } = useAuth();
  return <div>{loading ? 'Authenticating' : currentUser ? `Profile ${currentUser.id}` : 'No access'}</div>;
}

beforeEach(() => {
  queryClient.clear();
  state.rpc.mockReset(); state.from.mockReset(); state.scopedClient.mockReset();
  Object.values(reads).forEach((fn) => fn.mockReset());
  state.session = sessionFor('user-1');
  state.scopedClient.mockReturnValue({ scoped: true });
  window.history.replaceState(null, '', '/projects');
});
afterEach(() => { cleanup(); queryClient.clear(); window.history.replaceState(null, '', '/'); });

it('starts the project read during bootstrap and publishes it only after startup facts', async () => {
  let finishBootstrap!: (value: unknown) => void;
  reads.earlyList.mockResolvedValue([row('project-1')]);
  state.rpc.mockImplementation(() => new Promise((resolve) => { finishBootstrap = resolve; }));
  const prefetch = vi.spyOn(queryClient, 'prefetchQuery');
  const startupAtPrefetch: unknown[] = [];
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    if (event.type === 'added' && event.query.queryKey[0] === 'projects') startupAtPrefetch.push(queryClient.getQueryData(['operator', 'isOperator']));
  });
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.earlyList).toHaveBeenCalled());
  expect(screen.getByText('Authenticating')).toBeInTheDocument();
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
  expect(prefetch).not.toHaveBeenCalled();
  await act(async () => { finishBootstrap(result({ profile: profile(), is_operator: true })); });
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('project-1')]));
  expect(queryClient.getQueryData(['operator', 'isOperator'])).toBe(true);
  expect(startupAtPrefetch).toEqual([true]);
  expect(state.scopedClient).toHaveBeenCalledWith(state.session!.access_token);
  unsubscribe();
  prefetch.mockRestore();
});

it('keeps an earlier account read out of the next account cache', async () => {
  let finishFirst!: (rows: unknown) => void;
  reads.earlyList.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; })).mockResolvedValueOnce([row('second')]);
  state.rpc.mockResolvedValueOnce(result({ profile: profile('user-1') })).mockResolvedValueOnce(result({ profile: profile('user-2') }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.earlyList).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.getByText('Profile user-1')).toBeInTheDocument());
  await act(async () => { state.authChange?.('SIGNED_IN', sessionFor('user-2')); });
  await waitFor(() => expect(screen.getByText('Profile user-2')).toBeInTheDocument());
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('second')]));
  await act(async () => { finishFirst([row('first')]); });
  expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('second')]);
});

it('does not publish a pending read after sign out', async () => {
  let finishBootstrap!: (value: unknown) => void;
  reads.earlyList.mockResolvedValue([row('project-1')]);
  state.rpc.mockImplementation(() => new Promise((resolve) => { finishBootstrap = resolve; }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.earlyList).toHaveBeenCalled());
  await act(async () => { state.authChange?.('SIGNED_OUT', null); });
  await act(async () => { finishBootstrap(result({ profile: profile() })); });
  expect(screen.getByText('No access')).toBeInTheDocument();
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
});

it('uses the profile fallback before adopting an early result', async () => {
  reads.earlyList.mockResolvedValue([row('project-1')]);
  state.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202' } });
  state.from.mockReturnValue({ select: () => ({ eq: () => ({ single: async () => result(profile()) }) }) });
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('project-1')]));
  expect(state.from).toHaveBeenCalledWith('profiles');
  expect(screen.getByText('Profile user-1')).toBeInTheDocument();
});

it('does not adopt an early result for a profile without an organisation', async () => {
  reads.earlyList.mockResolvedValue([row('project-1')]);
  state.rpc.mockResolvedValue(result({ profile: profile('user-1', null) }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('Profile user-1')).toBeInTheDocument());
  expect(queryClient.getQueryCache().findAll({ queryKey: ['projects'] })).toHaveLength(0);
});

it('retries the read when the early read fails', async () => {
  reads.earlyList.mockRejectedValueOnce(new Error('temporary')).mockResolvedValueOnce([row('retry')]);
  state.rpc.mockResolvedValue(result({ profile: profile() }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('retry')]));
  expect(reads.earlyList).toHaveBeenLastCalledWith({ scoped: true }, 'org-1');
});

it('keeps a pending retry out of a later account cache', async () => {
  let finishRetry!: (rows: unknown) => void;
  reads.earlyList.mockRejectedValueOnce(new Error('temporary'))
    .mockImplementationOnce(() => new Promise((resolve) => { finishRetry = resolve; }))
    .mockResolvedValueOnce([row('second')]);
  state.rpc.mockResolvedValueOnce(result({ profile: profile('user-1') })).mockResolvedValueOnce(result({ profile: profile('user-2') }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.earlyList).toHaveBeenCalledTimes(2));
  await act(async () => { state.authChange?.('SIGNED_IN', sessionFor('user-2')); });
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('second')]));
  await act(async () => { finishRetry([row('first')]); });
  expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('second')]);
});

it('starts a detail read and adopts it under the matching project key', async () => {
  window.history.replaceState(null, '', '/projects/project-1/budget');
  reads.earlyDetail.mockResolvedValue(row('project-1'));
  state.rpc.mockResolvedValue(result({ profile: profile() }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(queryClient.getQueryData(['project', 'org-1', 'project-1'])).toEqual(row('project-1')));
  expect(reads.earlyDetail).toHaveBeenCalledWith({ scoped: true }, 'project-1');
});

it('does not start an early read when the session and token identify different users', async () => {
  state.session = { ...sessionFor('user-2'), user: { id: 'user-1' } };
  state.rpc.mockResolvedValue(result({ profile: profile() }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('Profile user-1')).toBeInTheDocument());
  expect(reads.earlyList).not.toHaveBeenCalled();
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
});

it('does not adopt an early result when the profile identifies a different user', async () => {
  reads.earlyList.mockResolvedValue([row('project-1')]);
  state.rpc.mockResolvedValue(result({ profile: profile('user-2') }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('Profile user-2')).toBeInTheDocument());
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
});

it.each([{ earlyRows: [row('old', 'org-old')] }, { earlyRows: [] }])('repeats an early read without a matching organisation', async ({ earlyRows }) => {
  reads.earlyList.mockResolvedValueOnce(earlyRows).mockResolvedValueOnce([row('current')]);
  state.rpc.mockResolvedValue(result({ profile: profile() }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([row('current')]));
  expect(reads.earlyList).toHaveBeenLastCalledWith({ scoped: true }, 'org-1');
});
