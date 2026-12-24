import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { ToastProvider } from '@/src/components/blocks/Toast';
import { AfterFirstData } from '@/src/components/shell/AfterFirstData';
import { useAfterFirstData } from '@/src/components/shell/afterFirstDataContext';

/**
 * #3733: Companies carries no first-content marker. The shell gate still opens as soon as the
 * list has painted and nothing is fetching. It does not wait for the ten second ceiling,
 * because the gated cells (contacts, projects) show no loading indicator while they wait.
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
