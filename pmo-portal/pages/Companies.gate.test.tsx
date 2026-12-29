import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * #3733: the shell gate opens as soon as the list has painted. It does not wait for the ten second ceiling.
 * #3541: the page marks its list as first content.
 */
const reads = vi.hoisted(() => ({ listPage: vi.fn(), details: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { company: { listPage: reads.listPage, directoryDetails: reads.details } } }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' }, role: 'Admin' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

import Companies from './Companies';

const Probe = () => <span data-testid="gate">{String(useAfterFirstData())}</span>;

beforeEach(() => {
  reads.listPage.mockReset().mockResolvedValue({ rows: [{ id: 'c1', name: 'Example Company', type: 'Client', short_name: null, address: null, vendor_code: null, client_number_segment: null }], total: 1 });
  reads.details.mockReset().mockResolvedValue({ contacts: [], projects: [] });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens the shell gate once the list has painted, well before the ten second ceiling', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/companies']}>
      <AfterFirstData><Probe /><main><Companies /></main></AfterFirstData>
    </MemoryRouter></ToastProvider></QueryClientProvider>,
  );
  await screen.findByText('Example Company');
  await waitFor(() => expect(screen.getByTestId('gate')).toHaveTextContent('true'), { timeout: 2000 });
});

const marker = () => document.querySelector('[data-first-content]')?.getAttribute('data-first-content');
const open = () => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><ToastProvider><MemoryRouter initialEntries={['/companies']}>
    <AfterFirstData><Probe /><main><Companies /></main></AfterFirstData>
  </MemoryRouter></ToastProvider></QueryClientProvider>,
);

it('#3541 slow: is pending until the list answers, then ready, and the contact read starts once', async () => {
  let answer!: (page: unknown) => void;
  reads.listPage.mockReset().mockReturnValueOnce(new Promise((resolve) => { answer = resolve; })).mockResolvedValue({ rows: [], total: 0 });
  open();
  await waitFor(() => expect(marker()).toBe('pending'));
  expect(reads.details).not.toHaveBeenCalled();
  await act(async () => { answer({ rows: [{ id: 'c1', name: 'Example Company', type: 'Client' }], total: 1 }); });
  expect(await screen.findByText('Example Company')).toBeInTheDocument();
  expect(marker()).toBe('ready');
  await waitFor(() => expect(reads.details).toHaveBeenCalledTimes(1));
});

it('#3541 empty: an empty directory is first content', async () => {
  reads.listPage.mockReset().mockResolvedValue({ rows: [], total: 0 });
  open();
  await screen.findByText('No companies yet');
  expect(marker()).toBe('ready');
});

it('#3541 failed and retried: a failed list is not first content, its retried answer is', async () => {
  reads.listPage.mockReset().mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ rows: [{ id: 'c1', name: 'Example Company', type: 'Client' }], total: 1 });
  open();
  await screen.findByText('Companies could not be loaded.');
  expect(marker()).toBeUndefined();
  fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));
  await screen.findByText('Example Company');
  expect(marker()).toBe('ready');
});
