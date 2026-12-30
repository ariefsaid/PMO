// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { QueryClientProvider, useQuery } from '@tanstack/react-query';
import { ErrorBoundary } from '@/src/components/ErrorBoundary';
import { CHUNK_RELOAD_SESSION_KEY } from './chunkReload';
import { queryClient } from './queryClient';
import { lazyRepository } from './repositories/lazyRepository';

// #3289: a page no longer waits for its repository files, so the part that reads through a file meets its failure.
const missing = new TypeError('Failed to fetch dynamically imported module: https://app.test/assets/people.js');
const reload = vi.fn();
const realLocation = window.location;

function Part({ read }: { read: () => Promise<string> }) {
  const rows = useQuery({ queryKey: ['part'], queryFn: read });
  return <p>{rows.isPending ? 'Loading rows' : rows.isError ? 'Rows could not be read' : rows.data}</p>;
}
const show = (read: () => Promise<string>) => render(
  <QueryClientProvider client={queryClient}><ErrorBoundary><h1>People</h1><Part read={read} /></ErrorBoundary></QueryClientProvider>,
);

beforeEach(() => {
  reload.mockClear();
  Object.defineProperty(window, 'location', { value: { ...realLocation, reload }, configurable: true });
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  globalThis.__pmoMissedPageFiles!.clear();
  queryClient.clear();
  window.sessionStorage.clear();
  Object.defineProperty(window, 'location', { value: realLocation, configurable: true });
  vi.restoreAllMocks();
});

it('keeps the heading and the loading state while a repository file is late, then shows the rows', async () => {
  let arrive!: (repository: { list: () => Promise<string> }) => void;
  const people = lazyRepository(() => new Promise<{ list: () => Promise<string> }>((resolve) => { arrive = resolve; }), { list: true });
  show(() => people.list());
  expect(screen.getByRole('heading', { name: 'People' })).toBeInTheDocument();
  expect(screen.getByText('Loading rows')).toBeInTheDocument();
  arrive({ list: async () => 'Two people' });
  expect(await screen.findByText('Two people')).toBeInTheDocument();
});

it('reloads once for a repository file that does not arrive, and shows the reload message when it fails again', async () => {
  globalThis.__pmoMissedPageFiles!.add(missing.message);
  const load = vi.fn(async (): Promise<{ list: () => Promise<string> }> => { throw missing; });
  const people = lazyRepository(load, { list: true });
  show(() => people.list());
  expect(await screen.findByRole('heading', { name: 'This page did not load' }, { timeout: 5_000 })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  // The same three attempts that a page file gets.
  expect(load).toHaveBeenCalledTimes(3);
  expect(reload).toHaveBeenCalledTimes(1);
  expect(window.sessionStorage.getItem(CHUNK_RELOAD_SESSION_KEY)).toBe('1');

  cleanup();
  queryClient.clear();
  show(() => people.list());
  expect(await screen.findByRole('heading', { name: 'This page did not load' }, { timeout: 5_000 })).toBeInTheDocument();
  expect(reload).toHaveBeenCalledTimes(1);
});

it('leaves a file that no page part owns to the part that asked for it, as before', async () => {
  show(async () => { throw missing; });
  expect(await screen.findByText('Rows could not be read')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'People' })).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});

it('leaves any other failed read to the part that asked for it', async () => {
  show(async () => { throw Object.assign(new Error('permission denied'), { code: '42501' }); });
  expect(await screen.findByText('Rows could not be read')).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'People' })).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});

it('keeps rows that are already on the screen when a later read misses its file', async () => {
  globalThis.__pmoMissedPageFiles!.add(missing.message);
  queryClient.setQueryData(['part'], 'Two people', { updatedAt: 1 });
  const read = vi.fn(async (): Promise<string> => { throw missing; });
  show(read);
  await vi.waitFor(() => expect(queryClient.getQueryState(['part'])?.status).toBe('error'));
  expect(read).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('heading', { name: 'People' })).toBeInTheDocument();
  expect(reload).not.toHaveBeenCalled();
});
