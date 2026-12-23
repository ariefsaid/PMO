import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AfterFirstDataContext } from '@/src/components/shell/afterFirstDataContext';

const reads = vi.hoisted(() => ({ listPage: vi.fn(), details: vi.fn() }));
vi.mock('@/src/lib/repositories', () => ({ repositories: { company: { listPage: reads.listPage, directoryDetails: reads.details } } }));
vi.mock('@/src/hooks/useDomainOwnershipMode', async () => await import('@/test/domainOwnershipMock'));
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'u1', org_id: 'org1' }, role: 'Admin' }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Admin', effectiveRole: 'Admin' }) }));

import Companies from './Companies';

beforeEach(() => {
  reads.listPage.mockReset().mockImplementation(async (input: { type?: string }) => ({
    rows: input.type ? [] : [{ id: 'c1', name: 'Example Company', type: 'Client', short_name: null, address: null, vendor_code: null, client_number_segment: null }],
    total: input.type === 'Vendor' ? 0 : 1,
  }));
  reads.details.mockReset().mockResolvedValue({ contacts: [], projects: [] });
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('waits until first data before starting the three secondary reads and leaves missing details empty', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(['companies', 'org1', 'page', 'Client', '', 1, 1], { rows: [], total: 99 });
  client.setQueryData(['companies', 'org1', 'page', 'Vendor', '', 1, 1], { rows: [], total: 99 });
  client.setQueryData(['companies', 'org1', 'directory-details', ['c1']], { contacts: [{ id: 'p1', company_id: 'c1', full_name: 'Cached contact' }], projects: [] });
  const page = (ready: boolean) => <QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/companies']}><AfterFirstDataContext.Provider value={ready}><Companies /></AfterFirstDataContext.Provider></MemoryRouter></ToastProvider></QueryClientProvider>;
  const view = render(page(false));
  const name = await screen.findByText('Example Company');
  expect(reads.listPage).toHaveBeenCalledTimes(1);
  expect(reads.details).not.toHaveBeenCalled();
  expect(screen.getByTestId('list-page-count')).toHaveTextContent('1 company');
  const row = name.closest('tr')!;
  const cells = within(row).getAllByRole('cell');
  expect(cells[0]).toHaveTextContent(/^Example Company$/);
  expect(cells[2]).toBeEmptyDOMElement();
  expect(cells[3]).toBeEmptyDOMElement();
  view.rerender(page(true));
  await waitFor(() => expect(reads.listPage).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(reads.details).toHaveBeenCalledWith(['c1'], expect.any(AbortSignal)));
  expect(reads.listPage.mock.calls.slice(1).map(([input]) => input.type).sort()).toEqual(['Client', 'Vendor']);
  await waitFor(() => expect(within(screen.getByText('Example Company').closest('tr')!).getAllByRole('cell')[2]).toHaveTextContent('0'));
  expect(within(screen.getByText('Example Company').closest('tr')!).getAllByRole('cell')[0]).toHaveTextContent(/^Example Company$/);
});


it('waits for this list to paint when the shell gate is already open', async () => {
  let resolvePrimary!: (value: unknown) => void;
  const primary = new Promise((resolve) => { resolvePrimary = resolve; });
  reads.listPage.mockImplementation((input: { type?: string }) => {
    if (!input.type) return primary;
    expect(screen.getByText('Example Company')).toBeInTheDocument();
    return Promise.resolve({ rows: [], total: 0 });
  });
  reads.details.mockImplementation(async () => {
    expect(screen.getByText('Example Company')).toBeInTheDocument();
    return { contacts: [], projects: [] };
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><ToastProvider><MemoryRouter initialEntries={['/companies']}><AfterFirstDataContext.Provider value><Companies /></AfterFirstDataContext.Provider></MemoryRouter></ToastProvider></QueryClientProvider>);
  await waitFor(() => expect(reads.listPage).toHaveBeenCalledTimes(1));
  expect(reads.details).not.toHaveBeenCalled();
  await act(async () => resolvePrimary({ rows: [{ id: 'c1', name: 'Example Company', type: 'Client' }], total: 1 }));
  await waitFor(() => expect(reads.listPage).toHaveBeenCalledTimes(3));
  await waitFor(() => expect(reads.details).toHaveBeenCalledWith(['c1'], expect.any(AbortSignal)));
});
