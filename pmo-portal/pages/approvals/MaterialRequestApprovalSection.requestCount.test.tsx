import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import userEvent from '@testing-library/user-event';
import { ApprovalSearchProvider } from './ApprovalSearchProvider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

// The approvals inbox reads the waiting material requests in one batch, not four reads per row plus one work-order read per
// row (perf-1124: 300 waiting requests made one /approvals load 1,200+ calls and p95 76 s at 100 users).
const repo = vi.hoisted(() => ({
  waitingForMe: vi.fn(), get: vi.fn(), headers: vi.fn(),
}));
const workOrderReads = vi.hoisted(() => [] as Array<string | undefined>);
vi.mock('@/src/auth/useAuth', () => ({ useAuth: () => ({ currentUser: { id: 'pm1', org_id: 'org-1' } }) }));
vi.mock('@/src/auth/impersonation', () => ({ useEffectiveRole: () => ({ realRole: 'Project Manager', effectiveRole: 'Project Manager' }) }));
vi.mock('@/src/lib/repositories/materialRequests', () => ({ materialRequestRepository: repo }));
vi.mock('@/src/hooks/useOrgId', () => ({ useOrgId: () => 'org-1' }));
vi.mock('@/src/hooks/useWorkOrderRecord', () => ({ useWorkOrder: (id: string | undefined) => { workOrderReads.push(id); return { data: undefined }; } }));
vi.mock('@/src/hooks/useProjects', () => ({ useProjectPickerOptions: () => ({ data: [{ id: 'p1', code: 'P-1', name: 'Site one' }] }) }));

import { MaterialRequestApprovalSection } from './MaterialRequestApprovalSection';

const ids = ['r1', 'r2', 'r3'];
beforeEach(() => {
  vi.clearAllMocks();
  workOrderReads.length = 0;
  repo.waitingForMe.mockResolvedValue(ids.map((id, i) => ({ requestId: id, stepPosition: 1, role: 'Project Manager', jobRole: null, label: 'Project manager', actingFor: null, submittedAt: `2026-11-1${i}T08:00:00Z` })));
  repo.headers.mockImplementation(async (want: string[]) => want.map((id) => ({
    id, number: `MR-${id}`, workOrderId: `wo-${id}`, projectId: 'p1', neededBy: '2026-12-01', workOrder: { wo_number: `WO-${id}`, title: 'Foundations' },
  })));
});

describe('MaterialRequestApprovalSection reads', () => {
  it('reads every waiting request in one batch and no request or work order one by one', async () => {
    render(
      <MemoryRouter>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <MaterialRequestApprovalSection />
        </QueryClientProvider>
      </MemoryRouter>,
    );
    const section = await screen.findByRole('region', { name: 'Material requests awaiting you' });
    await waitFor(() => expect(within(section).getByText('MR-r3')).toBeInTheDocument());
    expect(within(section).getByText('WO-r1 · Foundations')).toBeInTheDocument();
    expect(within(section).getAllByText(/^Needed by /).length).toBe(3);
    expect(repo.headers).toHaveBeenCalledTimes(1);
    expect(repo.headers.mock.calls[0][0]).toEqual(ids);
    expect(repo.get).not.toHaveBeenCalled();
    expect(workOrderReads.filter(Boolean)).toEqual([]);
  });
});

describe('recovering material request details (#3546)', () => {
  function inbox(search = '') {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <MemoryRouter>
        <QueryClientProvider client={client}>
          <ApprovalSearchProvider value={search}><MaterialRequestApprovalSection /></ApprovalSearchProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
    return client;
  }

  it('keeps the search visible as pending and retries just the failed batch without clearing the filter', async () => {
    let fail!: (reason: Error) => void;
    repo.headers.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    inbox('MR-r2');
    await waitFor(() => expect(repo.headers).toHaveBeenCalledOnce());
    expect(screen.getByRole('status')).toHaveTextContent('Loading request details');
    expect(screen.queryByText(/awaiting you \(0\)/)).toBeNull();
    fail(new Error('Network unavailable'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Some request details are unavailable');
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('link', { name: 'MR-r2' })).toHaveAttribute('href', '/material-requests/r2');
    expect(screen.queryByText('MR-r1')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(repo.headers).toHaveBeenCalledTimes(2);
    expect(repo.headers.mock.calls[1][0]).toEqual(ids);
    expect(repo.waitingForMe).toHaveBeenCalledOnce();
    expect(repo.get).not.toHaveBeenCalled();
    expect(workOrderReads.filter(Boolean)).toEqual([]);
  });

  it('keeps known details and a usable request link when the batch returns only some headers', async () => {
    repo.headers.mockResolvedValueOnce([{
      id: 'r1', number: 'MR-r1', workOrderId: 'wo-r1', projectId: 'p1', neededBy: '2026-12-01',
      workOrder: { wo_number: 'WO-r1', title: 'Foundations' },
    }]);
    inbox();
    expect(await screen.findByText('MR-r1')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Open request' }).map(a => a.getAttribute('href')))
      .toEqual(['/material-requests/r2', '/material-requests/r3']);
    expect(screen.getByRole('alert')).toHaveTextContent('Some request details are unavailable');
    expect(screen.getByRole('heading')).toHaveTextContent('Material requests awaiting you (3)');
    expect(screen.getAllByText(/^Needed by /)).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('MR-r3')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(repo.headers).toHaveBeenCalledTimes(2);
    expect(workOrderReads.filter(Boolean)).toEqual([]);
  });

  it('keeps the last successful rows and exposes one retry if the same header batch fails to refresh', async () => {
    const client = inbox();
    await screen.findByText('MR-r1');
    repo.headers.mockRejectedValueOnce(new Error('Offline'));
    await client.invalidateQueries({ predicate: q => q.queryKey.includes('headers') });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not update request details');
    expect(screen.getByRole('link', { name: 'MR-r1' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(repo.headers).toHaveBeenCalledTimes(3);
    expect(repo.waitingForMe).toHaveBeenCalledOnce();
  });

  it('makes no header read when no steps are waiting', async () => {
    repo.waitingForMe.mockResolvedValueOnce([]);
    inbox();
    await waitFor(() => expect(repo.waitingForMe).toHaveBeenCalledOnce());
    await waitFor(() => expect(screen.queryByTestId('liststate-loading')).toBeNull());
    expect(repo.headers).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('region')).toBeNull();
  });
});
