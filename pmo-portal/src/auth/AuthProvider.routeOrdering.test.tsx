import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';

const state = vi.hoisted(() => ({ rpc: vi.fn(), authChange: undefined as undefined | ((event: string, session: null) => void) }));
const reads = vi.hoisted(() => ({ projects: vi.fn() }));
vi.mock('@/src/lib/repositories/projects', () => ({ projectRepository: { list: reads.projects } }));
vi.mock('@/src/lib/supabase/client', () => ({ supabase: {
  auth: {
    getSession: () => Promise.resolve({ data: { session: { user: { id: 'user-1' } } } }),
    onAuthStateChange: (callback: typeof state.authChange) => { state.authChange = callback; return { data: { subscription: { unsubscribe() {} } } }; },
  },
  rpc: state.rpc,
} }));

import { AuthProvider } from './AuthProvider';
import { useAuth } from './useAuth';
import { queryClient } from '@/src/lib/queryClient';

function Screen() {
  const { currentUser, loading } = useAuth();
  return <div>{loading ? 'Authenticating' : currentUser ? 'Profile ready' : 'No access'}</div>;
}

beforeEach(() => { queryClient.clear(); state.rpc.mockReset(); reads.projects.mockReset(); window.history.replaceState(null, '', '/projects'); });
afterEach(() => { cleanup(); queryClient.clear(); window.history.replaceState(null, '', '/'); });

it('starts the projects screen read while bootstrap is pending, and publishes it only after the profile', async () => {
  let finishBootstrap!: (result: unknown) => void;
  const projects = [{ id: 'project-1', org_id: 'org-1' }];
  reads.projects.mockResolvedValue(projects);
  state.rpc.mockImplementation((name: string) => name === 'shell_bootstrap'
    ? new Promise((resolve) => { finishBootstrap = resolve; })
    : Promise.resolve({ data: null, error: null }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.projects).toHaveBeenCalled());
  expect(screen.getByText('Authenticating')).toBeInTheDocument();
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
  await act(async () => { finishBootstrap({ data: { profile: { id: 'user-1', org_id: 'org-1', role: 'Admin' } }, error: null }); });
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual(projects));
  expect(screen.getByText('Profile ready')).toBeInTheDocument();
});

it('does not publish an old session\'s early read after sign out', async () => {
  let finishBootstrap!: (result: unknown) => void;
  reads.projects.mockResolvedValue([{ id: 'project-1', org_id: 'org-1' }]);
  state.rpc.mockImplementation((name: string) => name === 'shell_bootstrap'
    ? new Promise((resolve) => { finishBootstrap = resolve; })
    : Promise.resolve({ data: { projects: [], stages: [] }, error: null }));
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(reads.projects).toHaveBeenCalled());
  await act(async () => { state.authChange?.('SIGNED_OUT', null); });
  await act(async () => { finishBootstrap({ data: { profile: { id: 'user-1', org_id: 'org-1', role: 'Admin' } }, error: null }); });
  expect(screen.getByText('No access')).toBeInTheDocument();
  expect(queryClient.getQueryData(['projects', 'org-1'])).toBeUndefined();
});

it('does not put another organisation\'s early rows in the profile organisation cache', async () => {
  reads.projects.mockResolvedValueOnce([{ id: 'project-1', org_id: 'org-old' }]).mockResolvedValueOnce([{ id: 'project-2', org_id: 'org-1' }]);
  state.rpc.mockResolvedValue({ data: { profile: { id: 'user-1', org_id: 'org-1', role: 'Admin' } }, error: null });
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(screen.getByText('Profile ready')).toBeInTheDocument());
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([{ id: 'project-2', org_id: 'org-1' }]));
  expect(reads.projects).toHaveBeenCalledTimes(2);
});

it('does not adopt an empty early list whose organisation cannot be verified', async () => {
  reads.projects.mockResolvedValue([]);
  state.rpc.mockResolvedValue({ data: { profile: { id: 'user-1', org_id: 'org-1', role: 'Admin' } }, error: null });
  render(<AuthProvider><Screen /></AuthProvider>);
  await waitFor(() => expect(queryClient.getQueryData(['projects', 'org-1'])).toEqual([]));
  expect(reads.projects).toHaveBeenCalledTimes(2);
});
